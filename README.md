# UnderText

A local-first Chinese writing workspace for researching a topic, collecting reading highlights, and drafting articles.

**M1 · Local drafts.** Choose 自定义选题 to create a topic or resume a matching draft. Open 写作工作区 to switch drafts. Add research questions, directions, and keywords above the shared rich-text editor. Edits save locally after two seconds of inactivity. If a conflict occurs, copy the current text before refreshing. Article conversion, live sources, and AI recommendations are planned. The [UI prototypes](docs/UI_DESIGN.md) illustrate the intended workflow with synthetic data.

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
- `npm test` uses disposable SQLite files in the system temporary directory.
- `npm run build` followed by `npm start` serves the production build on loopback.
- After changing [the schema](lib/db/schema.ts), run `npm run db:generate -- --name=describe_change`. Review and version the generated SQL and metadata together. Back up personal data before applying changes.

## Design

[Requirements](docs/PRD.md) · [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA_MODEL.md) · [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
