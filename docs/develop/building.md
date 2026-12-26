# Build from source

[ColTex](../../README.md) · [All docs](../README.md) · [Run and maintain](../guides/maintenance.md) · [Architecture](./architecture.md)

## Start a development checkout

Use Node.js 26 or newer, pnpm 12 and Docker with Compose. Run these commands from the repository root. The environment file is for a fresh checkout. Keep an existing `.env` if you have one.

```sh
pnpm install --frozen-lockfile
test -f .env || cp .env.example .env
pnpm infra:up
pnpm dev
```

Open [localhost:5173](http://localhost:5173). Vite serves the web app and the API listens on port 3000. Create the first account to administer this development instance.

`pnpm infra:up` starts PostgreSQL, Valkey and the TeX Live compiler in Docker. The first build can take time. The development Compose file exposes PostgreSQL and Valkey on the loopback interface. Use a separate checkout and database from your live instance.

Compose checks the production file's required passwords before merging the
development overrides. For older development checkouts without these variables,
use `pnpm infra:up` and `pnpm infra:down`. These commands supply local defaults
and preserve the host app's existing Valkey authentication. For direct Compose
commands, set both variables in the development `.env` and keep the host app's
connection settings in sync. Do not use the development example in production.

## Find the code

| Directory | Responsibility |
| --- | --- |
| [apps/web](../../apps/web) | React, CodeMirror, PDF.js and the in-app help pages |
| [apps/server](../../apps/server) | Fastify, accounts, projects, real-time collaboration and the AI agent |
| [services/compiler](../../services/compiler) | TeX Live worker and build isolation |
| [packages](../../packages) | Shared schemas, LaTeX support, log parsing, review data and template conversion |
| [e2e](../../e2e) | Browser tests for the editor |

## Verify changes

The server tests recreate a database named `coltex_test` by default on the PostgreSQL server in `DATABASE_URL`. Use a disposable development server. If you override `TEST_DB`, use a dedicated test database name.

```sh
pnpm -r typecheck
pnpm -r test
```

The editor suite uses its own disposable database (`coltex_browser_test` by default). Install Chromium and run the suite from the root.

```sh
pnpm exec playwright install chromium
pnpm test:editor
```

Stop the development processes with Ctrl+C. Run `pnpm infra:down` when you are finished with the development containers.

## Updating translated documentation

Maintain the English originals in `docs/guides` and `docs/operations` and their translations under `docs/i18n/<locale>`. The website groups Git with the writing guides and installation with operations. Keep the existing filenames so published links keep working. Developer documentation stays in English.

Run `node docs/check-translations.mjs` from the repository root. No database or containers are required. The check uses the same languages as in-app Help. Keep headings, paragraphs, list steps and table cells in the original order. Preserve code, command arguments and numeric limits, use the translated product labels and link to the matching localized sections. The website uses the English section IDs for deep links.

After reviewing the changes against the English original, update the trailing `source-sha256` comment in each reviewed translation with the digest reported by the check. Run it again before committing. CI runs the same check. A matching digest records which revision was reviewed. Check the meaning of warnings, prerequisites and recovery steps separately.

## Project resources

- [Release notes](../../CHANGELOG.md) and [issue tracker](https://github.com/coltexeditor/coltex/issues). Remove private project content, tokens and credentials from reports.
