import { createHash } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import type { JSONContent } from "@tiptap/core";
import { z } from "zod";
import { articles, materials, articleMaterials } from "../../lib/db/schema";
import { Transform } from "@tiptap/pm/transform";
import { persist, schema, type DB, type Tx } from "../drafts/store";
import { references } from "../drafts/document";

export const highlightKey = (key: string) => createHash("sha256").update(key).digest("hex");

const source = { highlightId: materials.highlightId, highlightedAt: materials.highlightedAt, personalInsight: materials.personalInsight, id: materials.id, bookTitle: materials.bookTitle, chapter: materials.chapter, excerpt: materials.excerpt };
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

function insert(doc: JSONContent, ids: number[], section?: string, caret?: number) {
  if (caret !== undefined) {
    const root = schema.nodeFromJSON(doc);
    const pos = z.int().min(0).max(root.content.size).parse(caret);
    let key = "";
    root.nodesBetween(0, pos, node => {
      if (node.type.name === "question") key = node.attrs.id;
    });
    const used = references(doc, key);
    const nodes = ids.filter(id => !used.has(id)).map(materialId => schema.nodes.citation.create({ materialId }));
    if (!nodes.length) return false;
    const tr = new Transform(root).insert(pos, nodes);
    if (!tr.docChanged) throw Error("Invalid insertion point");
    if (tr.doc.lastChild?.isAtom) tr.insert(tr.doc.content.size, schema.nodes.paragraph.create());
    // ProseMirror attributes have a null prototype. Server Actions require plain objects.
    doc.content = structuredClone(tr.doc.toJSON().content);
    return true;
  }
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

const selectionSchema = z.object({
  bookTitle: z.string().trim().min(1).max(300), chapter: z.string().trim().max(300),
  excerpt: z.string().refine(value => !!value.trim()).optional(),
  key: z.string().min(1).max(2048), highlightedAt: z.int().nonnegative(),
}).strict();
export type Selection = z.infer<typeof selectionSchema>[];

export type InsertTarget = Destination & { section: string; caret?: number; status?: string };

export async function applyHighlights(db: DB, selection: Selection | number, target?: InsertTarget) {
  const chosen = typeof selection === "number" ? [] : z.array(selectionSchema).min(1).max(50).parse(selection);
  return db.transaction(async tx => {
    const row = target && await manuscript(tx, target, target.status === "editing" ? "editing" : "draft");
    if (target && !row) return null;
    const entries = [];
    if (typeof selection === "number") {
      const entry = await tx.select(source).from(materials)
        .where(and(eq(materials.id, z.int().positive().parse(selection)), eq(materials.isFavorite, true))).get();
      if (!entry || !target) throw Error("Missing favorite");
      entries.push(entry);
    }
    for (const { key, ...choice } of chosen) {
      const highlightId = highlightKey(key);
      const [entry] = await tx.insert(materials).values({
        ...choice, bookId: "weread-local", highlightId, createdAt: Math.floor(Date.now() / 1000), isFavorite: !target,
      }).onConflictDoUpdate({
        target: [materials.bookId, materials.highlightId],
        set: {
          bookTitle: choice.bookTitle, chapter: choice.chapter, isFavorite: target ? undefined : true,
          excerpt: choice.excerpt === undefined ? undefined :
            sql`CASE WHEN trim(coalesce(${materials.excerpt}, '')) = '' THEN excluded.excerpt ELSE ${materials.excerpt} END`,
        },
      }).returning(source);
      entries.push(entry);
    }
    if (!row || !target) return { entries };
    const doc = JSON.parse(row.content);
    const changed = insert(doc, [...new Set(entries.map(e => e.id))], z.string().parse(target.section), target.caret);
    const revision = changed ? await persist(tx, row, doc) : row.revision;
    if (revision === null) throw Error("Stale revision");
    return { entries, doc, revision };
  });
}
