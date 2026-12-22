import { sql } from "drizzle-orm";
import {
  check, index, integer, primaryKey, sqliteTable, text, unique,
} from "drizzle-orm/sqlite-core";

const favorite = () => integer("is_favorite", { mode: "boolean" }).notNull().default(false);

export const topics = sqliteTable("topics", {
  id: integer().primaryKey(),
  source: text().notNull(),
  externalKey: text("external_key").notNull(),
  title: text().notNull(),
  url: text(),
  rank: integer(),
  detail: text(),
  sourcePublishedAt: integer("source_published_at"),
  firstSeenAt: integer("first_seen_at").notNull(),
  lastSeenAt: integer("last_seen_at").notNull(),
  isFavorite: favorite(),
}, t => [
  unique().on(t.source, t.externalKey),
  check("valid_rank", sql`${t.rank} > 0`),
  check("seen_in_order", sql`${t.lastSeenAt} >= ${t.firstSeenAt}`),
  check("topic_favorite", sql`${t.isFavorite} in (0,1)`),
  index("idx_topics_recent").on(t.lastSeenAt),
]);

export const articles = sqliteTable("articles", {
  id: integer().primaryKey(),
  topicId: integer("topic_id").notNull().unique().references(() => topics.id, { onDelete: "restrict" }),
  status: text({ enum: ["draft", "editing", "archived", "published"] }).notNull().default("draft"),
  title: text().notNull().default(""),
  angle: text(),
  researchContext: text("research_context").notNull().default("{}"),
  content: text().notNull().default('{"type":"doc","content":[{"type":"paragraph"}]}'),
  tags: text().notNull().default("[]"),
  titleExamples: text("title_examples").notNull().default("[]"),
  coverPath: text("cover_path"),
  coverPrompt: text("cover_prompt"),
  topicSnapshot: text("topic_snapshot"),
  revision: integer().notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  publishedAt: integer("published_at"),
  publishedUrl: text("published_url"),
}, t => [
  check("valid_status", sql`${t.status} in ('draft','editing','archived','published')`),
  check("valid_context", sql`json_type(${t.researchContext}) = 'object'`),
  check("valid_content", sql`json_type(${t.content}) = 'object'`),
  check("valid_tags", sql`json_type(${t.tags}) = 'array'`),
  check("valid_examples", sql`json_type(${t.titleExamples}) = 'array'`),
  check("valid_snapshot", sql`json_type(${t.topicSnapshot}) = 'object'`),
  check("snapshot_on_save", sql`(${t.status} = 'draft') = (${t.topicSnapshot} is null)`),
  check("publish_time", sql`(${t.status} = 'published') = (${t.publishedAt} is not null)`),
  check("publish_url", sql`${t.status} = 'published' or ${t.publishedUrl} is null`),
  index("idx_article_list").on(t.status, t.updatedAt),
]);

export const materials = sqliteTable("reading_materials", {
  id: integer().primaryKey(),
  bookId: text("book_id"),
  highlightId: text("highlight_id"),
  chapterUid: text("chapter_uid"),
  highlightedAt: integer("highlighted_at"),
  excerpt: text(),
  isFavorite: favorite(),
  bookTitle: text("book_title").notNull(),
  author: text(),
  chapter: text(),
  location: text(),
  personalInsight: text("personal_insight").notNull().default(""),
  createdAt: integer("created_at").notNull(),
}, t => [
  check("material_favorite", sql`${t.isFavorite} in (0,1)`),
  check("highlight_book", sql`${t.highlightId} is null or ${t.bookId} is not null`),
  unique().on(t.bookId, t.highlightId),
]);

export const articleMaterials = sqliteTable("article_materials", {
  articleId: integer("article_id").notNull().references(() => articles.id, { onDelete: "cascade" }),
  materialId: integer("material_id").notNull().references(() => materials.id, { onDelete: "restrict" }),
  linkedAt: integer("linked_at").notNull(),
}, t => [
  primaryKey({ columns: [t.articleId, t.materialId] }),
  index("idx_material_usage").on(t.materialId, t.articleId),
]);
