import { createClient } from "@libsql/client";
import { readMigrationFiles } from "drizzle-orm/migrator";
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
const draft = { topicSnapshot: "{}", id: 1, topicId: 1, createdAt: 1, updatedAt: 1 };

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

it("requires a snapshot and rejects obsolete statuses", async () => {
  await db.insert(topics).values(topic);
  await db.insert(articles).values(draft);
  await expect(db.$client.execute("UPDATE articles SET topic_snapshot = NULL")).rejects.toThrow();
  await expect(db.$client.execute("UPDATE articles SET status = 'published'")).rejects.toThrow();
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

it("migrates all four legacy states without losing citations or publication metadata", async () => {
  const filename = join(folder, "legacy.sqlite");
  const client = createClient({ url: "file:" + filename });
  const migrations = readMigrationFiles({ migrationsFolder: "drizzle" }).slice(0, 2);
  try {
    await client.execute("CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY, hash TEXT, created_at INTEGER)");
    for (const migration of migrations) {
      for (const sql of migration.sql) await client.execute(sql);
      await client.execute({ sql: "INSERT INTO __drizzle_migrations(hash, created_at) VALUES (?, ?)",
        args: [migration.hash, migration.folderMillis] });
    }
    await client.execute("INSERT INTO reading_materials(id, book_title, created_at) VALUES (1, 'Book', 1)");
    for (const [id, status] of ["draft", "editing", "archived", "published"].entries()) {
      await client.execute({ sql: "INSERT INTO topics(id, source, external_key, title, first_seen_at, last_seen_at) VALUES (?, 'manual', ?, 'Original', 1, 1)",
        args: [id + 1, status] });
      await client.execute({ sql: "INSERT INTO articles(id, topic_id, status, topic_snapshot, created_at, updated_at, published_at, published_url) VALUES (?, ?, ?, ?, 1, 1, ?, ?)",
        args: [id + 1, id + 1, status, id ? "{}" : null, id === 3 ? 100 : null, id === 3 ? "example" : null] });
      await client.execute({ sql: "INSERT INTO article_materials VALUES (?, 1, 1)", args: [id + 1] });
    }
  } finally {
    client.close();
  }
  const migrated = await openDatabase(filename);
  try {
    const rows = await migrated.select().from(articles).orderBy(articles.id);
    expect(rows.map(row => row.status)).toEqual(["editing", "editing", "archived", "archived"]);
    expect(JSON.parse(rows[0].topicSnapshot).title).toBe("Original");
    expect(rows[3]).toMatchObject({ id: 4, publishedAt: 100, publishedUrl: "example" });
    expect(await migrated.$count(articleMaterials)).toBe(4);
    expect((await migrated.$client.execute("PRAGMA foreign_key_check")).rows).toEqual([]);
  } finally {
    migrated.$client.close();
  }
});
