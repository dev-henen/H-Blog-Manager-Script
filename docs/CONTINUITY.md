# Penrook — continuity notes

Handoff for the next working session: what is still open, the rules to follow, and how to run and test things.
Finished work is not listed here (see git history and docs/). Remove items from this file once they are done.

Repo **github.com/dev-henen/penrook**, work on branch `penrook-v2`. Fast-forward `main` to it **only when the user asks**.

## Open work (in order)

0. **Needs accounts from the user:** Cloudinary and Bunny storage pass `tests/storage-mock-test.php` (a local mock of
   their APIs) but were never tried against live accounts.
1. **Penrook Server** (one-click server; code in `desktop/`, see desktop/README.md, docs/server.md and
   docs/future/one-click-server-installer.md). Still to do:
   - Release Penrook 2.0.1 first (it has `penrook install`, which new sites need; CHANGELOG section ready), then the
     first `server-v1.0.0` tag (CI builds and attaches the installers). Ask the user before both.
   - Install the MSI on a Windows machine (needs administrator) and run the Linux install script on a systemd machine
     or VM; neither was run here.
   - Custom domains: the core writes Caddy blocks for `Project.Domain` (automatic HTTPS) but the app has no screen
     to set one, and named Cloudflare tunnels (custom domain without open ports) are not done.
   - Quick tunnels work (start, address, stop) but a public request could not be checked from this network (it blocks
     Cloudflare's port 7844 to one region).
   - Updates from the app: newer runtimes (re-pin with desktop/tools/update-catalogue.mjs) and Penrook updates per site;
     the app updating itself.
   - Code signing (Windows certificate, Apple Developer account) when the user has them; Node engine and MongoDB options
     when those exist.
   - Ask the user to confirm (or change) the decisions recorded in the plan: PostgreSQL by default, PHP only for now,
     Caddy with one shared PHP pool, cloudflared tunnels, the local API with a token.
   - Suggestions (not asked for yet):
     - A logs screen in the app (the API already serves site, background-job and tunnel logs).
     - An option to open a site to the local network (sites listen on 127.0.0.1 only today).
     - A native Windows ARM64 build (the x64 MSI runs there through emulation; PHP has no official ARM build).
     - A smaller download: the published folder is 237 MB (MSI 47 MB) because it carries the .NET runtime twice
       (service and app); publishing both from one shared runtime, or trimming, would cut it.
     - Scheduled automatic backups per site, with a number to keep.

## Standing rules from the user

- **No emojis or Unicode symbols as icons anywhere; SVG icons only** (`shared/dashboard/src/icons.ts`, themes'
  `partials/icons.twig` / `partials/pf-icons.twig`).
- **Features are what the site is used for**, several at once, part of Penrook itself (not plugins, no per-feature
  folders). Blog is a feature too and can be off. There are no "site types" any more.
- **All templates live in themes.** A theme lists the features it covers in theme.json `features`; the Default theme
  covers all and is the fallback; Appearance warns about uncovered features.
- **Dashboard design:** calm and plain; the **primary colour is the logo's red `#ff4545`** (asked 2026-12-08; replaced the earlier cyan) for main buttons and highlights (active sidebar item, the active tab's title (the tab itself is the page's white so it joins the page), selected items, toggles, checkboxes, focus, the designer's selection), with white text on it (`--accent`, `--accent-ink`); text and lines on light backgrounds use `--accent-text` (deeper red `#d42a2a`). The logo is a plain geometric P in that red with no background (`images/brand/penrook-mark.svg`, PNG icons rendered from it); no borders on cards,
  no gradients; motion is short and eased (`--ease-*`, `--dur-*` tokens, the Motion section at the end of dashboard.css):
  things grow or slide in from where they come from, exits go through `leave(el, done)` in ui.ts (plays `.leaving`,
  then removes), all off under reduced motion; skeletons (`skeleton()` in ui.ts) instead of "Loading…"; icons on main actions; light/dark/system
  switch in the user menu (`localStorage penrook-theme`, `html[data-theme]`).
- **README.md is app information only** (no code, commands or folder layouts). Developer material goes in docs/ and
  .github/CONTRIBUTING.md.
- TypeScript for all browser code in `shared/` (edit `src/*.ts`, `npm run build:ts`, commit source + output). The future
  Node engine must be TypeScript. Themes' own JS stays plain JS.
- React/Vue/Svelte/Angular are not template engines: those users use headless mode.
- Commits: no Co-Authored-By lines; commit and push each finished item, update this file, then continue with the next item.
- Run the tests that cover the change; full suites only before big milestones.
- Never remove the Penrook Docker test containers/images/volumes; leave other projects' containers alone.
- Keep the theme contract `docs/penrook-theme-kit.md` (also the AI kit) and the engine contract `shared/contract/` in
  sync; after route changes run `penrook contract:routes` (api-test checks it).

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
- **Page designer:** user guide `docs/design.md`; code map in docs/development.md ("Dashboard code"); contract
  `shared/contract/DESIGN.md`. Built-in presets must pass `DesignSchema` (design-test checks every one).
- **Menus:** `Services/Menus` (setting `menu.items`), Appearance → Menus panel (`views/menus-panel.ts`), theme vars
  `header_links` / `footer_links`.
- **Dashboard workspace** (desktop-style, asked by the user): `src/workspace.ts` runs views in hosts: tabs (persisted
  in localStorage `penrook-workspace`, address bar follows the active tab; editing opens in its own tab via
  `data-open="tab"` / `openUrl(url, 'tab')`, which switches to a tab already showing that URL) and floating windows
  (drag, resize, minimise to the window bar). There is no side drawer any more (removed as asked). Views get
  `ctx.host` (setHeader / navigate / setLeaveGuard / done / actions), never globals; lists refresh via `emit` / `on`
  (`changed:pages`, `changed:posts`, `changed:items:<collection>`). Right-click menus: `src/contextmenu.ts`
  (`contextMenu(root, selector, fn)`; general items in workspace.ts/app.ts). Splitters: `src/resize.ts`. Palette:
  `src/palette.ts` (Ctrl+K). Full screen: `toggleFullscreen()` in app.ts (tab-bar button, Alt+Enter, palette). Views adapt to their host with container queries (`.host-body` is the container); no
  max-widths. Use `uid()` for element ids (the same view can be open twice).
- **Plugins:** `Services/Plugins` (list, plugin.json `settings` stored as `plugin.<slug>.<key>`, secrets masked and kept
  out of backups), Appearance → Plugins (settings modal in `views/appearance.ts`). Example `plugins/webhook-notify/`.
  `Application::bind()` / config `bindings` swap a class (e.g. a repository) for a subclass.
- **Theme runtime:** `ThemeManager::refreshRuntimes()` re-copies `shared/theme-runtime` into every theme's `runtime/`
  after an update/rollback (migrate.pending) and on `migrate` (CLI and System → Tools).
- **Rendering modes** (`site.render_mode`): server, client (App-style: `shared/client/src/penrook-client.ts` + vendored
  Twig.js; `/_penrook/templates`; header `X-Penrook-Render: context` returns `{template, status, theme_version, context}`;
  `penrook:load` event after each render; external scripts run once per visit), headless (redirect to
  `site.frontend_url`, CORS via `api.cors_origins`, which also may post `/subscribe` from the browser: `Support/Cors`).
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
  `admin@example.com` / `Penrook2026!`, an almost empty site for install-like checks; the README screenshots come from the dev site on :8000 with the
  account name shown as a placeholder). Re-sync code with `cp -r` before testing.
