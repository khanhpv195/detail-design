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


## MCP server and REST API for agents

Claude Code and other agents can connect directly to read projects, designs, stories, documents and comments, add comments, and submit designs, instead of downloading Markdown files.

### Create a personal token

1. Sign in to the web app as the admin account (the only account that can see or manage tokens) and open **Token API** in the top bar (https://detail-design.khanhpoly.workers.dev/tokens).
2. Enter a name and click **+ Tạo token**. The token (`dd_...`) is shown **once**; copy it and store it somewhere safe.
3. The same page lists your tokens (prefix, created, last used) and lets you revoke them. A revoked token is rejected immediately.

A token acts as its owner with exactly that user's web permissions (for example the Singular-only reviewer only sees Singular). Only a SHA-256 hash of the token is stored. Each user can have up to 20 active tokens.

### Add it to Claude Code

```sh
claude mcp add --transport http detail-design https://detail-design.khanhpoly.workers.dev/mcp --header "Authorization: Bearer dd_xxx"
```

Replace `dd_xxx` with your token. Then ask Claude to list designs, read a design, or comment. Other MCP clients that support Streamable HTTP work the same way: URL `https://detail-design.khanhpoly.workers.dev/mcp`, header `Authorization: Bearer dd_xxx`.

### MCP tools

| Tool | Purpose |
|---|---|
| `list_projects` | Projects you can see, with ids and counts |
| `list_designs` | Designs, filtered by `project`, `status`, `query`, paged |
| `get_design` | Metadata, versions, Markdown, structured content, linked stories, all comments |
| `list_comments` | Comments of a design with ids, authors, sections |
| `add_comment` | Add a comment as the token owner; optional `section` anchor (`general`, `meta`, `s1`..`s6`) |
| `list_stories` / `get_story` | User stories of a project / one story with comments |
| `list_documents` / `get_document` | Project documents / one document as Markdown |
| `submit_design` | Submit a new design, or a new version of an existing one, for review |

The original tools above cover reading, commenting and submitting. The tools below add the remaining web actions.

### Full parity with the web app

Every action a signed-in user can perform on the web is available as a tool. Each call runs the same server handler as the web with the token owner's identity, so the same per-user permissions apply (for example only the admin approves or deletes, and the Singular reviewer is limited to Singular). Token management stays web-only and admin-only.

| Tool | Purpose |
|---|---|
| `get_project` | One project with its stories, designs and documents |
| `list_users` | Users selectable as author or reviewer |
| `lookup_jira` | Jira issue summary, status and assignee |
| `get_design_version` | One saved version of a design |
| `list_design_events` | Event log of a design |
| `get_design_stories` | Stories linked to a design, plus the project's stories |
| `create_project` | Create a project, optionally with initial stories |
| `update_project` | Edit project settings, including the Lark webhook (write-only) |
| `archive_project` | Archive a project (requires `confirm: true`) |
| `restore_project` | Restore an archived project |
| `get_project_deletion` | Preview a project deletion (admin only) |
| `delete_project` | Delete a project (admin only; `confirm: true` and `confirm_name`) |
| `create_design` | Create a design draft |
| `save_design_draft` | Save a design's server-side draft |
| `save_design_version` | Save a new design version without submitting |
| `review_design` | Approve or request changes (same permissions as the web) |
| `set_design_reviewer` | Change a design's reviewer |
| `delete_design` | Delete a design (admin only; requires `confirm: true`) |
| `delete_comment` | Delete a design comment (own comments, or any for the admin; requires `confirm: true`) |
| `link_design_stories` | Replace the user stories linked to a design |
| `create_story` | Create a user story |
| `import_stories` | Import several user stories at once |
| `update_story` | Edit a user story |
| `transition_story` | Change a story's status (approve: admin, or Singular reviewer on Singular) |
| `delete_story` | Delete a user story (admin only; requires `confirm: true`) |
| `add_story_comment` | Comment on a user story |
| `link_story_designs` | Replace the designs linked to a story |
| `bulk_update_stories` | Bulk delete, priority, status or link for stories (delete requires `confirm: true`) |
| `create_document` | Create a project document |
| `update_document` | Edit a document's title, kind or order |
| `add_document_version` | Add a document version |
| `delete_document` | Delete a document (admin only; requires `confirm: true`) |

Destructive tools (delete, archive) fail unless `confirm: true` is passed. Lark webhook URLs can be set but are never returned; responses only show the masked status.

REST: every tool can be called with `POST /api/v1/tools/{tool}` and the tool arguments as the JSON body. `GET /api/v1/tools` lists all tools with their schemas.

```sh
curl -s -X POST -H "Authorization: Bearer dd_xxx" -H "content-type: application/json" \
  -d '{"design_id":"<design_id>","story_ids":["<story_id>"]}' \
  "https://detail-design.khanhpoly.workers.dev/api/v1/tools/link_design_stories"
```
### REST API

The same operations are available under `/api/v1` with the same bearer token:

```sh
curl -s -H "Authorization: Bearer dd_xxx" "https://detail-design.khanhpoly.workers.dev/api/v1/designs?project=juuse&status=review"
curl -s -H "Authorization: Bearer dd_xxx" "https://detail-design.khanhpoly.workers.dev/api/v1/designs/<design_id>"
curl -s -X POST -H "Authorization: Bearer dd_xxx" -H "content-type: application/json" \
  -d '{"body":"Looks good, one question about s4","section":"s4"}' \
  "https://detail-design.khanhpoly.workers.dev/api/v1/designs/<design_id>/comments"
```

| Method and path | Tool |
|---|---|
| `GET /api/v1` | Endpoint index |
| `GET /api/v1/me` | Token owner |
| `GET /api/v1/projects` | `list_projects` |
| `GET /api/v1/designs?project=&status=&query=&page=&page_size=` | `list_designs` |
| `GET /api/v1/designs/{id}?version=` | `get_design` |
| `GET /api/v1/designs/{id}/comments` | `list_comments` |
| `POST /api/v1/designs/{id}/comments` | `add_comment` |
| `POST /api/v1/designs` | `submit_design` (new design) |
| `POST /api/v1/designs/{id}/submit` | `submit_design` (new version) |
| `GET /api/v1/projects/{project}/stories?status=` | `list_stories` |
| `GET /api/v1/stories/{id}` | `get_story` |
| `GET /api/v1/projects/{project}/documents` | `list_documents` |
| `GET /api/v1/projects/{project}/documents/{document}?version=` | `get_document` |

Requests without a valid, non-revoked token get HTTP 401. Errors return `{"error": "...", ...}` with the same status codes as the web API.

### Implementation notes

- `/mcp` and `/api/v1/*` are handled before the Cloudflare Access check and accept only `Authorization: Bearer dd_...`. A separate Cloudflare Access application bypasses Access for those paths so clients without an Access session can reach the Worker. All other paths still require Access.
- Tool calls re-run the existing web handlers in-process with the token owner's identity, so validation, permissions and submit notifications (Lark, review webhook, Jira) are the same as on the web.
- The **Token API** link, the `/tokens` page, and all `/api/tokens` endpoints (create, list, revoke) are restricted to the admin account. Other signed-in users get HTTP 403 from the page and the endpoints.
- Tokens live in the `api_tokens` table (migration `0008_api_tokens.sql`).
