# Public JSON API

Read-only access to published content. Turn it off or restrict which sites may call it from a browser in
*Settings, Advanced*.

| Endpoint | Returns |
|---|---|
| `GET /api/v1/site` | Site name, description, URL, language, menu, social links, site type and its fields |
| `GET /api/v1/posts` | Published posts. Query: `page`, `per_page` (max 50), `tag`, `q` (search), `featured`, `order` |
| `GET /api/v1/posts/{slug}` | One post with its HTML content and site-type `fields` |
| `GET /api/v1/pages` | Published pages |
| `GET /api/v1/pages/{slug}` | One page with its content |
| `GET /api/v1/tags` | Tags |
| `GET /api/v1/items/{collection}` | Published items of an enabled feature, e.g. `downloads.apps`. Query: `page`, `per_page`, `parent`, `q` |
| `GET /api/v1/items/{collection}/{slug}` | One item with its content, linked `children` (e.g. an app's releases) and `parent` |

Also available: `/rss.xml`, `/sitemap.xml`, `/robots.txt`.

Any public page also returns its template name and data as JSON when requested with the header
`X-Penrook-Render: context` (used by App-style rendering).
