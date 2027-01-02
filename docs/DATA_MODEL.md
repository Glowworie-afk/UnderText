# UnderText · 数据模型

[技术架构](ARCHITECTURE.md) · [Drizzle 定义](../lib/db/schema.ts) · [迁移目录](../drizzle/) · [数据库测试](../lib/db/database.test.ts)

## 1. 表与关系

```mermaid
erDiagram
    topics ||--o| articles : "对应"
    articles ||--o{ article_materials : "引用"
    reading_materials ||--o{ article_materials : "被引用"
```

| 表 | 一行代表什么 | 关键约束和索引 |
| --- | --- | --- |
| `topics` | 一个来源中的选题 | `(source, external_key)` 唯一，按 `last_seen_at` 建索引 |
| `articles` | 一份可继续编辑的稿件 | `topic_id` 唯一且不可为空，按 `(status, updated_at)` 建索引 |
| `reading_materials` | 一条已保存的阅读素材 | `(book_id, highlight_id)` 唯一，有划线标识时必须有书籍标识 |
| `article_materials` | 某篇稿件引用了某条素材 | 主键为 `(article_id, material_id)`，反向索引为 `(material_id, article_id)` |

时间使用 Unix 秒，收藏标记用 0 或 1。SQLite 的唯一约束允许多个空值，因此素材去重依赖写入时提供完整的标识组合。应用在[打开数据库](../lib/db/index.ts)时启用外键并运行迁移。

## 2. 选题与稿件

[榜单采集](../features/discovery/store.ts)按来源与外部标识合并选题。筛选和清理使用 `last_seen_at`，允许 `source_published_at` 为空。手动选题以规范化标题为外部标识。

[创建稿件](../features/drafts/store.ts)时把原选题标题、来源与链接写入 `topic_snapshot`。标题可独立更新。状态仅允许 `editing` 和 `archived`。

| 字段 | 内容与写入规则 |
| --- | --- |
| `content` | Tiptap 文档 JSON，保存文字、问题节点和引文的位置 |
| `research_context` | 保存时从问题节点提取的 ID、方向和有序词库。不会保存临时背景、当前选词或推荐分页 |
| `revision` | 条件写入使用的修订号。每次成功保存或归档后递增 |
| `published_at`、`published_url` | 兼容历史发布信息。当前界面不按这些字段分组 |

下面的简化示例展示[问题和引用节点](../features/drafts/document.ts)怎样出现在同一篇稿件中。素材 42 的原文和出处由素材表提供。

```json
{
  "type": "doc",
  "content": [
    {
      "type": "question",
      "attrs": {
        "id": "a1bdc1ec-6074-4d5a-8881-bfec1eb12345",
        "title": "共同阅读会怎样影响注意力？",
        "direction": "环境心理学",
        "keywords": ["共同在场", "注意力"]
      }
    },
    { "type": "paragraph", "content": [{ "type": "text", "text": "先区分安静环境与他人在场的影响。" }] },
    { "type": "citation", "attrs": { "materialId": 42 } }
  ]
}
```

## 3. 一条划线如何被复用

[素材写入逻辑](../features/library/store.ts)以微信读书的书籍 ID 和划线 ID 组成键，取 SHA-256 摘要存入 `highlight_id`。该路径的 `book_id` 保存固定值 `weread-local`。不能用这个字段直接请求微信读书目录。

- 收藏写入 `is_favorite`。插入引用单独维护关联，同一篇稿件内的多个引用位置共享一条关联，最后一处移除后才解除。
- 删除稿件级联删除关联行，保留选题和素材。素材仍被引用时禁止删除，取消收藏不受影响。
- 补回原文只更新标识匹配且原文为空的记录，保留 ID 与历史个人理解。所有引用该素材的稿件都能读到补回的原文。

## 4. 写入冲突与迁移

写入时同时匹配稿件 ID、选题 ID、状态和修订号。文档与引用关系同事务提交。过期页面不能覆盖新版本。归档在待保存内容提交后单独执行条件更新。

| 迁移 | 目的 |
| --- | --- |
| [0000](../drizzle/0000_initial.sql) | 建立四张表、外键和索引 |
| [0001](../drizzle/0001_topic_detail.sql) | 增加选题详情字段 |
| [0002](../drizzle/0002_manuscript_states.sql) | 合并旧状态，补齐选题快照，保留历史发布字段，并在重建表后恢复缺失的引用关联 |

升级前备份个人数据库。用临时库验证初始化、升级与重复打开，核对稿件 ID、引用数量和外键。见[数据库测试](../lib/db/database.test.ts)与[引用测试](../features/library/store.test.ts)。
