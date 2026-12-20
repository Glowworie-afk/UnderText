import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { JSONContent } from "@tiptap/core";
import { z } from "zod";
import { articles, materials, articleMaterials } from "../../lib/db/schema";
import { persist, type DB, type Tx } from "../drafts/store";
import { references } from "../drafts/document";

const source = { personalInsight: materials.personalInsight, id: materials.id, bookTitle: materials.bookTitle, chapter: materials.chapter, excerpt: materials.excerpt };
export function favorites(db: DB) {
  return db.select(source).from(materials).where(eq(materials.isFavorite, true))
    .orderBy(desc(materials.createdAt), desc(materials.id));
}

export function citations(db: DB, id: number) {
  return db.select(source).from(articleMaterials).innerJoin(materials, eq(materials.id, articleMaterials.materialId))
    .where(eq(articleMaterials.articleId, id));
}

export async function targets(db: DB) {
  const rows = await db.select({ id: articles.id, title: articles.title, revision: articles.revision,
    updatedAt: articles.updatedAt, materialId: articleMaterials.materialId }).from(articles)
    .leftJoin(articleMaterials, eq(articles.id, articleMaterials.articleId))
    .where(eq(articles.status, "editing")).orderBy(desc(articles.updatedAt), desc(articles.id));
  const list = new Map<number, Omit<typeof rows[number], "materialId"> & { used: number[] }>();
  for (const { materialId, ...row } of rows) {
    if (!list.has(row.id)) list.set(row.id, { ...row, used: [] });
    if (materialId !== null) list.get(row.id)!.used.push(materialId);
  }
  return [...list.values()];
}

export type Target = Awaited<ReturnType<typeof targets>>[number];
const key = z.object({ id: z.int().positive(), revision: z.int().nonnegative() });
export type Destination = z.infer<typeof key>;

async function manuscript(tx: Tx, target: Destination, status: "editing" | "draft") {
  const { id, revision } = key.parse(target);
  return tx.select().from(articles).where(and(eq(articles.id, id), eq(articles.status, status),
    eq(articles.revision, revision))).get();
}

function insert(doc: JSONContent, ids: number[], section?: string) {
  const used = references(doc, section);
  const fresh = ids.filter(id => !used.has(id));
  if (!fresh.length) return false;
  const blocks = doc.content!;
  let index = blocks.length;
  if (section) {
    const start = blocks.findIndex(n => n.type === "question" && n.attrs?.id === section);
    if (start < 0) throw Error("Missing section");
    const next = blocks.findIndex((n, i) => i > start && n.type === "question");
    if (next >= 0) index = next;
  }
  if (blocks[index - 1]?.type === "paragraph" && !blocks[index - 1].content) index--;
  blocks.splice(index, 0, ...fresh.map(materialId => ({ type: "citation", attrs: { materialId } })));
  if (blocks.at(-1)?.type === "citation") blocks.push({ type: "paragraph" });
  return true;
}

export function appendFavorite(db: DB, target: Destination, id: number) {
  return db.transaction(async tx => {
    const row = await manuscript(tx, target, "editing");
    if (!row) return null;
    const found = await tx.select({ id: materials.id }).from(materials)
      .where(and(eq(materials.id, z.int().positive().parse(id)), eq(materials.isFavorite, true))).get();
    if (!found) return null;
    const doc = JSON.parse(row.content);
    return insert(doc, [id]) ? persist(tx, row, doc) : row.revision;
  });
}

