# UnderText

A local-first Chinese writing workspace for researching a topic, collecting reading highlights, and drafting articles.

A writer can start with a public trend or a question, find relevant chapters, attach citations and turn one draft into an archived article. The interface is in Simplified Chinese.

## Architecture

Next.js App Router serves the UI and local API on loopback. Tiptap edits a single document. Server Actions save revisions through Drizzle and SQLite. The same manuscript ID follows the article from draft to archive. Route Handlers run cancellable research tasks. The Vercel AI SDK calls local Ollama, and Zod validates the results against actual catalog IDs.

## Local development

Use Node.js 24 and npm 11. Tested on macOS with Node.js 24.3.0 and npm 11.4.2.
From the repository root, run:

```sh
npm ci
npm run dev
```

Open [127.0.0.1:3000](http://127.0.0.1:3000). No credentials, external accounts, or running model are required. Press Ctrl+C to stop the server. Development and production builds use Turbopack. Development checks for file changes every 1.5 seconds because native filesystem events were unavailable in the development sandbox.

The first page request creates `data/undertext.sqlite` and applies pending migrations. The database stays on this computer. Keep the data directory private. If initialization fails, check directory permissions and the migration files. Never delete a personal database to fix a migration issue.

## Try it without credentials

After installing dependencies, run `UNDERTEXT_OFFLINE=1 npm run dev` in a terminal and keep it open. The following example is fictional.

1. Click **自定义选题** (New topic), enter **雨天的图书馆** (The library on a rainy day) and choose **进入工作区**.
2. In **编辑板** (Draft), type *窗外的雨声盖过了翻书声。* Wait for **已保存** (Saved) and refresh to check that the sentence remains.
3. Choose **保存为文章** (Save as article). Edit the same document under **最近编辑** (Recent), then choose **保存并归档** (Archive).
4. Find it in **归档 → 未发布** (Archive → Unpublished). **标记已发布** only updates the local record.

## Optional integrations

Set these variables in an ignored `.env.local` and restart the server. Keep keys, private notes and SQLite files out of Git.

| Setting | Effect |
| --- | --- |
| `UNDERTEXT_OFFLINE=1` | Skip news, chart refreshes and WeRead. Local editing remains available. |
| `UNDERTEXT_NEWS_DISABLED=1` | Skip background searches while keeping charts and WeRead available. |
| `WEREAD_API_KEY` | Enable book search, chapter lists and highlight sync. |
| `OLLAMA_MODEL` | Use an installed local model such as `qwen3.5:4b` at `127.0.0.1:11434`. No paid fallback. |

**Discovery.** 热点发现 shows Weibo trending searches alongside Bilibili and Douban observations using [NewsNow source mappings](https://github.com/ourongxing/newsnow/tree/a9e1fc0/server/sources) ([MIT license](docs/NEWSNOW-LICENSE.txt)). The 24/48/72-hour filters use the last observed time. Missing periods cannot be backfilled. Zhihu and Xiaohongshu tabs are hidden. Existing favorites remain accessible.

**Research.** 研究取材 searches Google News and Bing with the public chart title only. Manual topics skip this step. Treat snippets as unverified. Add your own question or accept a suggestion. Confirm up to five terms before sending them to WeRead. Recommendations use catalog entries only. A batch can take over a minute, time out or contain no matches. Use manual book search without Ollama. Refreshing clears temporary recommendations.

**Reading.** 同步划线 shows the last three or seven local calendar days. Selected references store the book, chapter, time and a deduplication digest. The excerpt is temporary. Add a shared note in the editor or 素材库 (Library). Removing a bookmark preserves existing citations.

**Recovery.** On save failure, keep the tab open and choose 重试保存. On a revision conflict, copy the unsaved text before refreshing.

## Verification

- `npm run check` runs TypeScript, ESLint, Vitest, and a production build. CI runs the same command after a clean install.
- After a production build, run `npx playwright install chromium` once and `npm run test:e2e` to test the writing workflow on port 3187 with a separate database.
- `npm test` uses disposable SQLite files in the system temporary directory.
- `npm run build` followed by `npm start` serves the production build on loopback.
- After changing [the schema](lib/db/schema.ts), run `npm run db:generate -- --name=describe_change`. Review and version the generated SQL and metadata together. Back up personal data before applying changes.

## Design

[Requirements](docs/PRD.md) · [Architecture](docs/ARCHITECTURE.md) · [Directory guide](docs/ARCHITECTURE.md#项目目录结构) · [Data model](docs/DATA_MODEL.md) · [Implementation plan](docs/IMPLEMENTATION_PLAN.md)

## Development and releases

Open an issue with acceptance criteria, then branch from main using a feature/ or fix/ prefix.
Link the issue in a pull request, review the diff and wait for the check job before merging.
Use English Conventional Commits. Verify affected workflows with synthetic data.
For releases, update the package version and [changelog](CHANGELOG.md), then tag the tested main commit and publish GitHub release notes.
