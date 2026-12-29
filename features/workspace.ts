import { listTopics } from "./discovery/store";
import { and, desc, eq } from "drizzle-orm";
import { database } from "../lib/db";
import { favorites, citations } from "./library/store";
import { articles } from "../lib/db/schema";

export async function workspace(section: string, id: string | undefined) {
  const db = await database();
  const order = [desc(articles.updatedAt), desc(articles.id)];
  if (section === "drafts" || section === "archive") {
    const filter = eq(articles.status, section === "drafts" ? "editing" : "archived");
    const draft = id && Number.isSafeInteger(Number(id)) ? await db.select({
      id: articles.id, title: articles.title, topicId: articles.topicId, status: articles.status,
      revision: articles.revision, content: articles.content,
    }).from(articles).where(and(eq(articles.id, Number(id)), filter)).get() : undefined;
    const rows = draft ? [] : await db.select({
      id: articles.id, topicId: articles.topicId, title: articles.title, status: articles.status,
      revision: articles.revision, updatedAt: articles.updatedAt,
    }).from(articles).where(filter).orderBy(...order);
    return { rows, draft: draft && { ...draft, sources: await citations(db, draft.id) }, total: rows.length };
  }
  if (section === "discover") return { board: await listTopics(db, Math.floor(Date.now() / 1000)) };
  return { library: await favorites(db) };
}
