CREATE TABLE `article_materials` (
	`article_id` integer NOT NULL,
	`material_id` integer NOT NULL,
	`linked_at` integer NOT NULL,
	PRIMARY KEY(`article_id`, `material_id`),
	FOREIGN KEY (`article_id`) REFERENCES `articles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`material_id`) REFERENCES `reading_materials`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `idx_material_usage` ON `article_materials` (`material_id`,`article_id`);--> statement-breakpoint
CREATE TABLE `articles` (
	`id` integer PRIMARY KEY NOT NULL,
	`topic_id` integer NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`angle` text,
	`research_context` text DEFAULT '{}' NOT NULL,
	`content` text DEFAULT '{"type":"doc","content":[{"type":"paragraph"}]}' NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`title_examples` text DEFAULT '[]' NOT NULL,
	`cover_path` text,
	`cover_prompt` text,
	`topic_snapshot` text,
	`revision` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`published_at` integer,
	`published_url` text,
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "valid_status" CHECK("articles"."status" in ('draft','editing','archived','published')),
	CONSTRAINT "valid_context" CHECK(json_type("articles"."research_context") = 'object'),
	CONSTRAINT "valid_content" CHECK(json_type("articles"."content") = 'object'),
	CONSTRAINT "valid_tags" CHECK(json_type("articles"."tags") = 'array'),
	CONSTRAINT "valid_examples" CHECK(json_type("articles"."title_examples") = 'array'),
	CONSTRAINT "valid_snapshot" CHECK(json_type("articles"."topic_snapshot") = 'object'),
	CONSTRAINT "snapshot_on_save" CHECK(("articles"."status" = 'draft') = ("articles"."topic_snapshot" is null)),
	CONSTRAINT "publish_time" CHECK(("articles"."status" = 'published') = ("articles"."published_at" is not null)),
	CONSTRAINT "publish_url" CHECK("articles"."status" = 'published' or "articles"."published_url" is null)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `articles_topic_id_unique` ON `articles` (`topic_id`);--> statement-breakpoint
CREATE INDEX `idx_article_list` ON `articles` (`status`,`updated_at`);--> statement-breakpoint
CREATE TABLE `reading_materials` (
	`id` integer PRIMARY KEY NOT NULL,
	`book_id` text,
	`highlight_id` text,
	`chapter_uid` text,
	`highlighted_at` integer,
	`excerpt` text,
	`is_favorite` integer DEFAULT false NOT NULL,
	`book_title` text NOT NULL,
	`author` text,
	`chapter` text,
	`location` text,
	`personal_insight` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "material_favorite" CHECK("reading_materials"."is_favorite" in (0,1)),
	CONSTRAINT "highlight_book" CHECK("reading_materials"."highlight_id" is null or "reading_materials"."book_id" is not null)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reading_materials_book_id_highlight_id_unique` ON `reading_materials` (`book_id`,`highlight_id`);--> statement-breakpoint
CREATE TABLE `topics` (
	`id` integer PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`external_key` text NOT NULL,
	`title` text NOT NULL,
	`url` text,
	`rank` integer,
	`source_published_at` integer,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`is_favorite` integer DEFAULT false NOT NULL,
	CONSTRAINT "valid_rank" CHECK("topics"."rank" > 0),
	CONSTRAINT "seen_in_order" CHECK("topics"."last_seen_at" >= "topics"."first_seen_at"),
	CONSTRAINT "topic_favorite" CHECK("topics"."is_favorite" in (0,1))
);
--> statement-breakpoint
CREATE INDEX `idx_topics_recent` ON `topics` (`last_seen_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `topics_source_external_key_unique` ON `topics` (`source`,`external_key`);