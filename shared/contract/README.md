# The Penrook engine contract

Penrook is built so that more than one engine can serve the same site: the PHP engine in `engines/php/` today, a
Node.js engine (TypeScript, `engines/node/`) later. Two engines are interchangeable when they read the same files and
database and answer the same URLs with the same output. This folder, together with the files it points to, is that
agreement. When the PHP engine changes behaviour covered here, update the contract in the same commit.

| Part | Where | What an engine must do |
|---|---|---|
| Routes | [routes.json](routes.json) (generated) | Answer every route listed, with the same access rules |
| JSON | [API.md](API.md) | Return the same shapes from the public API, the dashboard API and errors |
| Theme context | [THEME-CONTEXT.md](THEME-CONTEXT.md) | Pass themes the same variables; render Twig the same way |
| Markdown | [MARKDOWN.md](MARKDOWN.md) | Turn Markdown into the same HTML when content is saved |
| Designs | [DESIGN.md](DESIGN.md) | Validate page designs and render them to the same HTML and CSS |
| Database | `shared/database/migrations/{mysql,pgsql}` | Use the shared schema; never add engine-only tables |
| Features | `shared/features/*.json` | Read feature definitions from these files |
| Templates | `shared/templates/` and `themes/` | Render the core pages (install, dashboard shell, email, maintenance) and themes as they are |
| Dashboard | `shared/dashboard/` | Serve the compiled dashboard as-is; it only talks to the dashboard API |

## Shared state

- **Configuration:** `config/config.php` is a PHP guard line followed by JSON (`db`, `app.key`, `cache`, optional
  `bindings`). Read the JSON after the first line; never require the PHP to run. See
  [docs/configuration.md](../../docs/configuration.md).
- **Settings:** table `settings` (`name`, `value`), where `value` is JSON. Defaults live in the engine
  (`SettingsRepository::DEFAULTS` in PHP) and must match.
- **Content HTML is stored, not rendered per request.** Posts, pages and feature items keep the Markdown source in
  `content_md` (NULL for HTML-only content imported from 1.x) and the rendered, sanitised HTML in `content`; an engine
  only runs Markdown when content is saved.
- **Passwords:** bcrypt (`$2y$`), cost 10 or more. Verify any bcrypt hash; rehash on login when the cost is lower.
- **Sign-in:** each login is a row in `user_sessions`. The `penrook_remember` cookie (HttpOnly, SameSite=Lax, Secure on
  HTTPS, set on every login) holds a random 64-hex-character token; only its SHA-256 is stored (`token_hash`). A session
  is valid while `revoked_at` is NULL and `expires_at` is in the future. The short-lived `penrook_session` cookie is
  engine-local (PHP native sessions in `storage/sessions`) and is rebuilt from the remember cookie, so a visitor can move
  between engines without signing in again.
- **CSRF:** every non-GET dashboard API call needs the `X-CSRF-Token` header (the token is in the dashboard shell's
  `<meta name="csrf-token">`) and a same-origin `Origin` or `Referer`. Failure is HTTP 419.
- **Cron URL:** `/cron/{key}` where key = first 32 hex characters of HMAC-SHA256(`"cron"`, `app.key`).
- **Files:** uploads in `uploads/` (or the configured storage driver), caches in `storage/cache/`. Cache files are
  engine-local; clear them when switching engines.
- **Plugins** are PHP-only (`plugins/*/plugin.php`). Another engine ignores them, and must say so in its dashboard.

## Routes

[routes.json](routes.json) lists every method and path, the PHP handler, who may call it, and the feature it belongs to:

- `access`: `public`; `api` (public JSON API, off when the `api.enabled` setting is false); `session` (signed-in
  dashboard users; HTML requests are redirected to `/login`, JSON requests get 401); `session+csrf` (as `session`, plus
  CSRF for non-GET).
- `feature`: the route exists only while that feature is enabled. Feature pages come from `route` in
  `shared/features/*.json` (an index at the route and an item page at `route/{slug}`); `collection` names the collection.
- Parameters are `{name}` (one path segment) or `{name:regex}`. GET routes also answer HEAD, PUT routes also answer
  PATCH. A path that exists for another method gets 405.
- Plugins may add routes (PHP engine only).

Regenerate the file after changing routes: `php engines/php/bin/penrook contract:routes`
(`--check` fails when it is out of date).
