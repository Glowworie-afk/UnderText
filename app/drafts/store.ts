import { randomInt } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { getSchema, type JSONContent } from "@tiptap/core";
import { z } from "zod";
import type { openDatabase } from "../../lib/db";
import { articles, topics } from "../../lib/db/schema";
import { extensions, questions } from "./document";

type DB = Awaited<ReturnType<typeof openDatabase>>;
const now = () => Math.floor(Date.now() / 1000);
const schema = getSchema(extensions);

export async function createOrResume(db: DB, input: string) {
  const title = z.string().trim().min(1).max(150).parse(input).replace(/\s+/g, " ");
  const key = title.normalize("NFC");
  const time = now();
  return db.transaction(async tx => {
    const [topic] = await tx.insert(topics).values({
      source: "manual", externalKey: key, title, firstSeenAt: time, lastSeenAt: time,
    }).onConflictDoUpdate({
      target: [topics.source, topics.externalKey], set: { lastSeenAt: time },
    }).returning({ id: topics.id });
    await tx.insert(articles).values({
      // SQLite can reuse a deleted row ID while a stale editor still has revision zero.
      id: randomInt(1, 2 ** 48), topicId: topic.id, title, createdAt: time, updatedAt: time,
    }).onConflictDoNothing({ target: articles.topicId });
    const [row] = await tx.select({ id: articles.id, status: articles.status })
      .from(articles).where(eq(articles.topicId, topic.id));
    return row;
  });
}

const version = z.object({
  id: z.int().positive(), topicId: z.int().positive(), revision: z.int().nonnegative(),
});
export type Version = z.infer<typeof version>;

function currentDraft(input: Version) {
  const { id, topicId, revision } = version.parse(input);
  return and(eq(articles.id, id), eq(articles.topicId, topicId),
    eq(articles.status, "draft"), eq(articles.revision, revision));
}

export async function writeDraft(db: DB, input: Version, content: JSONContent) {
  const doc = schema.nodeFromJSON(content);
  doc.check();
  if (doc.type !== schema.topNodeType) throw new Error("Invalid document");
  const normalized = doc.toJSON();
  const items = questions(normalized);
  if (new Set(items.map(q => q.id)).size !== items.length) throw new Error("Repeated question");
  const [saved] = await db.update(articles).set({
    content: JSON.stringify(normalized),
    researchContext: JSON.stringify({ questions: items.map(({ id, direction, keywords }) =>
      ({ questionId: id, direction, keywords })) }),
    revision: sql`${articles.revision} + 1`, updatedAt: now(),
  }).where(currentDraft(input)).returning({ revision: articles.revision });
  return saved?.revision ?? null;
}

export async function removeDraft(db: DB, input: Version) {
  const removed = await db.delete(articles).where(currentDraft(input)).returning({ id: articles.id });
  return removed.length === 1;
}
