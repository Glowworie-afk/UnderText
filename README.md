# UnderText

A local-first Chinese writing workspace for researching a topic, collecting reading highlights, and drafting articles.

**M5 · WeRead.** Set `WEREAD_API_KEY` in the ignored local file `.env.local` and restart the server. Only the server uses the key. In a draft, open 推荐章节 to search by a confirmed keyword, load more results, filter chapter titles and open the supplied book link. AI ranking is planned for M6. No manuscript text is sent.

Under 同步划线, choose 微信读书 and sync today or the last seven local calendar days. Highlights are transient. Confirm the source and write a personal interpretation to bookmark or insert it. SQLite stores the confirmed book title, chapter and interpretation without WeRead excerpts or external IDs. Use 手动登记 offline. Repeating an identical manual record reuses it. Changes to any of these fields create a separate record.

**M4 · Highlights and citations.** Open a draft in 写作工作区, choose 同步划线 → 模拟数据 and click 同步模拟划线. Select 今天 or 近 7 天. The sample books and excerpts are fictional. Only collecting or inserting a selection saves it to local SQLite. In 素材库, select an unarchived article from 最近编辑 before inserting. Removing a bookmark leaves citations intact.

**M3 · Topic discovery.** 热点发现 groups observed Bilibili searches and recent Douban films. Search titles, switch between 24, 48 and 72 hours, or add a Xiaohongshu note manually. 选题收藏 saves a topic without creating a draft. 选题并找书 opens the associated manuscript. Book recommendations are planned for a later milestone.

While discovery is open, the browser checks on entry and hourly. The server limits manual requests to once per source every two minutes per process. Time labels reflect collection, not publication. Missing intervals cannot be backfilled. Automatic cleanup excludes bookmarks, linked topics and manual notes. The adapters use the [NewsNow](https://github.com/ourongxing/newsnow/tree/a9e1fc0/server/sources) source mappings under its [MIT license](docs/NEWSNOW-LICENSE.txt). Third-party services may be unavailable or change independently.

Set `UNDERTEXT_OFFLINE=1` in .env.local and restart to disable all feed requests. Zhihu is disabled by default. Only set `UNDERTEXT_ZHIHU=1` after verifying permitted, no-cost access. No account credentials are required by the adapters.

**Local writing and archives.** Choose 自定义选题 to create a topic or resume a matching draft. Open 写作工作区 to switch drafts. Add research questions, directions, and keywords above the shared rich-text editor. Edits save locally after two seconds of inactivity. If a conflict occurs, copy the current text before refreshing. Choose 保存为文章 to continue the same manuscript in 最近编辑. Edit the title and body, then choose 保存并归档 to move it to 归档 → 未发布. Archived articles remain editable. Marking an article 已发布 only updates the local record. The [UI prototypes](docs/UI_DESIGN.md) illustrate the intended workflow with synthetic data.

## Local development

Use Node.js 24 and npm 11. Tested on macOS with Node.js 24.3.0 and npm 11.4.2.
From the repository root, run:

```sh
npm ci
npm run dev
```

Open [127.0.0.1:3000](http://127.0.0.1:3000). No credentials, external accounts, or running model are required. Press Ctrl+C to stop the server. Development and production builds use Turbopack. Development checks for file changes every 1.5 seconds because native filesystem events were unavailable in the development sandbox.

The first page request creates `data/undertext.sqlite` and applies pending migrations. The database stays on this computer. Keep the data directory private. If initialization fails, check directory permissions and the migration files. Never delete a personal database to fix a migration issue.

## Verification

- `npm run check` runs TypeScript, ESLint, Vitest, and a production build. CI runs the same command after a clean install.
- After a production build, run `npx playwright install chromium` once and `npm run test:e2e` to test the writing workflow on port 3187 with a separate database.
- `npm test` uses disposable SQLite files in the system temporary directory.
- `npm run build` followed by `npm start` serves the production build on loopback.
- After changing [the schema](lib/db/schema.ts), run `npm run db:generate -- --name=describe_change`. Review and version the generated SQL and metadata together. Back up personal data before applying changes.

## Design

[Requirements](docs/PRD.md) · [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA_MODEL.md) · [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
