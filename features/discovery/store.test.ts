import { afterEach, beforeEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../../lib/db";
import { articles, topics } from "../../lib/db/schema";
import { advance, createOrResume } from "../../app/drafts/store";
import { parseFeed } from "./boards";
import { addNote, cleanup, collect, listTopics } from "./store";

let db: Awaited<ReturnType<typeof openDatabase>>;
let dir: string;
const start = 1000;
const end = start + 72 * 3600;
const feed = parseFeed("bilibili", { list: [{ keyword: "读书" }, { keyword: "读书" }] });

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "undertext-discovery-"));
  db = await openDatabase(join(dir, "test.sqlite"));
});
afterEach(() => {
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

it("keeps exactly 72 hours, ignores empty responses and never ages a cached item forward", async () => {
  await collect(db, feed, start);
  await collect(db, parseFeed("bilibili", { list: [] }), end);
  await cleanup(db, end);
  expect(await listTopics(db, end)).toMatchObject([{ lastSeenAt: start, rank: 1 }]);
  expect(await listTopics(db, end + 1)).toEqual([]);
  await cleanup(db, end + 1);
  expect(await db.$count(topics)).toBe(0);
});

it("updates stable keys without overwriting favorites or newer data and keeps distinct sources", async () => {
  await collect(db, feed, start);
  await db.update(topics).set({ isFavorite: true });
  expect(await db.$count(articles)).toBe(0);
  await collect(db, parseFeed("bilibili", { list: [{ keyword: "读书", show_name: "读书日" }] }), start + 2);
  await collect(db, feed, start + 1);
  await collect(db, parseFeed("douban", { items: [{ id: "3", title: "读书日" }] }), start);
  expect(await db.$count(topics)).toBe(2);
  await cleanup(db, end + 3);
  expect(await listTopics(db, end + 3)).toMatchObject([{ title: "读书日", isFavorite: true }]);
});

it.each(["draft", "editing", "archived", "published"] as const)("protects topics with a %s manuscript", async status => {
  await collect(db, feed, start);
  const [{ id }] = await listTopics(db, start);
  const row = await createOrResume(db, id);
  let revision = 0;
  for (const step of ["draft", "editing", "archived"] as const) {
    if (step === status) break;
    await advance(db, { id: row.id, topicId: id, status: step, revision: revision++ });
  }
  await cleanup(db, end + 1);
  expect(await createOrResume(db, id)).toEqual({ id: row.id, status });
  expect(await db.$count(articles)).toBe(1);
  expect(await listTopics(db, end + 1)).toEqual([]);
});

it("keeps manual notes, rejects unrelated hosts and deduplicates by note ID", async () => {
  await expect(addNote(db, "笔记", "https://xiaohongshu.com.example.org/explore/123", start)).rejects.toThrow();
  await addNote(db, "笔记", "https://www.xiaohongshu.com/explore/123?x=1", start);
  await addNote(db, "重复", "https://www.xiaohongshu.com/discovery/item/123", end);
  await cleanup(db, end + 1);
  expect(await listTopics(db, end + 1)).toMatchObject([{ title: "笔记", lastSeenAt: start }]);
});

it("preserves large question IDs as strings and drops unrelated links", () => {
  const target = { title_area: { text: "阅读" }, excerpt_area: { text: "摘要" } };
  const url = "https://www.zhihu.com/question/2117545128818765993";
  expect(parseFeed("zhihu", { data: [{ target: { ...target, link: { url } } },
    { target: { ...target, link: { url: "javascript:evil" } } }] }))
    .toMatchObject([{ externalKey: "2117545128818765993", url, detail: "摘要" }]);
});

it("Weibo keeps real ranks, skips ads and duplicates, and encodes search links", () => {
  const rows = parseFeed("weibo", { data: { realtime: [
    { word: "广告", is_ad: 1, realpos: 1 }, { word: "A&B", realpos: 2 },
    { word: "A&B", realpos: 3 }, { word: "无排名" },
  ] } });
  expect(rows).toEqual([{ source: "weibo", externalKey: "A&B", title: "A&B",
    rank: 2, detail: null, url: "https://s.weibo.com/weibo?q=A%26B" }]);
});
