# JSON shapes

What every engine returns as JSON. Field order does not matter; field names, types and `null` handling do. Dates
ending in `Z` are UTC ISO 8601 (`2024-01-29T10:45:59Z`); `date` fields are display strings in the site's date format
and time zone. URLs of content are site-relative (`/read/slug`) unless stated otherwise.

## Errors (every JSON response)

```json
{ "error": "Post not found" }
{ "error": "Check the highlighted fields.", "errors": { "url": "Start with http:// or https://" } }
```

`error` is always safe to show to people. `errors` (field name → message) appears only on validation failures.
Statuses: 401 not signed in, 403 not allowed, 404 not found, 405 wrong method, 419 CSRF check failed, 422 invalid
input, 429 too many attempts, 500 server error (generic message; details only in the log).

## Public API (`/api/v1`)

Every response has `Cache-Control: public, max-age=60`. CORS: when the `api.cors_origins` setting is empty,
`Access-Control-Allow-Origin: *`; otherwise the request's `Origin` is echoed when it is in that comma-separated list,
with `Vary: Origin`. When a CDN or image service is set up, every string in the response that points at `/uploads/`
is rewritten to the delivery URL. With `api.enabled` false, every endpoint returns 404 `{"error": "The API is disabled"}`.

### `GET /api/v1/site`

```json
{
  "name": "My site", "description": "…", "url": "https://example.com", "language": "en",
  "menu": [{ "title": "About", "slug": "about", "url": "/p/about" }],
  "social_links": [{ "name": "github", "url": "https://github.com/…" }],
  "features": ["blog", "downloads"],
  "generator": "Penrook 2.0.0"
}
```

`url` has no trailing slash. `features` lists the enabled feature ids.

### Post

```json
{
  "id": 46, "title": "…", "slug": "…", "url": "/read/…",
  "excerpt": "…", "image": "/uploads/….jpg", "has_image": true,
  "date": "Jan 29, 2024", "published_at": "2024-01-29T10:45:59Z", "updated_at": "2026-12-06T18:36:54Z",
  "featured": true, "views": 90,
  "author": { "name": "Moses" },
  "tags": [{ "name": "Travel", "slug": "travel", "url": "/tag/travel" }],
  "meta_description": "…"
}
```

- `image` falls back to the placeholder image when the post has none (`has_image` is then false).
- `excerpt`: the post's own excerpt, or 200 characters of its text ([MARKDOWN.md](MARKDOWN.md), "Derived values").
- `meta_description`: the post's own, or 160 characters of its text.
- `published_at` falls back to the creation time; `updated_at` may be `null`.
- A single post (`GET /api/v1/posts/{slug}`) adds `content` (HTML) and `reading_time` (minutes).

### Page

```json
{ "id": 1, "title": "About", "slug": "about", "url": "/p/about", "meta_description": "…", "updated_at": "…Z", "design": false, "layout": "theme", "content": "<p>…</p>" }
```

`content` is present for a single page only (`GET /api/v1/pages/{slug}`), not in the list. `design` is true for pages
made in the page designer (their `content` is one `<style>` block plus the HTML, see [DESIGN.md](DESIGN.md));
`layout` is `theme` or `canvas` (the design is the whole page).

### Feature item

```json
{
  "id": 7, "collection": "downloads.apps", "title": "…", "slug": "…", "url": "/downloads/…",
  "excerpt": "…", "image": "/uploads/….png", "has_image": true,
  "date": "…", "published_at": "…Z", "updated_at": "…Z",
  "counter": 0, "sort_order": 0, "parent_id": null,
  "fields": { "license": "Free" }
}
```

- `url` is `null` when the collection has no public `route`.
- `counter` is the collection's counter (downloads, plays…), 0 when it has none.
- `fields` is always a JSON object (`{}` when empty), keyed by the field keys in `shared/features/*.json`.
- A single item (`GET /api/v1/items/{collection}/{slug}`) adds `content` (HTML), `children` (an object keyed by child
  collection short id, e.g. `"releases"`, each a list of published items) and `parent` (the published parent item or
  `null`).

### Lists

| Endpoint | Body |
|---|---|
| `GET /api/v1/posts` | `{"data": [Post…], "meta": {"page", "per_page", "total", "pages"}}` |
| `GET /api/v1/posts?q=…` (search) | `{"data": [Post…], "meta": {"page", "per_page"}}` |
| `GET /api/v1/pages` | `{"data": [Page without content…]}` |
| `GET /api/v1/tags` | `{"data": [{"name", "slug", "posts", "url"}…]}` |
| `GET /api/v1/items/{collection}` | `{"data": [Item…], "meta": {"page", "pages", "total"}}` |
| single post, page or item | `{"data": {…}}` |

Query parameters: `page` (from 1), `per_page` (1–50; posts default 10, items default to the collection's `per_page`),
`q` (search, up to 100 characters), posts also `tag` (slug), `featured` (`1`/`0`; featured first) and `order=popular`
(most viewed); items also `parent` (parent item id). Only published content whose publish time has passed is returned.
Unknown or disabled collections are 404.

## Dashboard API (`/dashboard/api`)

Used only by the compiled dashboard (`shared/dashboard`). Requires a signed-in user with dashboard access; non-GET calls
need `X-CSRF-Token` and a same-origin request ([README.md](README.md)). Request bodies are JSON (file uploads are
`multipart/form-data`). Successful writes return `{"message": "…", …}` with a human-readable message. The PHP
controllers in `engines/php/src/Http/Controllers/Admin/` are the reference for each endpoint's fields; the dashboard
TypeScript (`shared/dashboard/src/views/*.ts`) shows what it reads.

## Render context (`X-Penrook-Render: context`)

Any public page, requested with that header, returns the data the theme would render instead of HTML:

```json
{ "template": "page.twig", "status": 200, "theme_version": "028ef99c1a4a", "context": { … } }
```

`context` holds the template variables described in [THEME-CONTEXT.md](THEME-CONTEXT.md). Error pages answer the same
way, with their status and the `404.twig` or `error.twig` template.
