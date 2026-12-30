# UnderText

*Discover the ideas beneath the headlines.*

UnderText is a local-first research and writing workspace for people who write in Chinese. Start with a headline or your own question, find book chapters worth reading, and bring selected passages into the draft with their sources attached.

[Quick start](#quick-start) · [Research workflow](#research-workflow) · [Engineering decisions](#engineering-decisions) · [Documentation](#documentation) · [Chinese README](README.zh-CN.md)

![UnderText showing a Chinese draft about concentration in libraries alongside a research question, search terms and recommended chapters](docs/screenshots/writing-workspace.png)

*The working editor with a fictional draft and simulated research results. The interface is in Simplified Chinese.*

## Quick start

Use Node.js 24 and npm 11. From the repository root, run the following in a macOS or Linux shell.

```sh
npm ci
UNDERTEXT_OFFLINE=1 npm run dev
```

Open [127.0.0.1:3000](http://127.0.0.1:3000). Offline mode skips trend feeds, news searches and WeRead.

Without an API key or model, you can write, autosave and archive articles locally. Archived articles remain editable.

Press Ctrl+C to stop the server. To try online features, configure the [optional integrations](#optional-integrations) and restart with `npm run dev`.

## Research workflow

*How does the presence of strangers affect attention?* Start with a question like this, choose search terms and review suggested chapters. Read the sources, then insert selected WeRead highlights with the book and chapter attached.

A catalog match confirms that a chapter exists. Read it to check whether it supports your claim. Recommendations can take over a minute or return no matches. You can cancel and keep writing.

Previewing highlights does not save them. Only selections you add or insert are stored locally.

## Engineering decisions

| Problem | Implementation |
| --- | --- |
| Concurrent edits | [Revision checks](features/drafts/store.ts) reject stale writes while preserving unsaved text in the editor. |
| Repeated citations | Drizzle saves the [Tiptap document](features/drafts/document.ts) and its reference links in one SQLite transaction. |
| Invalid chapter IDs | [Zod](features/research/model.ts) checks structure. The [recommendation pipeline](features/research/recommend.ts) checks IDs against the catalog. |
| Late responses | The [research panel](app/research/panel.tsx) cancels stale requests and caches batches per question and search. |

[Architecture](docs/ARCHITECTURE.md) traces requests from Next.js to SQLite, WeRead and Ollama.

## Optional integrations

Set the variables you need in an ignored `.env.local` file and restart the server.

| Variable | Behavior |
| --- | --- |
| `WEREAD_API_KEY` | Enables WeRead book search, chapter lookup and highlight sync. Highlight sync works without Ollama. |
| `OLLAMA_MODEL` | Selects an installed local model at `127.0.0.1:11434`. There is no paid fallback. Chapter recommendations also require WeRead. |
| `UNDERTEXT_NEWS_DISABLED=1` | Skips background news searches while keeping feeds and WeRead available. |
| `UNDERTEXT_OFFLINE=1` | Skips external feeds, news and WeRead. Local editing remains available. |
| `UNDERTEXT_DB_PATH` | Overrides the default database path, useful for a separate demo workspace. |

**Network boundaries.** For public trends, background lookup sends the original chart title to Google News and Bing. Custom topics skip that lookup. Treat returned snippets as unverified. Book searches send the selected terms to WeRead. Keep credentials, personal notes and database files out of Git.

**Discovery.** Weibo, Bilibili and Douban feeds use [NewsNow source mappings](https://github.com/ourongxing/newsnow/tree/a9e1fc0/server/sources) ([MIT license](docs/NEWSNOW-LICENSE.txt)). The 24-hour, 48-hour and 72-hour filters use the last observation time. Refreshing cannot reconstruct earlier charts.

## Storage and recovery

On first use, UnderText creates `data/undertext.sqlite` and applies migrations. Back up before upgrades. For startup errors, check permissions and migration files. Never delete your database to fix startup.

- Retry failed saves in the open tab. On conflict, copy unsaved text and title changes before reloading.
- Use **Add to manuscript** to keep a question. Reloading clears previews, temporary background notes and recommendations.
- Restored excerpts also appear in archived articles that cite them.

## Verification

```sh
npm run check
npx playwright install chromium
npm run test:e2e
```

[CI](.github/workflows/ci.yml) uses a separate browser test database on port 3187. See [verification results and limits](docs/UAT.md).

## Documentation

The detailed project documents are in Chinese.

| Read about | Documents |
| --- | --- |
| Product and interaction design | [Requirements](docs/PRD.md) · [UI and prototypes](docs/UI_DESIGN.md) |
| AI research | [Prompt design and validation](docs/PROMPT_DESIGN.md) |
| Implementation | [Architecture and directory guide](docs/ARCHITECTURE.md) · [Data model](docs/DATA_MODEL.md) |
| Delivery | [Roadmap](docs/ROADMAP.md) · [Acceptance records](docs/UAT.md) · [Changelog](CHANGELOG.md) |

<details>
<summary>Development and releases</summary>

- Use `npm run build` followed by `npm start` to serve a production build on loopback.
- After changing [the schema](lib/db/schema.ts), run `npm run db:generate -- --name=describe_change`. Review and version the generated SQL and metadata together.
- Follow the [development guide](AGENTS.md) for reviews and commits. For releases, update the version and changelog, tag the tested main commit and publish release notes.

</details>