// Synthetic fixtures only. Stable identifiers model repeat synchronization.
function samples(now: Date) {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const examples = [
    ["a", "1", "窗边的日历", "第一章 · 留白", "把日程表空出一格，才发现窗外的树换了颜色。", 0],
    ["b", "1", "街角观察", "第二章 · 人群", "车站的长椅上，陌生人总先坐在两端。", 0],
    ["a", "2", "窗边的日历", "第三章 · 慢下来", "那封没寄出的信，后来成了一页日记。", 2],
    ["b", "2", "街角观察", "", "雨停以后，屋檐下的人又各自走开了。", 6],
  ] as const;
  return examples.map(([book, highlightId, bookTitle, chapter, excerpt, days]) => {
    const time = new Date(today);
    time.setDate(time.getDate() - days);
    const highlightedAt = Math.floor(Math.min(now.getTime(), time.getTime() + 3600000 * Number(highlightId)) / 1000);
    return { bookId: "mock-" + book, highlightId, bookTitle: bookTitle + "（模拟）",
      chapter, excerpt, highlightedAt };
  });
}

export async function highlights(db: DB, days: number, now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days === 7 ? 6 : 0));
  const stored = await db.select().from(materials).where(inArray(materials.bookId, ["mock-a", "mock-b"]));
  return samples(now).map(sample => {
    const existing = stored.find(m => m.bookId === sample.bookId && m.highlightId === sample.highlightId);
    return { ...sample, key: sample.bookId + "/" + sample.highlightId, id: existing?.id,
      chapter: existing?.chapter || sample.chapter, highlightedAt: existing?.highlightedAt ?? sample.highlightedAt,
      saved: !!existing?.isFavorite };
  }).filter(h => h.highlightedAt >= start.getTime() / 1000 && h.highlightedAt <= now.getTime() / 1000);
}

export type Highlight = Awaited<ReturnType<typeof highlights>>[number];

const manual = z.object({
  bookTitle: z.string().trim().min(1).max(300), chapter: z.string().trim().max(300),
  personalInsight: z.string().trim().min(1).max(3000),
}).strict();
const selectionSchema = z.union([manual, z.object({ key: z.string(), chapter: z.string().trim().max(160) })]);
export type Selection = z.infer<typeof selectionSchema>[];

export async function applyHighlights(db: DB, selection: Selection,
  target?: Destination & { section: string }) {
  const chosen = z.array(selectionSchema).min(1).max(50).parse(selection);
  const available = chosen.some(c => "key" in c) ? await highlights(db, 7) : [];
  return db.transaction(async tx => {
    const row = target && await manuscript(tx, target, "draft");
    if (target && !row) return null;
    const entries = [];
    for (const choice of chosen) {
      if ("personalInsight" in choice) {
        const existing = await tx.select(source).from(materials).where(and(
          isNull(materials.bookId), isNull(materials.excerpt), eq(materials.bookTitle, choice.bookTitle),
          eq(materials.chapter, choice.chapter), eq(materials.personalInsight, choice.personalInsight))).get();
        if (existing && !target) await tx.update(materials).set({ isFavorite: true }).where(eq(materials.id, existing.id));
        const entry = existing ?? (await tx.insert(materials).values({
          ...choice, createdAt: Math.floor(Date.now() / 1000), isFavorite: !target,
        }).returning(source))[0];
        entries.push(entry);
        continue;
      }
      const item = available.find(h => h.key === choice.key);
      if (!item) throw Error("Unknown highlight");
      const { bookId, highlightId, bookTitle, excerpt, highlightedAt } = item;
      const chapter = item.chapter || choice.chapter;
      const [entry] = await tx.insert(materials).values({
        bookId, highlightId, bookTitle, chapter, excerpt, highlightedAt,
        createdAt: Math.floor(Date.now() / 1000), isFavorite: !target,
      }).onConflictDoUpdate({ target: [materials.bookId, materials.highlightId],
        set: { chapter, isFavorite: target ? undefined : true } }).returning(source);
      entries.push(entry);
    }
    if (!row || !target) return { entries };
    const doc = JSON.parse(row.content);
    const changed = insert(doc, [...new Set(entries.map(e => e.id))], z.string().parse(target.section));
    const revision = changed ? await persist(tx, row, doc) : row.revision;
    if (revision === null) throw Error("Stale revision");
    return { entries, doc, revision };
  });
}
