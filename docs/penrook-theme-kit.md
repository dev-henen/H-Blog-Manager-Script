# Penrook theme kit

> **For the site owner:** give this whole file to an AI assistant (ChatGPT, Claude, Gemini…) together with a
> description of the look you want, for example *"A minimalist dark theme for a photography site, with big
> images and a serif font."* The AI replies with one `.penrook` file. Import it in
> **Dashboard → Appearance → Install theme**, or paste its text under **Paste .penrook text**.
> Penrook checks every template before installing, and lists any errors so you can send them back to the AI.

Generated for **{{SITE_NAME}}** · Penrook {{VERSION}}

---

## 1. Your task (instructions for the AI)

You are writing a complete website theme for Penrook, a PHP CMS that renders pages with **Twig 3** templates.

1. Read this whole document. Section 12 contains the full source of the Default theme as a working example:
   use it to see how every template, variable and form fits together.
2. Design the theme the person asked for. Write **all** templates listed in section 4, the CSS, and any small JS.
3. Reply with **one `.penrook` file** (format in section 2) and nothing else: no explanation before or after.
   If your interface needs it, put the file in a single code block; Penrook removes the fence.
4. Before answering, check your work against the checklist in section 11.

Hard rules:

- Use only the variables, functions and filters documented here. Penrook does not provide anything else.
- Use only the Twig features allowed in section 9 (themes must also run on Penrook's future JavaScript engine).
- Do not invent URLs: the site's routes are in section 5.
- Do not include a `runtime/` folder; Penrook adds it on install (section 7).
- Never write server code (PHP or other). Allowed file types are listed in section 2.

## 2. The `.penrook` file format

A `.penrook` file is plain text holding every file of the theme:

```text
PENROOK-THEME 1
name: Harbour
version: 1.0.0
author: Your name or "AI"
description: One sentence describing the look.

@@@ FILE theme.json @@@
{ ... }
@@@ FILE templates/base.twig @@@
<!doctype html>
...
@@@ FILE css/style.css @@@
...
@@@ END @@@
```

Rules:

- Line 1 is exactly `PENROOK-THEME 1`. Then `key: value` header lines (`name`, `version`, `author`, `description`),
  then a blank line.
- Each file starts with a line `@@@ FILE <path> @@@` on its own and runs until the next `@@@` marker.
  The file ends with `@@@ END @@@`.
- Paths are relative to the theme folder, use `/`, and must not contain `..` or start with a dot.
- Allowed extensions: `twig html css js json txt md svg` (text), and `png jpg jpeg gif webp avif ico woff woff2 ttf otf eot`
  (binary). Anything else is skipped.
- Text files are written as-is. Binary files use `@@@ FILE path base64 @@@` followed by base64 data.
  Prefer SVG, CSS and system or web fonts over binary files; keep the whole file under 25 MB.
- No line inside a file may start with `@@@ `.

### `theme.json`

```json
{
    "name": "Harbour",
    "version": "1.0.0",
    "author": "AI",
    "description": "A calm, airy theme with large photos.",
    "screenshot": "images/screenshot.svg",
    "engine": "twig",
    "features": ["blog", "recipes"]
}
```

`features` lists the features (section 8) the theme has pages for; enabled features the theme does
not cover are shown with the Default theme's pages. `screenshot` is optional (an SVG mock-up of the home page, about 1200×750, works well).

### Folder layout

```text
theme.json
templates/          Twig templates (section 4)
templates/partials/ includes and macros (optional, any names)
css/                stylesheets
js/                 small scripts (optional)
images/             screenshot, icons, decorative images (optional)
fonts/              self-hosted fonts (optional)
```

## 3. How templates are found

- A page renders one template from section 4, for example `post.twig`. Templates normally
  `{% extends 'base.twig' %}` and fill its blocks.
- **Fallback:** if your theme lacks a template or partial, Penrook uses the Default theme's file of the same name
  (it will still extend *your* `base.twig`). Write every template anyway so the whole site matches your design.
- `{% include %}`, `{% extends %}` and `{% import %}` paths are relative to `templates/`, e.g. `'partials/card.twig'`.
- Link to your own files with `asset()`: `{{ asset('css/style.css') }}` → `/themes/<your-theme>/css/style.css`.

## 4. Templates and their variables

Every template also receives the global variables in section 6.
"Common lists" means `featured_posts` (up to 6 featured posts) and `recent_posts` (the 8 newest posts).

| Template | URL | Variables |
|---|---|---|
| `base.twig` | (layout) | Globals only. Define the blocks your pages use, e.g. `title`, `meta`, `content`, `scripts`. |
| `home.twig` | `/`, `/?page=2` | `posts` (this page's posts), `pagination`, `popular_post` (most viewed post or `null`), common lists, `page_title`, `og` |
| `post.twig` | `/read/{slug}`, `/preview/{id}` | `post` (full, section 6), `related` (up to 4 posts), `previous_post` and `next_post` (`{title, url}` or `null`), `is_preview` (bool: a draft preview), common lists, `page_title`, `og` |
| `page.twig` | `/p/{slug}` | `page` (section 6), `page_title`, `og` |
| `view-more-posts.twig` | `/view-more-posts` | The full post feed: `posts`, `pagination`, common lists, `page_title`, `og`. Supports infinite scroll (section 7). |
| `home-recent-posts-container.twig` | `/view-more-posts?offset=N` | **Fragment, not a page.** Receives `posts` and must output only the post cards (no `extends`, no `<html>`). Used by infinite scroll. |
| `featured-posts.twig` | `/trends` | `featured_posts` (all featured posts), `recent_posts` (10 newest), `page_title`, `og` |
| `tag.twig` | `/tag/{slug}` | `tag` (`{name, slug, url}`), `posts`, `pagination`, common lists, `page_title`, `og` |
| `search.twig` | `/search?q=…` | `query` (string), `results` (posts), `pagination` (`page`, `previous`, `next` only), common lists, `page_title`, `og` |
| `login.twig` | `/login` | `error` (string, may be empty), `email`, `page_title` |
| `login-reset-password.twig` | `/reset-password` | `error`, `email`, `otp_sent` (bool), `page_title` |
| `newsletters.twig` | after a newsletter sign-up or unsubscribe | `message`, `success` (bool), `page_title` |
| `404.twig` | any missing page | `status` (404), `message`, `page_title` |
| `error.twig` | server errors | `status`, `message`, `page_title` |

Notes:

- Login and password-reset pages, search results and newsletter messages should output
  `<meta name="robots" content="noindex">`.
- The last password-reset step (choosing a new password) uses a built-in page; themes don't provide it.

## 5. Routes and forms

Links you can use: `/` (home), `/read/{slug}` (post), `/p/{slug}` (page), `/tag/{slug}`, `/trends` (featured),
`/view-more-posts` (all posts), `/search?q=…`, `/rss.xml` (RSS feed), `/login`, `/reset-password`,
`/p/privacy-policy` (exists on most sites), `/dashboard` (admin). Always use the `url` values that Penrook gives you
(`post.url`, `tag.url`, `p.url`…) instead of building URLs yourself.

Forms must match these exactly. No token is needed: every `POST` form is checked to come from the same site, using the
browser's `Origin` header (or `Referer` when there is no `Origin`). So forms must be on the site's own pages and post to
a relative URL; never add `rel="noreferrer"` or a `<meta name="referrer" content="no-referrer">` to a page with a form.
A submission without either header is refused (newsletter: an error page with status 419; log in and password reset:
"Your session expired. Please try again.").

**Search**

```html
<form action="/search" method="get" role="search">
    <input name="q" type="search" value="{{ query|default('') }}" aria-label="Search">
</form>
```

**Newsletter sign-up** (show only when `site.newsletter` is true). The hidden `website` field is a spam trap:
keep it, hidden with CSS, never `type="hidden"`.

```html
<form method="post" action="/subscribe">
    <input type="email" name="email" required autocomplete="email" aria-label="Email address">
    <input type="text" name="website" tabindex="-1" autocomplete="off" class="trap" aria-hidden="true">
    <button type="submit">Subscribe</button>
</form>
```

**Log in** (`login.twig`): `POST /login` with fields `email` and `password`. Show `error` when it is not empty.
Link to `/reset-password`.

**Password reset** (`login-reset-password.twig`):

- When `otp_sent` is false: `POST /reset-password` with `email` and a submit button named `reset`.
- When `otp_sent` is true: `POST /reset-password` with a hidden `email`, and `otp` (6 digits, `inputmode="numeric"`,
  `autocomplete="one-time-code"`). Also offer "Send a new code": a second form with the hidden `email` and a submit
  button named `reset`.

## 6. Global variables and objects

| Variable | Contents |
|---|---|
| `site.name`, `site.description` | Site name and tagline |
| `site.url` | Absolute site URL without trailing slash |
| `site.logo` | Logo image URL, or empty: fall back to the site name as text |
| `site.language` | Language code for `<html lang>` |
| `site.year` | Current year, for the footer |
| `site.cookie_notice` | Show the cookie notice (section 7) |
| `site.newsletter` | Show the newsletter form |
| `site.noindex` | The site is hidden from search engines (Penrook adds the meta tag itself) |
| `site.features` | Ids of the features the site uses, e.g. `["blog", "recipes"]` (section 8) |
| `site.blog` | True when the Blog (posts) is on |
| `site.features` | Ids of the features the site uses, e.g. `["blog", "recipes"]` (section 8) |
| `site.blog` | True when the Blog (posts) is on |
| `header_links` | **The header menu** the owner chose (Appearance, Menus): each `{title, url}`, in order, including Home. Show up to about six and put the rest under a "More" menu; on phones show all of them |
| `footer_links` | **The footer menu** the owner chose: each `{title, url}`. Show all of them |
| `menu_pages` | Pages marked "show in menu" (older themes; prefer `header_links`): each `{id, title, slug, url}` |
| `feature_links` | Sections of enabled features (section 8): each `{title, url}`, e.g. Downloads → `/downloads`. Already part of `header_links` when the owner wants them there |
| `social_links` | Each `{name, url}`; `name` is a lowercase network such as `instagram`, `x`, `facebook`, `youtube`, `linkedin`, `github`, `tiktok`, `mastodon`, `email` |
| `current_path` | Current URL path, for `aria-current="page"` in menus |
| `theme.name`, `theme.url` | Active theme slug and its base URL |
| `app_version` | Penrook version, handy for cache busting: `?v={{ app_version }}` |
| `page_title` | The `<title>` text for this page (set on every page) |
| `og` | Meta values: `title`, `description`, `image` (absolute URL or empty), `url` (canonical), `type` (`website` or `article`). Use for `<meta name="description">`, `<link rel="canonical">` and Open Graph tags. Not set on login, error and newsletter pages: guard with `og is defined`. |

**Post** (items of `posts`, `results`, `related`, `featured_posts`, `recent_posts`, and `post`):

| Key | Contents |
|---|---|
| `id`, `title`, `slug` | |
| `url` | `/read/{slug}` |
| `excerpt` | Plain-text summary |
| `image` | Cover image URL; a neutral placeholder when the post has none |
| `has_image` | Whether the post has its own image (use it to choose a text-only card layout) |
| `date` | Publication date, already formatted in the site's date format |
| `published_at`, `updated_at` | ISO 8601 UTC (for `<time datetime>`) |
| `featured` | bool |
| `views` | View count (format with `|short_number`) |
| `author.name` | Author's display name (may be empty) |
| `tags` | List of `{name, slug, url}` |
| `meta_description` | Short description for meta tags |
| `content` | **Only on `post`:** the article HTML. Output with `{{ post.content|raw }}` |
| `reading_time` | **Only on `post`:** minutes, integer |

**Page** (`page`): `id`, `title`, `slug`, `url` (`/p/{slug}`), `meta_description`, `updated_at`, `content`
(HTML: output with `{{ page.content|raw }}`), `design` (true when the page was made in the page designer), `layout`.
In `page.twig`, when `page.design` is true print only `{{ page.content|raw }}`: no page title, no text-styling wrapper
(such as `.prose`). The design brings its own styles and layout, and may stretch sections to the full window width.
Designed pages may hold forms (`.pd-form`): they come with plain styles for their fields (`.pd-f`), button (`.pd-submit`) and
messages (`.pd-msg`), which a theme may restyle to match, for example in dark mode.

**Pagination** (`pagination`): `page`, `pages`, `total`, `previous` and `next` (URLs, or `null` at either end).
Search pagination has only `page`, `previous` and `next`.

**Functions and filters** (besides standard Twig, section 9):

| Name | Use |
|---|---|
| `asset('path')` | URL of a file in your theme |
| `url('/path')` | Absolute URL on this site |
| `setting('key', default)` | Read a site setting (rarely needed; prefer `site.*`) |
| `|excerpt(160)` | Plain-text excerpt of HTML, cut at a word |
| `|short_number` | 1234 → `1.2K` |
| `|date('M j, Y')` | Format a date (uses the site timezone) |

## 7. Runtime scripts (added automatically)

Penrook copies these into your theme's `runtime/` folder on install. Reference them with `asset()`; do not
include them in the `.penrook` file.

- **Cookie notice** — `runtime/cookies.js`. When `site.cookie_notice` is true, output an element with
  `id="cookies"` and the `hidden` attribute, containing a short message, a link to `/p/privacy-policy`, and a
  button with `onclick="cookiesNotification(true)"`. Load `{{ asset('runtime/cookies.js') }}` with `defer`.
  The script shows the element until the visitor dismisses it.
- **Infinite scroll** (optional, on `view-more-posts.twig`) — `runtime/load-more.js`. Give the element that holds
  the post cards `id="view-more-posts-root"` and `data-offset="{{ posts|length }}"`. It must contain only the cards,
  rendered the same way as in `home-recent-posts-container.twig`. An optional spinner element with
  `id="is-loading-more-posts"` and `style="display:none"` is shown while loading. Keep the normal pagination links
  for visitors without JavaScript.
- **Legacy video player** — `runtime/player.css` and `runtime/player.js`. Posts imported from the older
  Penrook 1.x can contain `<div class="video">` players. In `post.twig` and `page.twig`, load both files only
  when needed: `{% if 'class="video"' in post.content %}…{% endif %}` (use `page.content` in `page.twig`).
- **Icons:** use inline SVG only, never icon fonts (Font Awesome, Bootstrap Icons…) or emoji. The Default theme's
  `partials/icons.twig` is available to every theme: `{% import 'partials/icons.twig' as icons %}` then
  `{{ icons.icon('search') }}` (also `menu`, `close`, `user`, `play`, `pause`, `arrow-left`, `arrow-right`,
  `chevron-down`, `share`, `link`, `clock`, `eye`, `mail`, `rss` and social names such as `github`, `youtube`, `x`).

### App-style rendering (client mode)

A site owner can choose **App-style** rendering (Settings → Advanced). The first page comes from the server as usual;
after that, clicking a link on the site renders the next page **in the browser** with your theme's own templates
(Twig.js), and replaces `<body>`, the `<title>` and the meta/canonical/Open Graph tags without a reload. Write the
theme so it works in both modes:

- **Link with absolute paths**: `href="{{ post.url }}"` or `href="/read/{{ post.slug }}"`, never `href="read/…"`.
- **External scripts run once per visit.** A script loaded on an earlier page does not run again when the body is
  replaced, so do per-page set-up in a `penrook:load` listener (it fires after every page render, including the
  first) and handle clicks with one delegated listener on `document`:

  ```js
  document.addEventListener('click', function (e) {
      var toggle = e.target.closest('[data-menu-toggle]');
      if (toggle) { /* open the menu */ }
  });
  document.addEventListener('penrook:load', function () { /* set up widgets on the new page */ });
  ```

  Inline `<script>` blocks run again after each render; keep them small. The runtime scripts above already work
  this way.
- Links with `target`, `download`, `rel="external"` or `data-no-client`, and forms with `method="post"` or
  `data-no-client`, always load the normal way. While a page loads, `<html>` has the class `penrook-navigating`
  (you may style a progress indicator with it).

## 8. Features: what the site is used for

A site turns on one or more **features**: **Blog** (the posts, tags, featured posts and RSS described above) and
any of Recipes, Events, Jobs, Real estate, Podcast, Portfolio, Reviews, Travel, Restaurant menu, Courses,
Documentation, Changelog, Case studies, Campaigns, Magazine, News, Newsletter archive, Images, Downloads and more.
`site.features` lists the enabled ids and `site.blog` is true when the Blog is on. When the Blog is off there are no
post pages, `/trends`, tags or RSS: hide those links (`{% if site.blog %}`).

Every feature except Blog has **collections** of items (Downloads: `apps`, and `releases` that belong to an app). A
collection with an address gets two pages, rendered by your theme:

- **List** (`<route>`, e.g. `/recipes`): template `collection.templates.index` (the generic `feature-index.twig`
  unless the feature names its own, e.g. `downloads/index.twig`).
  Variables: `collection`, `feature`, `items`, `pagination` (same shape as for posts).
- **One item** (`<route>/{slug}`): template `collection.templates.item` (generic `feature-item.twig`, or e.g.
  `downloads/item.twig`). Variables: `collection`, `feature`, `item`, `children` (items that belong to this one,
  keyed by collection id, e.g. `children.releases`, newest first), `parent` (or null).

Also: `home.twig` gets `feature_sections` (a list of `{collection, items}` with the newest items of each feature, for
the home page), and `search.twig` gets `item_results` (matching items, each with `url` and `collection_labels`).

Shapes:

- `collection`: `id`, `full_id` (e.g. `recipes.recipes`), `labels.item` / `labels.items` (e.g. "Recipe" /
  "Recipes"), `description`, `route`, `counter` (label of the item counter, e.g. "Downloads", or null), `order`
  (`date` for date-ordered collections such as events: `items` are then the upcoming ones, soonest first, and
  `past_items` the most recent past ones), `display` (how the feature wants fields presented: `card` keys for list
  cards, `facts` keys for a strip at the top of the item page, `buttons` url keys shown as buttons, `player` media keys
  shown as a player), `fields`
  (definitions: `key`, `label`, `type`, `help`, `required`, plus `options` for select, `min`/`max` for number,
  `accept` (`image`, `video`, `audio`, `any`) for media and gallery).
- `item`: `id`, `title`, `slug`, `url` (null for items without their own page, such as releases), `excerpt`,
  `image`, `has_image`, `date`, `published_at`, `updated_at`, `counter`, `fields` (values by key), and `content`
  (HTML; only on the item page and for children).
- Field values by type: `text`, `textarea`, `url`, `select` → string; `number` → number; `bool` → true/false;
  `date` → `YYYY-MM-DD`; `datetime` → `YYYY-MM-DDTHH:MM` in the site's timezone; `media` → a file URL; `list` →
  list of strings; `gallery` → list of image URLs; `relation` → the id of another item. A value is missing when
  the author left it empty: guard with `{% if item.fields.price is defined %}` or use `|default`. With a key held in a
  variable, test `{% if key in item.fields|keys %}` (Twig.js treats `item.fields[key] is defined` as true).

Helpers in the Default theme you may include: `partials/item-fields.twig` (a details list built from
`collection.fields`, with classes `.pf-details`, `dt`, `dd`), `partials/item-card.twig` (a card for grids) and
`partials/pf-icons.twig`, `partials/pf-fields.twig` (macros `value(definition, value)` and `card(collection, item)`).
Its `feature-index.twig` and `feature-item.twig` show how to use `display`; `css/features.css` styles every `pf-` class.

The owner places feature sections in `header_links` / `footer_links`. Include templates only for the features you want the theme to style, and list
them in `theme.json` `features`; anything you leave out uses the Default theme's pages. Never assume a field exists.

Features enabled on this site:

{{FEATURES}}

## 9. Twig features you may use

Penrook will also run themes on a JavaScript engine (Twig.js), so stay inside this subset:

- **Tags:** `extends`, `block`, `include` (with `with {…}` and `only`), `import` / `from` with `macro`, `if` /
  `elseif` / `else`, `for` (with `else` and `loop.index`, `loop.first`, `loop.last`), `set` (including
  `{% set x %}…{% endset %}`), `spaceless`, `verbatim`.
- **Operators:** `== != < > <= >=`, `and or not`, `in`, `not in`, `~`, `+ - * / %`, `?:`, `??`,
  `a ? b : c`, ranges `1..5`, `is defined`, `is empty`, `is null`, `is odd` / `even`, `is iterable`.
- **Filters:** `default`, `escape` / `e`, `raw`, `length`, `lower`, `upper`, `capitalize`, `title`, `trim`
  (no arguments), `join`, `split`, `slice`, `first`, `last`, `keys`, `merge`, `replace`, `striptags`, `nl2br`,
  `url_encode`, `json_encode`, `number_format`, `abs`, `round`, `date`, `batch`, `reverse`, `sort` (no arguments),
  plus Penrook's `excerpt` and `short_number`.
- **Functions:** `range`, `cycle`, `min`, `max`, `random`, `date`, plus Penrook's `asset`, `url`, `setting`.

Do **not** use: arrow functions (`filter`, `map`, `reduce`, `sort` with `=>`), the `apply`, `with`, `embed`, `use`,
`sandbox`, `deprecated` or `cache` tags, `same as`, `constant()`, `source()`, `template_from_string()`,
`attribute()`, or `dump()`.

Output is escaped automatically. Use `|raw` **only** for `post.content` and `page.content`.

## 10. Content HTML to style

`post.content` and `page.content` are HTML from Penrook's Markdown editor. Wrap them in a container (the Default
theme uses `.prose`) and style everything that can appear:

- `h2`–`h4`, `p`, `a`, `strong`, `em`, `del`, `ul`, `ol`, `li`, `blockquote`, `hr`
- `img` (often wide: give it `max-width: 100%; height: auto`)
- `figure.media` containing a `<video controls>` or `<audio controls>` and a `figcaption`; also bare `video` / `audio`
- `div.embed` containing a YouTube or Vimeo `iframe` (make it responsive, 16:9)
- `pre > code` (code blocks) and inline `code`
- `table`, `thead`, `th`, `td` (can be wide: allow horizontal scrolling on small screens)
- task lists: `li` containing `<input type="checkbox" disabled>`
- footnotes: `sup` links and a `.footnotes` section at the end
- older imported posts may contain arbitrary inline HTML and `div.video` players (section 7)

## 11. Quality checklist

Before you reply, make sure that:

- [ ] The file starts with `PENROOK-THEME 1`, ends with `@@@ END @@@`, and includes `theme.json` with a sensible
      `features` list.
- [ ] Every template in section 4 exists, extends `base.twig` (except `home-recent-posts-container.twig`), and
      uses only documented variables.
- [ ] Every form matches section 5 exactly, including the newsletter spam-trap field.
- [ ] `<html lang="{{ site.language|default('en') }}">`, `<meta charset>`, viewport meta, `<title>{{ page_title|default(site.name) }}</title>`,
      description, canonical and Open Graph tags (guarded with `og is defined`), and
      `<link rel="alternate" type="application/rss+xml" href="/rss.xml">` (when `site.blog`).
- [ ] Main navigation: the `header_links` (first six, the rest under "More"; all of them in the mobile menu), and search; `aria-current="page"` on the current link. A mobile menu
      that works without breaking the layout (a small script in `js/` is fine).
- [ ] Footer: site name, the `footer_links`, social links, RSS link, newsletter form (when enabled), `© {{ site.year }}`, a link to
      `/login`.
- [ ] Post page: title, date (`<time datetime="{{ post.published_at }}">`), author, reading time, tags, cover image
      (when `post.has_image` and the image is not already in the content), content, previous/next
      links, related posts. A visible notice when `is_preview` is true.
- [ ] Home page works with the Blog off: shows `feature_sections`, hides post sections when `site.blog` is false.
- [ ] Lists handle no results (`{% else %}` in loops) and show pagination links when `pagination.previous` or
      `pagination.next` is set.
- [ ] Cookie notice (section 7) when `site.cookie_notice` is true.
- [ ] Responsive from 320 px to wide screens; readable line length (about 65–75 characters) for articles.
- [ ] Light and dark mode via `@media (prefers-color-scheme: dark)`, unless the design is intentionally one scheme.
- [ ] Accessible: visible focus styles, a "Skip to content" link, alt text (`alt=""` for decorative images),
      sufficient colour contrast, labels for form inputs.
- [ ] Fast: one CSS file, little or no JavaScript, `loading="lazy"` on images below the fold, system fonts or at
      most two web fonts. No trackers, ads or third-party scripts.

## 12. Example: the Default theme

This is the complete Default theme as a `.penrook` file (its `runtime/` folder is left out, see section 7).
Use it as a reference for structure and for correct use of every variable; do not copy its design unless asked.

```text
{{DEFAULT_THEME_BUNDLE}}```
