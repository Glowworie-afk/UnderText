# UnderText

*从热点标题出发，发现值得深究的问题。*

UnderText 是一款面向中文创作者、本地优先的研究与写作工作台。你可以从一条热点或自己的问题出发，找到值得阅读的书籍章节，再把选中的段落连同出处一起插入稿件。

[快速开始](#快速开始) · [研究与写作流程](#研究与写作流程) · [工程决策](#工程决策) · [项目文档](#项目文档) · [English](README.md)

![UnderText 编辑器左侧是关于图书馆与注意力的中文草稿，右侧展示研究问题、检索词和推荐章节](docs/screenshots/writing-workspace.png)

*截图来自实际运行的编辑器，使用虚构稿件和模拟研究结果。界面语言为简体中文。*

## 快速开始

使用 Node.js 24 和 npm 11。在 macOS 或 Linux 终端中进入项目根目录，运行以下命令。

```sh
npm ci
UNDERTEXT_OFFLINE=1 npm run dev
```

Open [127.0.0.1:3000](http://127.0.0.1:3000). Offline mode skips trend feeds, news searches and WeRead.

Without an API key or model, you can write, autosave and archive articles locally. Archived articles remain editable.

按 Ctrl+C 停止服务。如需体验联网功能，请先配置[可选服务](#可选服务)，再运行 `npm run dev` 重新启动。

## 研究与写作流程

从「陌生人在场如何影响注意力？」这样的问题出发，选定检索词，查看推荐章节。读完原文后，选择微信读书划线，连同书名和章节插入文章。

目录匹配只能确认章节存在。观点是否有依据，仍需阅读原文。推荐可能耗时超过一分钟或返回空结果，等待时可取消并继续写作。

预览划线不会保存。仅主动添加或插入的条目会存入本地。

## 工程决策

| 问题 | 实现方式 |
| --- | --- |
| 两个浏览器标签页可能同时编辑一篇文章。 | 通过[版本号检查](features/drafts/store.ts)拒绝过期写入。编辑器保留未保存的文字，方便恢复。 |
| 同一篇稿件可能多次引用同一条素材。 | [Tiptap 文档节点](features/drafts/document.ts)将问题和引用保存在同一份稿件中。Drizzle 在同一个 SQLite 事务中更新文档及其引用关系。 |
| 模型可能返回看似合理但实际不存在的章节。 | [Zod 校验规则](features/research/model.ts)检查响应结构，[推荐流程](features/research/recommend.ts)再根据候选书籍和章节核对标识。 |
| 用户切换问题后，上一次搜索才返回结果。 | [研究面板](app/research/panel.tsx)取消过时请求，并按问题和检索词在内存中分别保存推荐批次。 |

Next.js 在本机运行。[架构说明](docs/ARCHITECTURE.md)介绍编辑器如何与 SQLite、微信读书及 Ollama 交互。

## 可选服务

按需将以下环境变量写入 Git 已忽略的 `.env.local` 文件，然后重启服务。

| 环境变量 | 作用 |
| --- | --- |
| `WEREAD_API_KEY` | 启用微信读书搜书、目录查询和划线同步。同步划线无需 Ollama。 |
| `OLLAMA_MODEL` | 指定在本机 `127.0.0.1:11434` 上已安装的模型。系统不会自动切换到付费服务。章节推荐还需要接入微信读书。 |
| `UNDERTEXT_NEWS_DISABLED=1` | 跳过背景新闻检索，热点榜单和微信读书仍可使用。 |
| `UNDERTEXT_OFFLINE=1` | 跳过外部榜单、新闻和微信读书请求，仍可在本地编辑。 |
| `UNDERTEXT_DB_PATH` | 覆盖默认数据库路径，适合创建独立的演示工作区。 |

**哪些信息会发送到外部？** 查询公开热点的背景时，系统会把榜单上的原标题发送给 Google 新闻和必应。自拟选题会跳过这一步。搜索摘要仅供参考，内容未经核实。搜书时，系统会把选中的检索词发送给微信读书。请勿将凭据、私人笔记或数据库文件提交到 Git。

**热点数据从哪里来？** 微博、B 站和豆瓣榜单采用 [NewsNow 的数据源映射](https://github.com/ourongxing/newsnow/tree/a9e1fc0/server/sources)（[MIT 许可证](docs/NEWSNOW-LICENSE.txt)）。近 24、48 和 72 小时的筛选依据是系统最后一次采集到该条目的时间。刷新无法补采错过的历史榜单。

## 数据存储与恢复

首次访问页面时，应用会创建 `data/undertext.sqlite` 并执行待应用的数据库迁移。修改表结构前请备份个人数据。初始化失败时，请检查目录权限和迁移文件，切勿为排查启动问题而删除个人数据库。

- 保存失败时，保持当前标签页打开，点击**重试保存**。
- 发生版本冲突时，先复制尚未保存的正文和修改过的标题，再刷新页面载入最新版本。
- 请另行备份重要的背景笔记。点击「加入正文」保留问题。刷新页面会清除未加入的问题、临时背景和推荐结果。
- 稿件中的引用仍会读取素材库。补回缺失的原文后，归档文章中显示的引用也可能随之变化。

## 测试与验证

```sh
npm run check
npx playwright install chromium
npm run test:e2e
```

[持续集成](.github/workflows/ci.yml)在端口 3187 上运行浏览器测试并使用独立数据库。详见[验证结果及范围](docs/UAT.md)。

## 项目文档

以下详细文档均为中文。

| 主题 | 文档 |
| --- | --- |
| 产品与交互设计 | [产品需求](docs/PRD.md) · [界面设计与原型](docs/UI_DESIGN.md) |
| AI 辅助研究 | [提示词设计与校验](docs/PROMPT_DESIGN.md) |
| 技术实现 | [技术架构与目录导览](docs/ARCHITECTURE.md) · [数据模型](docs/DATA_MODEL.md) |
| 开发与交付 | [路线图](docs/ROADMAP.md) · [验收记录](docs/UAT.md) · [更新日志](CHANGELOG.md) |

<details>
<summary>开发与发布</summary>

- 先运行 `npm run build`，再运行 `npm start`，即可通过本机回环地址访问生产构建。
- 修改[数据库结构定义](lib/db/schema.ts)后，运行 `npm run db:generate -- --name=describe_change`。生成的 SQL 和元数据应一并审查并纳入版本管理。
- 评审和提交要求见[开发指南](AGENTS.md)。发布时更新版本和日志，为通过测试的 main 提交打标签并撰写发布说明。

</details>
