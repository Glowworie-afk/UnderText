import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openDatabase } from "../../lib/db";
import { articles, materials, articleMaterials } from "../../lib/db/schema";
import { advance, createOrResume, writeDocument, type DB } from "../drafts/store";
import { references } from "../drafts/document";
import { applyHighlights, appendFavorite, favorites, targets, citations } from "./store";

let db: DB;
let folder: string;
beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "undertext-m4-"));
  db = await openDatabase(join(folder, "test.sqlite"));
});
afterEach(() => {
  db.$client.close();
  rmSync(folder, { recursive: true, force: true });
});

async function read(id: number) {
  return (await db.select().from(articles).where(eq(articles.id, id)).get())!;
}
async function manuscript(name: string) {
  const { id } = await createOrResume(db, name);
  return read(id);
}

const notes = ["甲", "乙"].map(bookTitle => ({ bookTitle, chapter: "第一章", key: bookTitle, highlightedAt: 123 }));

it("saves only selected insights once", async () => {
  await applyHighlights(db, [notes[0], notes[0]]);
  expect(await favorites(db)).toHaveLength(1);
  await applyHighlights(db, notes);
  expect(await favorites(db)).toHaveLength(2);
  expect(await db.$count(articleMaterials)).toBe(0);
});

it("links once across sections and unlinks only after the last citation is removed", async () => {
  const row = await manuscript("同一句");
  const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
  const content = [a, b].map(id => ({ type: "question", attrs: { id, title: "问题", direction: "", keywords: [] } }));
  await writeDocument(db, row, { type: "doc", content });
  const [h] = notes;
  for (const section of [a, a, b]) await applyHighlights(db, [h], { ...await read(row.id), section });
  expect(await favorites(db)).toEqual([]);
  const cited = await citations(db, row.id);
  expect(cited).toHaveLength(1);
  const doc = JSON.parse((await read(row.id)).content);
  expect(doc.content.map((n: { type: string }) => n.type)).toEqual(["question", "citation", "question", "citation", "paragraph"]);
  doc.content.splice(3, 1);
  await writeDocument(db, await read(row.id), doc);
  await expect(db.delete(materials).run()).rejects.toThrow();
  doc.content.splice(1, 1);
  await writeDocument(db, await read(row.id), doc);
  expect(await citations(db, row.id)).toEqual([]);
  await db.delete(materials);
});

it("writes only B, preserves source when unstarred and rejects stale or archived targets", async () => {
  const a = await manuscript("A"), b = await manuscript("B");
  await advance(db, a);
  await advance(db, b);
  await applyHighlights(db, notes);
  const [one, two] = await favorites(db);
  const target = (await targets(db)).find(t => t.id === b.id)!;
  const revision = await appendFavorite(db, target, one.id);
  expect(revision).toBe(2);
  expect(await appendFavorite(db, target, two.id)).toBeNull();
  const latest = await read(b.id);
  expect(await appendFavorite(db, latest, one.id)).toBe(revision);
  expect(references(JSON.parse(latest.content)).size).toBe(1);
  expect((await read(a.id)).content).toBe(a.content);
  await db.update(materials).set({ isFavorite: false }).where(eq(materials.id, one.id));
  expect(await citations(db, b.id)).toEqual([one]);
  await advance(db, latest);
  expect(await appendFavorite(db, await read(b.id), two.id)).toBeNull();
  expect(await targets(db)).toMatchObject([{ id: a.id }]);
});

it("rolls back invalid references and prevents saving to a missing question", async () => {
  const row = await manuscript("失败");
  await expect(applyHighlights(db, notes, { ...row, section: "missing" })).rejects.toThrow();
  expect(await db.$count(materials)).toBe(0);
  await expect(writeDocument(db, row, { type: "doc", content: [{ type: "citation", attrs: { materialId: 999 } }] })).rejects.toThrow();
  expect(await read(row.id)).toEqual(row);
});

it("keeps separate marks from one chapter and preserves later insights across syncs", async () => {
  const note = notes[0];
  const draft = await manuscript("阅读记录");
  await applyHighlights(db, [note], { ...draft, section: "" });
  await applyHighlights(db, [note, { ...note, key: "different" }]);
  const [first] = await citations(db, draft.id);
  expect(first.personalInsight).toBe("");
  await db.update(materials).set({ personalInsight: "我的想法" }).where(eq(materials.id, first.id));
  await applyHighlights(db, [{ ...note, excerpt: "原句" }]);
  await applyHighlights(db, [{ ...note, excerpt: "不能覆盖旧句" }]);
  expect(await favorites(db)).toHaveLength(2);
  expect(await citations(db, draft.id)).toMatchObject([{ id: first.id, personalInsight: "我的想法", excerpt: "原句" }]);
  expect((await favorites(db)).find(item => item.id !== first.id)?.excerpt).toBeNull();
  const stored = await db.select().from(materials);
  expect(stored[0].highlightId).not.toBe(note.key);
  await expect(applyHighlights(db, [{ ...note, excerpt: "  " } as typeof note])).rejects.toThrow();
});

it("restores the same manuscript and source after archiving and reopening the database", async () => {
  const draft = await manuscript("雨天的图书馆");
  await applyHighlights(db, [notes[0]], { ...draft, section: "" });
  const [source] = await citations(db, draft.id);
  await db.update(materials).set({ personalInsight: "试写笔记" }).where(eq(materials.id, source.id));
  for (const status of ["editing", "archived", "published", "archived"]) {
    expect(await advance(db, await read(draft.id))).toBe(status);
  }
  db.$client.close();
  db = await openDatabase(join(folder, "test.sqlite"));
  const restored = await read(draft.id);
  expect(restored.status).toBe("archived");
  expect(references(JSON.parse(restored.content))).toEqual(new Set([source.id]));
  expect(await citations(db, draft.id)).toEqual([{ ...source, personalInsight: "试写笔记" }]);
  expect((await db.$client.execute("PRAGMA foreign_key_check")).rows).toEqual([]);
});

it("places a saved source between text at the caret without duplicating or losing the surrounding paragraph", async () => {
  const draft = await manuscript("光标插入");
  await writeDocument(db, draft, { type: "doc", content: [
    { type: "paragraph", content: [{ type: "text", text: "前后" }] },
  ] });
  await applyHighlights(db, notes);
  const [favorite] = await favorites(db);
  const target = { ...await read(draft.id), section: "", caret: 2 };
  const result = await applyHighlights(db, favorite.id, target);
  expect(Object.getPrototypeOf(result?.doc.content[1].attrs)).toBe(Object.prototype);
  expect(result?.doc.content).toMatchObject([
    { content: [{ text: "前" }] }, { type: "citation" }, { content: [{ text: "后" }] },
  ]);
  expect(await applyHighlights(db, favorite.id, target)).toBeNull();
  const retry = await applyHighlights(db, favorite.id, { ...target, revision: result!.revision! });
  expect(retry?.revision).toBe(result?.revision);
});

it("retains selected original text in both the library and the writing workspace", async () => {
  const draft = await manuscript("同步原文");
  await applyHighlights(db, [{ ...notes[0], excerpt: "收藏原文" }]);
  await applyHighlights(db, [{ ...notes[1], excerpt: "引用原文" }], { ...draft, section: "" });
  expect(await favorites(db)).toMatchObject([{ excerpt: "收藏原文" }]);
  expect(await citations(db, draft.id)).toMatchObject([{ excerpt: "引用原文" }]);
});
