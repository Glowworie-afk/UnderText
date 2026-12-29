# UnderText · 数据库设计

v0.2 · 2026-12-19 · 待审阅 · [产品需求](PRD.md) · [技术架构](ARCHITECTURE.md)

首版使用本机 SQLite 和 Drizzle ORM，单人使用。四张核心表支持多个热点同时写作、跨文章复用素材，以及按文章追溯来源。下方 SQL 是可验证的设计示例，应用开发时以 Drizzle 定义和迁移为准。

## 1. 实体关系

```mermaid
erDiagram
    TOPICS ||--o| ARTICLES : "最多创作一篇"
    ARTICLES ||--o{ ARTICLE_MATERIALS : "引用"
    READING_MATERIALS ||--o{ ARTICLE_MATERIALS : "被引用"
    TOPICS {
        integer id PK
        text source
        text external_key
        integer is_favorite
        integer last_seen_at
    }
    ARTICLES {
        integer id PK
        integer topic_id FK, UK
        text status
        integer revision
    }
    READING_MATERIALS {
        integer id PK
        text book_title
        text chapter
        integer is_favorite
        text highlight_id
    }
    ARTICLE_MATERIALS {
        integer article_id PK, FK
        integer material_id PK, FK
        integer linked_at
    }
```

每篇文章必须有一个选题。用户自拟的热点也创建选题，来源记为 manual。再次打开已有文章的选题时，直接恢复编辑或查看归档。热点下的研究问题只属于稿件，不创建新选题。同一事件在不同平台的记录独立，一对一约束只针对同一选题 ID。

## 2. 表结构与约定

时间统一为 UTC Unix 秒，界面按本地时区显示。布尔值用 0 和 1。JSON 用 TEXT 存储，数据库检查合法性，应用校验字段结构。每个连接都要在事务外开启外键，并验证设置生效。

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE topics (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  external_key TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT,
  rank INTEGER CHECK (rank > 0),
  detail TEXT,
  source_published_at INTEGER,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL CHECK (last_seen_at >= first_seen_at),
  is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0,1)),
  UNIQUE (source, external_key)
);

CREATE TABLE articles (
  id INTEGER PRIMARY KEY,
  topic_id INTEGER NOT NULL UNIQUE REFERENCES topics(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','editing','archived','published')),
  title TEXT NOT NULL DEFAULT '',
  angle TEXT,
  research_context TEXT NOT NULL DEFAULT '{}' CHECK (json_type(research_context) = 'object'),
  content TEXT NOT NULL DEFAULT '{"type":"doc","content":[{"type":"paragraph"}]}'
    CHECK (json_type(content) = 'object'),
  tags TEXT NOT NULL DEFAULT '[]' CHECK (json_type(tags) = 'array'),
  title_examples TEXT NOT NULL DEFAULT '[]' CHECK (json_type(title_examples) = 'array'),
  cover_path TEXT,
  cover_prompt TEXT,
  topic_snapshot TEXT CHECK (topic_snapshot IS NULL OR json_type(topic_snapshot) = 'object'),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER,
  published_url TEXT,
  CHECK ((status = 'draft') = (topic_snapshot IS NULL)),
  CHECK ((status = 'published') = (published_at IS NOT NULL)),
  CHECK (status = 'published' OR published_url IS NULL)
);

CREATE TABLE reading_materials (
  id INTEGER PRIMARY KEY,
  book_id TEXT,
  highlight_id TEXT,
  chapter_uid TEXT,
  highlighted_at INTEGER,
  excerpt TEXT,
  is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0,1)),
  book_title TEXT NOT NULL,
  author TEXT,
  chapter TEXT,
  location TEXT,
  personal_insight TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  CHECK (highlight_id IS NULL OR book_id IS NOT NULL),
  UNIQUE (book_id, highlight_id)
);

