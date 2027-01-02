# Changelog

## 未发布

- 写作工作区合并草稿和编辑中文章，移除最近编辑与本地工作区。新建后可直接修改标题、插入素材和归档。
- 归档改用统一的可编辑列表，移除发布标记。升级前请备份数据库，详见[迁移说明](docs/DATA_MODEL.md#4-写入冲突与迁移)。
- 首次进入研究取材自动生成问题，固定顶部与底部操作。可多选按标题推荐的领域或自行输入。展开问题试搜后再加入正文。支持替换检索词和复制目录，移除手动搜书入口。
- 侧栏可同步近 3 天或全部划线。素材库支持分批同步、搜索、勾选和补回原文。历史个人理解改为只读。
- 调整收藏筛选、窄屏布局与空库提示，精简列表标题和页签。

## [0.1.0] - 2026-12-22

First local-first MVP for researching and writing Chinese articles on macOS.

### Added

- Browse Weibo, Bilibili and Douban trends, save favorites or start a custom topic.
- Generate research questions and keywords with optional local Ollama. Check chapter recommendations against WeRead catalogs.
- Sync three or seven days of WeRead highlights, keep source information and reuse citations.
- Autosave drafts locally, detect conflicting edits and archive articles. Publication status is a local record only.

### Known limitations

- External feeds may be unavailable. Time filters use local observations.
- Local recommendations can take over a minute or return an empty batch. Manual search remains available.
- No hosted deployment. Keep local databases and credentials private.

[0.1.0]: https://github.com/Glowworie-afk/UnderText/releases/tag/v0.1.0
