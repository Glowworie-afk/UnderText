-- Preserve links across the cascading drop inside the migration transaction.
CREATE TABLE __saved_links AS SELECT * FROM article_materials;--> statement-breakpoint
CREATE TABLE `__new_articles` (
	`id` integer PRIMARY KEY NOT NULL,
	`topic_id` integer NOT NULL,
	`status` text DEFAULT 'editing' NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`angle` text,
	`research_context` text DEFAULT '{}' NOT NULL,
	`content` text DEFAULT '{"type":"doc","content":[{"type":"paragraph"}]}' NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`title_examples` text DEFAULT '[]' NOT NULL,
	`cover_path` text,
	`cover_prompt` text,
	`topic_snapshot` text NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`published_at` integer,
	`published_url` text,
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "valid_status" CHECK("__new_articles"."status" in ('editing','archived')),
	CONSTRAINT "valid_context" CHECK(json_type("__new_articles"."research_context") = 'object'),
	CONSTRAINT "valid_content" CHECK(json_type("__new_articles"."content") = 'object'),
	CONSTRAINT "valid_tags" CHECK(json_type("__new_articles"."tags") = 'array'),
	CONSTRAINT "valid_examples" CHECK(json_type("__new_articles"."title_examples") = 'array'),
	CONSTRAINT "valid_snapshot" CHECK(json_type("__new_articles"."topic_snapshot") = 'object')
);
--> statement-breakpoint
INSERT INTO `__new_articles`("id", "topic_id", "status", "title", "angle", "research_context", "content", "tags", "title_examples", "cover_path", "cover_prompt", "topic_snapshot", "revision", "created_at", "updated_at", "published_at", "published_url")
SELECT a.id, a.topic_id,
  CASE WHEN a.status IN ('draft','editing') THEN 'editing' ELSE 'archived' END,
  a.title, a.angle, a.research_context, a.content, a.tags, a.title_examples,
  a.cover_path, a.cover_prompt,
  COALESCE(a.topic_snapshot, (SELECT json_object('title', title, 'source', source, 'url', url)
    FROM topics WHERE id = a.topic_id)),
  a.revision, a.created_at, a.updated_at, a.published_at, a.published_url
FROM articles a;--> statement-breakpoint
DROP TABLE `articles`;--> statement-breakpoint
ALTER TABLE `__new_articles` RENAME TO `articles`;--> statement-breakpoint
INSERT INTO article_materials SELECT * FROM __saved_links EXCEPT SELECT * FROM article_materials;--> statement-breakpoint
DROP TABLE __saved_links;--> statement-breakpoint
CREATE UNIQUE INDEX `articles_topic_id_unique` ON `articles` (`topic_id`);--> statement-breakpoint
CREATE INDEX `idx_article_list` ON `articles` (`status`,`updated_at`);