CREATE TABLE article_materials (
  article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  material_id INTEGER NOT NULL REFERENCES reading_materials(id) ON DELETE RESTRICT,
  linked_at INTEGER NOT NULL,
  PRIMARY KEY (article_id, material_id)
);

CREATE INDEX idx_topics_recent ON topics(last_seen_at DESC);
CREATE INDEX idx_article_list ON articles(status, updated_at DESC);
CREATE INDEX idx_material_usage ON article_materials(material_id, article_id);
```

### 字段如何使用

|位置|写入和读取规则|
|---|---|
|topics.external_key|优先采用稳定的平台 ID，缺失时用规范化链接。自拟选题以标题去除首尾空白、合并连续空白并做 NFC 规范化后的文本为键，同名恢复原稿。刷新按来源和键更新，不覆盖手动收藏。|
|topics.last_seen_at|最近实际观察到上榜的时间。缓存重读不更新。rank 只存最近一次排名，未知留空。|
|articles.id|创建稿件时分配正的 48 位随机整数，避免 SQLite 删除后自动重用旧稿 ID，旧标签页不能误写同题新稿。|
|articles.status|draft 为工作区草稿，editing 为编辑中的正文，archived 为归档未发布，published 为归档已发布。归档列表只查后两种。|
|articles.content|编辑板和正文共用一份富文本文档。问题标题带稳定的 questionId，用户文字直接保存在段落里，引用节点用 materialId 指向素材。无需复制正文或保留独立大纲。|
|articles.research_context|保留已确认问题的标识、方向、检索词，以及可选背景和来源。标题文本以文档为准。未选问题、候选书、推荐批次、时间筛选和目标文章不落库。|
|articles.topic_snapshot|从 draft 首次保存为 editing 时复制当时的标题、来源及链接。后续编辑、归档及发布不覆盖。原选题仍由外键保护。|
|articles.published_at / published_url|手动标记时写入时间及可选链接。建议改回未发布时清空两项，确认前说明影响。本设计不保留发布历史。|
|articles.angle / tags / title_examples / cover_*|沿用已有的可选写作辅助字段，不参与状态切换，图片仅保存相对路径。|
|reading_materials|同一条划线供多篇稿件使用。只有点击收藏或插入才创建。is_favorite 独立控制素材库可见性，和 topics.is_favorite 无关。|
|reading_materials.excerpt|仅在允许时保存选中原文。出处、原文和个人理解分开。书籍与章节标识联合定位目录，同步划线的书名和章节按来源保存，不提供手动修改。|
|article_materials|每篇稿件与同一素材只建一条关系。同一素材若在不同问题下出现多次，移除最后一个引用节点时才删除关系。|

本机单账号下按 book_id 与 highlight_id 去重。微信读书来源以 weread-local 为本地命名空间，使用书籍与划线组合标识的 SHA-256 摘要去重，不保存原始标识。勾选添加、插入或确认补回时写入原文。冲突时只补空原文，不覆盖已有摘录和历史个人理解。同一本书同一章节可有多条划线。手工登记可留空外部标识，SQLite 允许多行 NULL，应用不能依赖此唯一键对手工记录去重。外部标识不能保存时只做会话内去重，跨会话复用时选择已有素材。

## 3. 写入与状态约束

|动作|原状态 → 新状态|同一次写入的内容|
|---|---|---|
|开始选题|无 → draft|按 topic_id 创建或查回已有稿件。冲突不得覆盖旧稿。|
|保存为文章|draft → editing|写入最终编辑内容、标题、选题快照与引用关系，保留原 ID。|
|保存并归档|editing → archived|保存最后修改，移出写作工作区，进入未发布。|
|标记已发布|archived → published|写入发布时间及可选链接。重复请求返回现有状态。|
|改为未发布|published → archived|清空发布信息，不重新加入写作工作区。|
|普通保存|原状态不变|可编辑各阶段的内容，不能以普通保存改变状态。|

数据库 CHECK 保证每行字段组合有效。允许的状态迁移由服务端限定原状态与修订号，不能仅靠 CHECK 阻止跳步。写入前结束待提交的自动保存。以下为三个独立操作示例。

```sql
-- 工作区包含全部未归档稿件。
SELECT id, title, status, updated_at FROM articles
WHERE status IN ('draft', 'editing')
ORDER BY updated_at DESC, id DESC;

