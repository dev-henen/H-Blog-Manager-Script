# Penrook — continuity notes

Handoff for the next working session: what is still open, the rules to follow, and how to run and test things.
Finished work is not listed here (see git history and docs/). Remove items from this file once they are done.

Repo **github.com/dev-henen/penrook**, work on branch `penrook-v2`. Fast-forward `main` to it **only when the user asks**.

## Open work (in order)

1. **Dashboard redesign** (user request): plain monochrome, **no borders on cards, no gradients**, icons across the UI,
   **skeleton loading** wherever data loads, light + dark mode. Rework `shared/dashboard/dashboard.css` and every view
   (e.g. the Appearance "AI box" gradient, card borders, theme-card shadows). Then recapture README screenshots
   (`docs/images/`; `dashboard-site-types.png` is obsolete, add a Features page shot).
2. Theme `runtime/` copies (`themes/<slug>/runtime`) go stale after a Penrook update: refresh them in the Updater.
3. **Repository bindings** in `Application::get()` (config-driven class map) so a MongoDB implementation can slot in later.
4. **One-file installer** `penrook-install.php` (downloads the latest release asset `penrook-*.zip`, extracts, redirects to
   /install) and `.github/workflows/release.yml` (on tag: `composer install --no-dev` in engines/php, zip incl. vendor,
   attach to the release).
