# Theme context

Themes are the same files for every engine, so every engine must find templates the same way and pass them the same
variables. The full, authoritative list is the theme kit,
[docs/penrook-theme-kit.md](../../docs/penrook-theme-kit.md) (it is also what the AI theme builder reads). The
sections that bind an engine:

| Theme kit section | What an engine must match |
|---|---|
| 3. How templates are found | The active theme (`theme.active`), then the Default theme as fallback |
| 4. Templates and their variables | Which template each route renders and the variables it gets |
| 5. Routes and forms | Form fields, actions and redirects (`/subscribe`, `/login`, search…) |
| 6. Global variables and objects | `site`, `user`, `feature_links`, `header_links`, `footer_links` and the rest |
| 7. Runtime scripts | The `runtime/` scripts and the App-style (client) rendering protocol |
| 8. Features | Feature pages (`feature-index.twig`, `feature-item.twig` and their specific templates) |
| 9. Twig features you may use | The Twig subset that both Twig (PHP) and Twig.js support |
| 10. Content HTML to style | The HTML produced by [MARKDOWN.md](MARKDOWN.md) |

## Rendering

- Templates are Twig 3, limited to the subset in theme kit section 9 so that Twig.js renders them identically in the
  browser (App-style rendering). `node tests/client-render-test.ts` compares the PHP output with Twig.js for every
  theme; a new engine must pass the same comparison.
- Autoescaping is on (HTML). Content HTML (`post.content`, `page.content`, `item.content`) is printed with `|raw`.
- Functions and filters every engine provides: `asset(path)` (the active theme's file URL, `/themes/<slug>/<path>`;
  core templates in `shared/templates` get `/<path>`), `url(path)` (absolute URL), `setting(key, default)`, `csrf_token()`, and the filters `excerpt(length = 160)`,
  `short_number` and `bytes`. Their outputs follow the PHP versions in `engines/php/src/Core/View.php` and
  `engines/php/src/Support/Str.php`.
- Dates in the context are already formatted (`date`) or UTC ISO 8601 (`published_at`), as in [API.md](API.md).

## Context over HTTP

`X-Penrook-Render: context` returns `{template, status, theme_version, context}` ([API.md](API.md)); the browser
renderer fetches every template once from `/_penrook/templates` (only while `site.render_mode` is `client`). An engine
that renders the same context through the same template must produce the same HTML.