-- 素材库选文仅限 editing。归档页分别查询 archived、published。
SELECT id, title, updated_at, revision FROM articles
WHERE status = 'editing'
ORDER BY updated_at DESC, id DESC LIMIT :limit OFFSET :offset;

-- 普通保存，expected_status 由业务入口限定。
UPDATE articles SET content = :content, updated_at = :now, revision = revision + 1
WHERE id = :id AND status = :expected_status AND revision = :expected;

-- 首次成文，快照从本地热点记录取值。
UPDATE articles SET status = 'editing', title = :title, content = :content,
  topic_snapshot = (SELECT json_object('title', t.title, 'source', t.source, 'url', t.url)
                    FROM topics t WHERE t.id = articles.topic_id),
  updated_at = :now, revision = revision + 1
WHERE id = :id AND status = 'draft' AND revision = :expected;
```

### 事务与删除

- 文档保存、引用关系的增删及状态更新在同一事务完成。写入影响零行时回滚，区分重复请求、状态已变和修订冲突。保留未保存输入，不静默覆盖。
- 收藏只设置素材的 is_favorite。单独插入不改变已有收藏值。取消收藏不删除素材，删除动作与取消收藏分开。素材库只查 is_favorite = 1，选题收藏只查 topics.is_favorite = 1。
- 同步页插入只允许 draft。素材库插入只允许 editing，按明确选择的目标 ID 和修订号更新。已产生引用的素材由 RESTRICT 保护。重复点击不得重复插入正文节点。
- 确认删除仅允许 draft 或 editing。删除稿件级联删除关联行，不删除阅读素材和原热点。归档不提供删除入口，服务端必须检查状态。
- 未实现数据库迁移。本稿为新库建表示例，若已有旧库，先备份，按旧稿件实际阶段映射 editing，补齐快照再迁移，不得直接覆盖用户文件。

## 4. 清理与索引

打开热点发现或刷新榜单时计算 cutoff = 当前 UTC 秒数 − 259200。热榜只显示非手动来源且 last_seen_at 大于等于 cutoff 的记录。刚好 72 小时仍显示。过期后即使原记录保留，也从热榜隐藏。手动笔记来源为 xiaohongshu，不受榜单时限影响。detail 存放来源提供的摘要、检索词或影片资料。小红书近 7 天高赞筛选属于后续独立需求。

```sql
DELETE FROM topics
WHERE source IN ('weibo', 'zhihu', 'bilibili', 'douban')
  AND last_seen_at < :cutoff
  AND is_favorite = 0
  AND NOT EXISTS (SELECT 1 FROM articles WHERE articles.topic_id = topics.id);
```

- 核心规则是任何关联文章都保护热点，包括已发布文章。无需 is_used 或 is_editing 字段。自拟选题不参与自动清理。
- 来源联合唯一键服务于采集去重。topic_id 的唯一约束同时加速查找关联文章。最近观察时间索引用于范围查询和排序。
- 关联表主键支持按文章找素材，反向索引支持按素材查引用。先不单独索引收藏标记，后续根据真实数据分布和查询计划评估。

## 5. 验收重点

以 SQLite 内存库验证四表外键、一对一、状态字段约束、快照时机、引用去重、删除保护、72 小时边界及过期修订拒写。应用层另测编辑器恢复、多问题引用、断电、同步延迟与权限降级。

检索词库复用问题的 keywords 数组。当前勾选只在写作会话内保留，重新打开按原顺序取前五个，无数据库迁移。
