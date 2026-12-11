# Development

```bash
php engines/php/bin/penrook serve                 # http://127.0.0.1:8000
npm install && npm run build:ts                    # compile the TypeScript (or: npm run watch:ts)
docker compose -f docker/compose.test.yml up -d    # test services (below)
```

## TypeScript

The dashboard (`shared/dashboard/src`), theme runtime (`shared/theme-runtime/src`) and client renderer
(`shared/client/src`) are written in strict TypeScript and compiled with `tsc` into plain JavaScript that is committed, so
running a site never needs Node. Edit the `.ts` files, run `npm run build:ts`, and commit both. `npm run check:ts` fails if
the committed output is out of date.

## Test services

`docker/compose.test.yml`, on non-default ports so nothing clashes:

| Service | Address |
|---|---|
| PostgreSQL 16 | `127.0.0.1:55432` (database, user and password `penrook`) |
| MariaDB 11 | `127.0.0.1:53306` (database, user and password `penrook`) |
| Redis 7 | `127.0.0.1:56379` |
| S3 (SeaweedFS) | `http://127.0.0.1:58333`, key `penrook`, secret `penrook-secret`, bucket `penrook` |
| Azure Blob (Azurite) | `http://127.0.0.1:50000/devstoreaccount1` |

## Tests

- `bash tests/api-test.sh` drives the dashboard API end to end (env `B`, `EMAIL`, `PW`).
- `node tests/ui-test.ts` opens every dashboard screen in headless Chrome and fails on any console, page or network error.
- `node tests/client-render-test.ts` checks that App-style rendering produces the same HTML as the server for every theme;
  `node tests/client-nav-test.ts` clicks through a site in App-style mode in headless Chrome;
  `node tests/workspace-test.ts` drives the dashboard workspace (tabs and editing in tabs, windows, menus, resizing).
  `node tests/design-test.ts` drives the page designer (insert, text editing, drag to reorder and into frames,
  resizing, free move with snapping, undo, section drops, tablet/phone overrides, save, save as section); it
  deletes the page and section it makes.
- `php tests/storage-mock-test.php` runs the Cloudinary and Bunny Storage drivers against a local mock of their APIs
  (no accounts needed).

## Project layout

```text
index.php                 entry point
engines/php/              PHP engine: src/ (App\ namespace), bin/penrook, database/migrations (1.x upgrade)
engines/node/             planned Node.js engine (TypeScript)
shared/                   engine-neutral: SQL migrations, core templates, dashboard (TS), theme runtime (TS),
                          client renderer (TS), feature definitions, contract/ (what every engine must match)
themes/                   installed themes (default, metro, lumen, journal)
plugins/                  plugins
images/                   brand assets and placeholders
config/  storage/  uploads/   per-site data (not in git)
docker/  tests/  docs/
```

## Contributing

See [CONTRIBUTING.md](../.github/CONTRIBUTING.md).