- Installer test: copy the tracked files to a temp folder, serve on :8003, post the form with curl, drop the test database.

## Tests

- `bash tests/api-test.sh` (needs `export PATH=/c/xampp/php:$PATH`; env `B`, `EMAIL`, `PW`): dashboard API end to end
  incl. features, Blog off, AI kit, media, storage (S3 when Docker is up). Passes on MySQL and PostgreSQL.
- `node tests/ui-test.ts` (env `B`, `OUT`, `PAGES`, `PUBLIC=0`, `SCHEME`; `PUPPETEER` = puppeteer-core folder, default
  `%TEMP%\penrook_icons\node_modules\puppeteer-core`): every dashboard screen, fails on console/page/network errors.
- `node tests/client-render-test.ts` (Twig.js output equals PHP output for every theme) and `node tests/client-nav-test.ts`
  (App-style navigation in Chrome); `node tests/workspace-test.ts` (tabs and editing in tabs, windows, right-click menus,
  palette, sidebar resize; clears the browser's saved workspace first); `node tests/design-test.ts` (the designer end to
  end, every built-in layout/section against the server's checks; removes the page and section it saves).
- One-file installer offline: `git archive --worktree-attributes --prefix=penrook/ HEAD` into a temp folder, `composer
  install --no-dev` in its engines/php, zip it with PHP's ZipArchive (no `zip` CLI here), copy `penrook-install.php` into an
  empty folder with `pi_latest()` / the download line replaced by the local zip, serve with `php -S`, post the form.
- `php engines/php/bin/penrook theme:lint themes/<name>`; plain JS syntax: copy to `.mjs` and `node --check`.

## Gotchas

- In the Bash tool, backslashes inside heredocs and inline scripts get halved (PHP namespaces, `\n` in JSON). Write
  patch scripts with the Write tool (Python raw strings) or use Edit for code with backslashes.
- Twig's `default` filter treats `false` as empty: use `x is not defined or x` for booleans.
- PDO native prepares: a named placeholder can't be reused (`:q1`, `:q2`).
- Git-bash `/tmp` is not PHP's: use `cygpath -m` for files passed to curl/PHP.
- `git checkout <file>` to undo an edit is blocked by a safety check: edit the file back.
- MinIO no longer publishes Docker images: S3 tests use SeaweedFS.
