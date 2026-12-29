# Detail Design

An internal app for managing projects, user stories, project documents, and versioned software designs, including comments and reviews. It runs as a Cloudflare Worker with a D1 database. The UI is mainly in Vietnamese.

Keep this repository **private**. It contains internal configuration, but no production data or credentials.

## Getting started

Requires Node.js 24+, Python 3, and Chrome or Chromium for browser tests.

```sh
npm ci --prefix tools
npm install --prefix tools --no-save wrangler@4.176.0
cp .dev.vars.example .dev.vars
tools/node_modules/.bin/wrangler d1 migrations apply DB --local
tools/node_modules/.bin/wrangler dev --local --ip 127.0.0.1 --port 8787 --var LOCAL_DEV_EMAIL:khanhpv@holatech.tech
```

Open http://127.0.0.1:8787.

## Build and test

```sh
node tools/bundle.mjs
node tests/projects-local.mjs
```

See [CLAUDE.md](CLAUDE.md) for the project structure, configuration, and development conventions.

## Contributing

Work on a branch and open a pull request to `main`. Never deploy to production or access remote D1 from a development machine. Only the maintainer deploys.

## MCP and REST API for agents

As the admin (the only account that can manage tokens), create a personal token on the **Token API** page (`/tokens`), then connect Claude Code:

```sh
claude mcp add --transport http detail-design https://detail-design.khanhpoly.workers.dev/mcp --header "Authorization: Bearer dd_xxx"
```

REST example:

```sh
curl -s -H "Authorization: Bearer dd_xxx" "https://detail-design.khanhpoly.workers.dev/api/v1/designs?status=review"
```

See [CLAUDE.md](CLAUDE.md#mcp-server-and-rest-api-for-agents) for the tool list and endpoints.

The MCP server and REST API cover every web action under the token owner's permissions, including linking user stories, reviews, projects, stories and documents. Every tool is also callable with `POST /api/v1/tools/{tool}`. See the full tool list in CLAUDE.md.
