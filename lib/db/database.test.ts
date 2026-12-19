import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openDatabase } from "./index";
import { articles, articleMaterials, materials, topics } from "./schema";

let folder: string;
let db: Awaited<ReturnType<typeof openDatabase>>;

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "undertext-"));
  db = await openDatabase(join(folder, "test.sqlite"));
});

afterEach(() => {
  db?.$client.close();
  rmSync(folder, { recursive: true, force: true });
});

const topic = {
  id: 1, source: "manual", externalKey: "example", title: "测试",
  firstSeenAt: 1, lastSeenAt: 1,
};
const draft = { id: 1, topicId: 1, createdAt: 1, updatedAt: 1 };

it("reopens a migrated database without losing data or repeating migrations", async () => {
  await db.insert(topics).values(topic);
  const before = await db.$client.execute("SELECT hash FROM __drizzle_migrations");
  expect(before.rows.length).toBeGreaterThan(0);
  db.$client.close();
  db = await openDatabase(join(folder, "test.sqlite"));
  expect((await db.$client.execute("SELECT hash FROM __drizzle_migrations")).rows).toEqual(before.rows);
  expect(await db.select().from(topics)).toMatchObject([topic]);
  expect((await db.$client.execute("PRAGMA foreign_keys")).rows[0].foreign_keys).toBe(1);
});

it("rejects missing topics, duplicate manuscripts and deletion of referenced topics", async () => {
  await expect(db.insert(articles).values(draft).run()).rejects.toThrow();
  await db.insert(topics).values(topic);
  await db.insert(articles).values(draft);
  await expect(db.insert(articles).values({ ...draft, id: 2 }).run()).rejects.toThrow();
  await expect(db.delete(topics).run()).rejects.toThrow();
});

it("requires a snapshot on save and a timestamp on publication", async () => {
  await db.insert(topics).values(topic);
  await db.insert(articles).values(draft);
  await expect(db.update(articles).set({ status: "editing" }).run()).rejects.toThrow();
  await db.update(articles).set({ status: "editing", topicSnapshot: "{}" });
  await expect(db.update(articles).set({ status: "published" }).run()).rejects.toThrow();
});

it("protects cited material and deletes only the link with its manuscript", async () => {
  await db.insert(topics).values(topic);
  await db.insert(articles).values(draft);
  await db.insert(materials).values({ id: 1, bookTitle: "样书", createdAt: 1 });
  const citation = { articleId: 1, materialId: 1, linkedAt: 1 };
  await db.insert(articleMaterials).values(citation);
  await expect(db.insert(articleMaterials).values(citation).run()).rejects.toThrow();
  await expect(db.delete(materials).run()).rejects.toThrow();
  await db.delete(articles);
  expect(await db.select().from(articleMaterials)).toHaveLength(0);
  expect(await db.select().from(materials)).toHaveLength(1);
});
