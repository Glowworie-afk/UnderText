import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openDatabase } from "../../lib/db";
import { articles, materials, articleMaterials } from "../../lib/db/schema";
import { advance, createOrResume, writeDocument, type DB } from "../drafts/store";
import { references } from "../drafts/document";
import { highlights, applyHighlights, appendFavorite, favorites, targets, citations } from "./store";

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

it("filters by local day and saves only selected highlights once", async () => {
  const today = await highlights(db, 1);
  expect(today).toHaveLength(2);
  const week = await highlights(db, 7);
  expect(week).toHaveLength(4);
  expect(await db.$count(materials)).toBe(0);
  await applyHighlights(db, [today[0], today[0]]);
  await applyHighlights(db, today);
  expect(await favorites(db)).toHaveLength(2);
  await applyHighlights(db, [{ ...week[3], chapter: "补录章" }]);
  expect((await highlights(db, 7))[3].chapter).toBe("补录章");
  expect(await db.$count(materials)).toBe(3);
  expect(await db.$count(articleMaterials)).toBe(0);
});

it("links once across sections and unlinks only after the last citation is removed", async () => {
  const row = await manuscript("同一句");
  const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
  const content = [a, b].map(id => ({ type: "question", attrs: { id, title: "问题", direction: "", keywords: [] } }));
  await writeDocument(db, row, { type: "doc", content });
  const [h] = await highlights(db, 1);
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
  await applyHighlights(db, await highlights(db, 1));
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
  await expect(applyHighlights(db, await highlights(db, 1), { ...row, section: "missing" })).rejects.toThrow();
  expect(await db.$count(materials)).toBe(0);
  await expect(writeDocument(db, row, { type: "doc", content: [{ type: "citation", attrs: { materialId: 999 } }] })).rejects.toThrow();
  expect(await read(row.id)).toEqual(row);
});

it("persists a confirmed insight without an external identifier or excerpt", async () => {
  const note = { bookTitle: "虚构读物", chapter: "第一章", personalInsight: "我的想法" };
  const draft = await manuscript("阅读记录");
  await applyHighlights(db, [note], { ...draft, section: "" });
  await applyHighlights(db, [note]);
  expect(await db.select().from(materials)).toMatchObject([{ ...note, bookId: null, highlightId: null,
    chapterUid: null, excerpt: null, isFavorite: true }]);
  expect(await citations(db, draft.id)).toEqual(await favorites(db));
  await expect(applyHighlights(db, [{ ...note, excerpt: "不应保存" } as typeof note])).rejects.toThrow();
});