5. Example plugin `plugins/webhook-notify/` (plugin.php + plugin.json; add to Updater MANAGED).
6. `engines/node/README.md` placeholder; `shared/contract/` (routes, JSON shapes, theme context, Markdown rules).
7. CHANGELOG.md. Ask the user about the LICENSE files (root and themes/*/LICENSE still say "H-Blog-Manager-Script").
8. Known gaps: `Request::isSameOrigin()` needs Origin/Referer on public POSTs (document it). Cloudinary and Bunny storage
   were never tested against live accounts.
9. **Later, after everything else:** one-click server installer for Windows, macOS, Linux (plan and open questions in
    `docs/future/one-click-server-installer.md`).

## Standing rules from the user

- **No emojis or Unicode symbols as icons anywhere; SVG icons only** (`shared/dashboard/src/icons.ts`, themes'
  `partials/icons.twig` / `partials/pf-icons.twig`).
- **Features are what the site is used for**, several at once, part of Penrook itself (not plugins, no per-feature
  folders). Blog is a feature too and can be off. There are no "site types" any more.
- **All templates live in themes.** A theme lists the features it covers in theme.json `features`; the Default theme
  covers all and is the fallback; Appearance warns about uncovered features.
- **README.md is app information only** (no code, commands or folder layouts). Developer material goes in docs/ and
  .github/CONTRIBUTING.md.
- TypeScript for all browser code in `shared/` (edit `src/*.ts`, `npm run build:ts`, commit source + output). The future
  Node engine must be TypeScript. Themes' own JS stays plain JS.
- React/Vue/Svelte/Angular are not template engines: those users use headless mode.
- Commits: no Co-Authored-By lines; commit and push each finished item, update this file, then continue with the next item.
- Run the tests that cover the change; full suites only before big milestones.
- Never remove the Penrook Docker test containers/images/volumes; leave other projects' containers alone.
- Keep the theme contract `docs/penrook-theme-kit.md` (also the AI kit) in sync with what templates receive.

## How the main systems fit together (reference)

- **Features:** definitions `shared/features/*.json` (collections with labels, fields, `route`, `nav`, `templates`,
  `order`, `title_from`, `counter`, starter `pages`; Blog has `"kind": "posts"`). `Services/Features/FeatureManager`
  (enabled list `features.enabled`, routes, nav links, starter pages, export, delete content, `features` filter),
  `FeatureItems` (table `feature_items`; list/save/delete/present/children/parent/sections/search/bump),
  `Builtin/Downloads.php` (counted `/downloads/{app}/get/{id}`, size + SHA-256), `Builtin/Images.php` (camera/lens/date from
  `media.exif`, saved at upload by `Support/Exif`), `Builtin/Video.php` + `Builtin/Streaming.php` (player URLs via
  `Support/Embed` into `fields.embed_src` / `recording_embed`). Default theme JS: `lightbox.js`, `audio-player.js`,
  `stream.js` (+ vendored `js/vendor/hls.light.min.js`, Apache-2.0). Field system `Support/Fields` (types incl. `relation`; `parent: true`
  mirrors into parent_id). Public pages `Site/FeatureController`; theme vars `feature_links`, `site.features`, `site.blog`,
  home `feature_sections`, search `item_results`; API `/api/v1/items/{collection}[/{slug}]`. Dashboard: Features page
  (`views/features.ts`), sections `/dashboard/f/<feature>/<collection>` (`views/items.ts`), shared inputs `src/fields.ts`.
  With Blog off: no /read, /trends, /tag, /view-more-posts, RSS; dashboard hides Posts.
- **Adding a feature:** `shared/features/<id>.json` (collections, fields, `route`, `nav`, `display`, `date_field`,
  starter `pages`) + optional `Builtin/<Name>.php` (register in `FeatureManager::BUILTIN`) + Default theme templates if
  the generic `feature-index.twig` / `feature-item.twig` are not enough + the id in `themes/default/theme.json`.
- **Menus:** `Services/Menus` (setting `menu.items`), Appearance → Menus panel (`views/menus-panel.ts`), theme vars
  `header_links` / `footer_links`.
- **Rendering modes** (`site.render_mode`): server, client (App-style: `shared/client/src/penrook-client.ts` + vendored
  Twig.js; `/_penrook/templates`; header `X-Penrook-Render: context` returns `{template, status, theme_version, context}`;
  `penrook:load` event after each render; external scripts run once per visit), headless (redirect to
  `site.frontend_url`, CORS via `api.cors_origins`).
- **TypeScript:** `shared/dashboard/src` → `js/` (ES modules), `shared/theme-runtime/src` → plain scripts (copied into
  each theme's `runtime/`), `shared/client/src` → `js/`. `npm run check:ts` fails if output is stale.

## Running locally

- XAMPP MariaDB (root, no password), database `dynamic_blog` (upgraded from 1.x). Start it with
  `C:/xampp/mysql/bin/mysqld.exe --defaults-file=C:/xampp/mysql/bin/my.ini --standalone`.
- Dev server: `C:/xampp/php/php.exe -S 127.0.0.1:8000 -t . engines/php/server.php`; login `admin@webmaster.com` /
  `Penrook2026!`. The dev site has Blog, Downloads, Recipes, Images, Video, Music and Streaming on, with a few demo items.
- XAMPP's php.ini has pdo_pgsql and gd disabled: enable per run with `-d extension=...` (don't edit php.ini).
- Docker Desktop (`%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe`), then
  `docker compose -f docker/compose.test.yml up -d` (PostgreSQL :55432, MariaDB :53306, Redis :56379, SeaweedFS S3 :58333,
  Azurite :50000).
- Other copies: `%TEMP%\penrook-pg` (:8001, PostgreSQL + Redis) and `%TEMP%\penrook-fresh` (:8002, PostgreSQL, login
  `admin@example.com` / `Penrook2026!`, source of the README screenshots). Re-sync code with `cp -r` before testing.
- Installer test: copy the tracked files to a temp folder, serve on :8003, post the form with curl, drop the test database.

## Tests

- `bash tests/api-test.sh` (needs `export PATH=/c/xampp/php:$PATH`; env `B`, `EMAIL`, `PW`): dashboard API end to end
  incl. features, Blog off, AI kit, media, storage (S3 when Docker is up). Passes on MySQL and PostgreSQL.
- `node tests/ui-test.ts` (env `B`, `OUT`, `PAGES`, `PUBLIC=0`, `SCHEME`; `PUPPETEER` = puppeteer-core folder, default
  `%TEMP%\penrook_icons\node_modules\puppeteer-core`): every dashboard screen, fails on console/page/network errors.
- `node tests/client-render-test.ts` (Twig.js output equals PHP output for every theme) and `node tests/client-nav-test.ts`
  (App-style navigation in Chrome).
- `php engines/php/bin/penrook theme:lint themes/<name>`; plain JS syntax: copy to `.mjs` and `node --check`.

## Gotchas

- In the Bash tool, backslashes inside heredocs and inline scripts get halved (PHP namespaces, `\n` in JSON). Write
  patch scripts with the Write tool (Python raw strings) or use Edit for code with backslashes.
- Twig's `default` filter treats `false` as empty: use `x is not defined or x` for booleans.
- PDO native prepares: a named placeholder can't be reused (`:q1`, `:q2`).
- Git-bash `/tmp` is not PHP's: use `cygpath -m` for files passed to curl/PHP.
- `git checkout <file>` to undo an edit is blocked by a safety check: edit the file back.
- MinIO no longer publishes Docker images: S3 tests use SeaweedFS.
