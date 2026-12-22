import { randomInt } from "node:crypto";
import { and, desc, eq, gte, inArray, lt, notExists, or, sql } from "drizzle-orm";
import type { database } from "../../lib/db";
import { articles, topics } from "../../lib/db/schema";
import { feeds, type parseFeed } from "./boards";

type DB = Awaited<ReturnType<typeof database>>;
const board = inArray(topics.source, Object.keys(feeds));
const manual = eq(topics.source, "xiaohongshu");
const cutoff = (now: number) => now - 72 * 3600;
const newId = () => randomInt(1, 2 ** 48);

export async function collect(db: DB, entries: ReturnType<typeof parseFeed>, now: number) {
  if (!entries.length) return;
  await db.insert(topics).values(entries.map(row => ({
    ...row, id: newId(), firstSeenAt: now, lastSeenAt: now,
  }))).onConflictDoUpdate({
    target: [topics.source, topics.externalKey],
    set: { title: sql`excluded.title`, detail: sql`excluded.detail`, rank: sql`excluded.rank`,
      url: sql`excluded.url`, lastSeenAt: now },
    setWhere: lt(topics.lastSeenAt, now),
  });
}

export function cleanup(db: DB, now: number) {
  return db.delete(topics).where(and(board, lt(topics.lastSeenAt, cutoff(now)),
    eq(topics.isFavorite, false),
    notExists(db.select({ id: articles.id }).from(articles).where(eq(articles.topicId, topics.id)))));
}

export function listTopics(db: DB, now: number) {
  return db.select({ id: topics.id, source: topics.source, title: topics.title, url: topics.url,
    rank: topics.rank, detail: topics.detail, lastSeenAt: topics.lastSeenAt, isFavorite: topics.isFavorite,
    status: articles.status }).from(topics).leftJoin(articles, eq(articles.topicId, topics.id))
    .where(or(manual, and(board, or(gte(topics.lastSeenAt, cutoff(now)), eq(topics.isFavorite, true)))))
    .orderBy(desc(topics.lastSeenAt), topics.rank, desc(topics.id));
}
export type Topic = Awaited<ReturnType<typeof listTopics>>[number];

export async function addNote(db: DB, title: string, link: string, now: number) {
  const url = new URL(link.trim());
  const short = url.hostname === "xhslink.com";
  const id = short ? url.pathname.match(/^\/(?:[am]\/)?([\w-]+)\/?$/)?.[1]
    : /^(www\.)?xiaohongshu\.com$/.test(url.hostname)
      && url.pathname.match(/^\/(?:explore|discovery\/item)\/([\w-]+)\/?$/)?.[1];
  if (!id || url.protocol !== "https:" || url.username || url.password || url.port ||
    !title.trim() || title.length > 150 || link.length > 2048) throw Error("Invalid note");
  url.hash = "";
  const externalKey = short ? "short:" + url.pathname.replace(/\/$/, "") : id;
  await db.insert(topics).values({ id: newId(), source: "xiaohongshu", externalKey,
    title: title.trim(), url: url.href, firstSeenAt: now, lastSeenAt: now })
    .onConflictDoNothing({ target: [topics.source, topics.externalKey] });
}
