# Detail Design

Internal app for managing projects, user stories, project documents, and versioned detailed designs with comments, review workflow, and Markdown export. Production runs on Cloudflare Workers with Cloudflare Access. The UI is mainly in Vietnamese. This is an internal project; keep the repository private.

## Structure

- `src/worker.js`: Cloudflare Worker. Handles authentication and permissions, renders pages, implements the JSON API, and integrates with Jira, Lark, and the review webhook. The router is at the end of the file.
- `public/static/`: frontend in plain JavaScript and CSS, with no frontend framework or build step.
  - `app.js`, `app.css`, `template.css`: designs and design reviews.
  - `projects.js`, `projects.css`: projects, user stories, and project documents.
  - `story-import.js`: importing user stories from CSV/XLSX files.
- `migrations/`: numbered Cloudflare D1 migrations.
- `tools/bundle.mjs`: builds `bundle/worker.js` by embedding static assets into the Worker for deployment through the Cloudflare API.
- `tools/restore-deleted-project.py`: generates SQL to restore a deleted project; does not write to D1. See `docs/restore-deleted-project.md`.
- `tools/package.json`: browser testing dependency (`puppeteer-core`).
- `tests/`: local integration tests. `tests/projects-local.mjs` is the entry point.
- `wrangler.toml`: Worker, assets, and D1 configuration.

## Setup and local development

Use Node.js 24 or newer and Python 3. Browser tests also need Chrome or Chromium.

```sh
npm ci --prefix tools
npm install --prefix tools --no-save wrangler@4.176.0
cp .dev.vars.example .dev.vars
tools/node_modules/.bin/wrangler d1 migrations apply DB --local
tools/node_modules/.bin/wrangler dev --local --ip 127.0.0.1 --port 8787 --var LOCAL_DEV_EMAIL:khanhpv@holatech.tech
```

Open http://127.0.0.1:8787. `LOCAL_DEV_EMAIL` bypasses Cloudflare Access **only** when the request host is `localhost` or `127.0.0.1`. Never set it in production. The email above gives admin permissions; use `member@holatech.tech` to test a regular member. You can also set `LOCAL_DEV_EMAIL` in `.dev.vars`.

Local D1 data is stored in `.wrangler/`. Migrations create the schema and some initial project records. Use synthetic data only.

Leave integration settings empty in `.dev.vars`, or point them at local mocks. Real credentials configure outbound requests, so submitting a design or changing a comment locally could send real notifications or modify Jira. To disable Jira comments, add `JIRA_COMMENTS_ENABLED=false`. Do not enable real integrations on a dev machine.

## Build

```sh
node tools/bundle.mjs
```

The output is `bundle/worker.js`, which is gitignored. Edit `src/` and `public/`, never the generated bundle. `wrangler dev` runs `src/worker.js` directly and serves `public/`, so bundling is only needed to verify the deployment artifact. Bundling supports the JavaScript and CSS files currently in `public/static/` and replaces the `env.ASSETS.fetch(req)` expression; keep that expression or update `tools/bundle.mjs` accordingly.

## Tests

```sh
node tests/projects-local.mjs
```

This creates an isolated temporary directory, applies local migrations, starts several local Workers on ports 19121–19126, and runs API, browser, document, and deletion tests. It uses a local mock for notifications. Run it on Linux/macOS because it starts separate process groups.

- Chrome defaults to `/usr/bin/google-chrome`; set `CHROME` to another executable path (for example on macOS).
- `WRANGLER` can point to a `wrangler/bin/wrangler.js` file. By default the runner looks in the root and `tools/` `node_modules`, then on `PATH`.
- `PUPPETEER_PATH` overrides the default `tools/node_modules/puppeteer-core`.
- `--keep` keeps the temporary test directory.
- Browser tests write screenshots to the gitignored `screens/` directory.
- Run the individual test files through this entry point, because they expect its servers.

## Conventions

- Keep the existing plain JavaScript style: ES modules in the Worker, classic scripts in the browser. No build step is needed for local frontend changes.
- Enforce authentication and permissions in the Worker on the server; UI checks only reflect them. Use bound D1 parameters for SQL and escape user content rendered as HTML.
- Logged-in users can create, edit, and archive projects. The maintainer account has approval and deletion permissions. The restricted Singular reviewer can view, comment on, and approve only within the Singular project.
- For database changes, add a new numbered migration in `migrations/` (next is `0008_...`) and apply it locally. Do not edit existing migrations; they have already been applied in production.
- Store configuration secrets in Worker environment bindings. Add new variable names, with empty values, to `.dev.vars.example`. Never commit secrets, webhooks, database exports, or confidential client data.
- Add or update tests for behavior changes. Before opening a PR, run `node tools/bundle.mjs` and `node tests/projects-local.mjs`.

## Rules

- **Never deploy to production or touch remote D1 from a dev machine.** Do not run `wrangler deploy`, `wrangler d1 ... --remote`, `wrangler secret`, or equivalent Cloudflare API calls.
- Work on a branch and open a pull request to `main`. Do not push directly to `main`.
- Deployments and production migrations are done only by the maintainer.
