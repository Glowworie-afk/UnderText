import { randomInt } from "node:crypto";
import { and, eq, notInArray, sql } from "drizzle-orm";
import { getSchema, type JSONContent } from "@tiptap/core";
import { z } from "zod";
import type { openDatabase } from "../../lib/db";
import { articleMaterials, articles, topics } from "../../lib/db/schema";
import { extensions, questions, references } from "./document";

export type DB = Awaited<ReturnType<typeof openDatabase>>;
const now = () => Math.floor(Date.now() / 1000);
export const schema = getSchema(extensions());

export async function createOrResume(db: DB, input: string | number) {
  const time = now();
  return db.transaction(async tx => {
    let topic;
    if (typeof input === "number") {
      topic = await tx.select().from(topics).where(eq(topics.id, z.int().positive().parse(input))).get();
      if (!topic) throw Error("Topic unavailable");
    } else {
      const title = z.string().trim().min(1).max(150).parse(input).replace(/\s+/g, " ");
      const key = title.normalize("NFC");
      [topic] = await tx.insert(topics).values({
        source: "manual", externalKey: key, title, firstSeenAt: time, lastSeenAt: time,
      }).onConflictDoUpdate({
        target: [topics.source, topics.externalKey], set: { lastSeenAt: time },
      }).returning();
    }
    await tx.insert(articles).values({
      // SQLite can reuse a deleted row ID while a stale editor still has revision zero.
      id: randomInt(1, 2 ** 48), topicId: topic.id, title: topic.title.slice(0, 150), createdAt: time, updatedAt: time,
    }).onConflictDoNothing({ target: articles.topicId });
    const [row] = await tx.select({ id: articles.id, status: articles.status })
      .from(articles).where(eq(articles.topicId, topic.id));
    return row;
  });
}

const version = z.object({
  status: z.enum(["draft", "editing", "archived", "published"]),
  id: z.int().positive(), topicId: z.int().positive(), revision: z.int().nonnegative(),
});
export type Version = z.infer<typeof version>;

function currentRow(input: Version) {
  const { id, topicId, revision, status } = version.parse(input);
  return and(eq(articles.id, id), eq(articles.topicId, topicId),
    eq(articles.status, status), eq(articles.revision, revision));
}

export async function writeDocument(db: DB, input: Version, content: JSONContent, title?: string) {
  return db.transaction(tx => persist(tx, input, content, title));
}

export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

export async function persist(db: Tx, input: Version, content: JSONContent, title?: string) {
  if (input.status === "published") return null;
  const doc = schema.nodeFromJSON(content);
  doc.check();
  if (doc.type !== schema.topNodeType) throw new Error("Invalid document");
  const normalized = doc.toJSON();
  const items = questions(normalized);
  if (new Set(items.map(q => q.id)).size !== items.length) throw new Error("Repeated question");
  const [saved] = await db.update(articles).set({
    title: title === undefined ? undefined : z.string().max(150).parse(title),
    content: JSON.stringify(normalized),
    researchContext: JSON.stringify({ questions: items.map(({ id, direction, keywords }) =>
      ({ questionId: id, direction, keywords })) }),
    revision: sql`${articles.revision} + 1`, updatedAt: now(),
  }).where(currentRow(input)).returning({ revision: articles.revision });
  if (!saved) return null;
  const ids = [...references(normalized)];
  await db.delete(articleMaterials).where(and(eq(articleMaterials.articleId, input.id),
    ids.length ? notInArray(articleMaterials.materialId, ids) : undefined));
  if (ids.length) await db.insert(articleMaterials).values(ids.map(materialId => ({
    articleId: input.id, materialId, linkedAt: now(),
  }))).onConflictDoNothing();
  return saved.revision;
}

export async function removeDraft(db: DB, input: Version) {
  if (input.status !== "draft") return false;
  const removed = await db.delete(articles).where(currentRow(input)).returning({ id: articles.id });
  return removed.length === 1;
}

// A single conditional UPDATE keeps the snapshot and transition atomic.
export async function advance(db: DB, input: Version) {
  const row = version.parse(input);
  const changes = {
    draft: {
      status: "editing",
      topicSnapshot: sql`(SELECT json_object('title', title, 'source', source, 'url', url)
        FROM topics WHERE id = ${row.topicId})`,
    },
    editing: { status: "archived" },
    archived: { status: "published", publishedAt: now() },
    published: { status: "archived", publishedAt: null, publishedUrl: null },
  } as const;
  const [updated] = await db.update(articles).set({
    ...changes[row.status], updatedAt: now(), revision: sql`${articles.revision} + 1`,
  }).where(currentRow(row)).returning({ status: articles.status });
  return updated?.status ?? null;
}
