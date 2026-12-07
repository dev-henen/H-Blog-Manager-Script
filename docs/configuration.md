# Configuration

## config/config.php

Written by the installer: a PHP guard line followed by JSON with the database connection, app key and optional cache
settings. Keep it private.

```json
{
    "db": { "driver": "mysql", "host": "127.0.0.1", "port": 3306, "name": "penrook", "user": "penrook", "pass": "..." },
    "app": { "key": "...", "debug": false },
    "cache": { "driver": "redis", "redis": { "host": "127.0.0.1", "port": 6379, "database": 0, "prefix": "penrook:" } }
}
```

### Bindings (optional)

`bindings` maps a class to a replacement that extends it, used wherever Penrook asks for the original. This is how an
alternative storage layer (for example a MongoDB version of the repositories) slots in without changing the core:

```json
"bindings": { "App\\Repositories\\PostRepository": "Acme\\MongoPostRepository" }
```

The replacement's code must be autoloadable (a plugin's own autoloader, or Composer).

## Everything else

Everything else is set in the dashboard (*Settings*, *Features* and *System*): site details, features, social
links, email and SMTP, SEO and custom code, media limits and image optimisation, storage and CDN, page cache, rendering mode,
API access, maintenance mode and updates.

## Rendering modes (Settings, Advanced)

- **Classic** (`server`): Penrook renders every page with the active theme.
- **App-style** (`client`): the first page comes from the server; after that the browser renders pages itself with the
  theme's own templates (Twig.js), so moving around the site is faster. Themes need to follow the rules in the
  [theme kit](penrook-theme-kit.md) ("App-style rendering").
- **Headless:** Penrook manages content and serves it through the [API](api.md); your own app renders the site. Visitors
  are sent to the same path on your front end (Settings, Advanced, "Front-end address"); sign-in and newsletter pages keep
  working. "Sites allowed to call the API" restricts browser access (CORS).

  Forms that change something (newsletter sign-up, log in, password reset) only accept submissions from Penrook's own
  pages: they check the browser's `Origin` (or `Referer`) header instead of a token. The one exception is the
  newsletter: a site listed in "Sites allowed to call the API" may post sign-ups to Penrook's `/subscribe` from the
  browser (field `email`, form-encoded, or JSON after the CORS preflight). The answer is JSON: `{"ok": true,
  "message": "…"}`, or `{"error": "…"}` with status 422 (bad address), 403 (newsletter closed) or 429 (too many
  sign-ups). Sites that are not listed get status 419.
