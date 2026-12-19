import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openDatabase } from "../../lib/db";
import { articles, topics } from "../../lib/db/schema";
import { advance, createOrResume, removeDraft, writeDocument } from "./store";

let db: Awaited<ReturnType<typeof openDatabase>>;
let dir: string;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "undertext-m1-"));
  db = await openDatabase(join(dir, "drafts.sqlite"));
});
afterEach(() => {
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

const heading = (title: string) => ({
  type: "question", attrs: { id: crypto.randomUUID(), title, direction: "文学", keywords: ["叙事"] },
});
const second = heading("问题二");
const doc = { type: "doc", content: [
  heading("问题一"), { type: "paragraph", content: [{ type: "text", text: "甲" }] },
  second, { type: "paragraph", content: [{ type: "text", text: "乙" }] },
] };

it("resumes a normalized topic and keeps both questions across restarts", async () => {
  const a = await createOrResume(db, "  一个   问题 ");
  const [draft] = await db.select().from(articles);
  expect(await writeDocument(db, draft, doc)).toBe(1);
  await createOrResume(db, "另一个问题");
  db.$client.close();
  db = await openDatabase(join(dir, "drafts.sqlite"));
  expect(await createOrResume(db, "一个 问题")).toEqual(a);
  const rows = await db.select().from(articles).orderBy(articles.topicId);
  expect(rows).toHaveLength(2);
  expect(JSON.parse(rows[0].content)).toEqual(doc);
  expect(JSON.parse(rows[0].researchContext).questions[1].questionId).toBe(second.attrs.id);
  expect(rows[1].content).not.toContain("问题一");
});

it("rejects stale writes and deletes, allowing only the latest draft revision", async () => {
  await createOrResume(db, "A");
  const [draft] = await db.select().from(articles);
  await writeDocument(db, draft, doc);
  expect(await writeDocument(db, draft, { type: "doc", content: [{ type: "paragraph" }] })).toBeNull();
  expect(await removeDraft(db, draft)).toBe(false);
  expect(await removeDraft(db, { ...draft, revision: 1 })).toBe(true);
  expect(await db.select().from(topics)).toHaveLength(1);
});

it("does not recreate, overwrite or delete a manuscript after conversion", async () => {
  await createOrResume(db, "B");
  const [draft] = await db.select().from(articles);
  for (const status of ["editing", "archived"] as const) {
    await db.update(articles).set({ status, topicSnapshot: "{}" });
    expect((await createOrResume(db, "B")).status).toBe(status);
    expect(await writeDocument(db, draft, doc)).toBeNull();
    expect(await removeDraft(db, draft)).toBe(false);
  }
});

it("rejects malformed input and leaves stored content intact on a failed write", async () => {
  await expect(createOrResume(db, "   ")).rejects.toThrow();
  await createOrResume(db, "C");
  const [draft] = await db.select().from(articles);
  await expect(writeDocument(db, draft, { type: "unknown" })).rejects.toThrow();
  await db.$client.execute("PRAGMA query_only = ON");
  await expect(writeDocument(db, draft, doc)).rejects.toThrow();
  expect(await db.select().from(articles)).toEqual([draft]);
});

it("keeps an old tab from editing a recreated draft with the same topic", async () => {
  await createOrResume(db, "D");
  const [old] = await db.select().from(articles);
  await removeDraft(db, old);
  const fresh = await createOrResume(db, "D");
  expect(fresh.id).not.toBe(old.id);
  expect(await writeDocument(db, old, doc)).toBeNull();
});

it("keeps one manuscript and the original topic across all transitions", async () => {
  await createOrResume(db, "原始选题");
  const read = async () => (await db.select().from(articles))[0];
  await writeDocument(db, await read(), doc);
  const initial = await read();
  const results = await Promise.all([advance(db, initial), advance(db, initial)]);
  expect(results.filter(Boolean)).toEqual(["editing"]);
  await db.update(topics).set({ title: "修改后的选题" });
  await writeDocument(db, await read(), doc, "新标题");
  expect(await advance(db, await read())).toBe("archived");
  expect(await removeDraft(db, await read())).toBe(false);
  expect(await advance(db, await read())).toBe("published");
  const published = await read();
  expect(published.publishedAt).toBeGreaterThan(0);
  await writeDocument(db, published, doc, "发布后修改");
  expect((await read()).status).toBe("published");
  expect(await advance(db, published)).toBeNull();
  expect(await advance(db, await read())).toBe("archived");
  const rows = await db.select().from(articles);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    id: initial.id, status: "archived", content: initial.content,
    title: "发布后修改", publishedAt: null, publishedUrl: null,
  });
  expect(JSON.parse(rows[0].topicSnapshot!).title).toBe("原始选题");
});

it("rolls back conversion on failure without dropping a saved draft", async () => {
  await createOrResume(db, "保留草稿");
  const [original] = await db.select().from(articles);
  await db.$client.execute("PRAGMA query_only = ON");
  await expect(advance(db, original)).rejects.toThrow();
  expect(await db.select().from(articles)).toEqual([original]);
});
