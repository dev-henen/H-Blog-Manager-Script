# Designs (page designer)

Pages made in the dashboard's **Design** section are stored as a design: JSON in `pages.design`, with
`pages.layout` = `theme` (the theme's header, menu and footer around it) or `canvas` (the design is the whole page).
When a page is saved, the engine validates the design and renders it into `pages.content` (one `<style>` block followed
by the HTML), so the site serves stored HTML like any other page. The PHP reference is
`engines/php/src/Services/Design/` (`DesignSchema` validates, `DesignRenderer` renders); the dashboard renders the same
design in TypeScript (`shared/dashboard/src/design/render.ts`). **Both must give byte-identical output**:
`node tests/design-parity-test.ts` compares them.

## Format

```json
{ "version": 1, "root": { "id": "root", "type": "frame", "style": { "maxW": 1200, "gap": 48 }, "children": [ … ] } }
```

A node:

| Field | Types | Meaning |
|---|---|---|
| `id` | all | `[a-z0-9]{1,16}`, unique in the design; the root is `root` |
| `type` | all | `frame`, `text`, `image`, `button`, `video`, `divider`, `spacer`, `html`, `icon`, `form`, `component` |
| `name` | all | Layer name in the designer (up to 80 characters) |
| `style` | all | Desktop style (below) |
| `tablet`, `phone` | all | Style overrides for screens up to 1024px and up to 640px |
| `children` | frame | Child nodes |
| `tag` | frame, text | Frame: `div` (default), `section`, `header`, `footer`, `nav`, `aside`, `main`, `article`. Text: `p` (default), `h1`–`h6`, `div` |
| `bleed` | frame | A section directly in the root that spans the whole window in `theme` layout |
| `text` | text, button | Plain text; line breaks become `<br>` |
| `marks` | text | Formatting inside the text: up to 500 `{s, e, b?, i?, href?}`, a range `[s, e)` in characters (Unicode code points) that is bold, italic and/or a link (same rules as `href`; dropped when the whole text is a link). Ranges are clamped to the text; empty ones are dropped |
| `src`, `alt` | image | Image address (`http(s)://` or a site path) and alternative text |
| `icon`, `alt` | icon | A name from the icon set [design-icons.json](design-icons.json) (anything else is refused); `alt`, if given, labels it for screen readers |
| `url` | video | YouTube, Vimeo or Twitch page, or a video file (`.mp4 .webm .ogv .mov .m4v`) |
| `fields` | form | Up to 30 `{id, kind, label, required?, placeholder?, options?}`: `id` as a layer id, unique in the form (it is the field's `name`); `kind` `text` (default for anything else), `email`, `tel`, `textarea`, `select`, `checkbox`; `label` up to 120 characters; `placeholder` up to 160 (not for `select`, `checkbox`); `options` for `select`, up to 50 distinct non-empty choices |
| `submit`, `success`, `notify` | form | Button label (default `Send`), message shown after sending (default `Thank you. Your message has been sent.`), email the site's admins about each entry |
| `ref` | component | A linked section: the id of a saved section (`designs`, kind `section`) shown here as it is now |
| `href`, `newTab` | frame, text, image, button, icon | Link (`http(s)://`, `mailto:`, `tel:`, a site path or `#anchor`); links inside a linked frame are dropped |
| `html` | html | Raw HTML, only from users with the `unfiltered_html` capability (admins) |
| `locked`, `open` | all | Designer state (locked layer, expanded in the layers panel); not rendered |

At the top level, next to `root`, library layouts may carry `"layout": "theme"` or `"canvas"` (the page layout they are made for).

Style keys (anything else is rejected; numbers are clamped to the ranges):

| Key | Values | Applies to |
|---|---|---|
| `layout` | `col` (default), `row`, `grid`, `free` | frame |
| `gap`, `padding` | 0–400; `[top, right, bottom, left]` 0–800 | frame, form (padding also text, button) |
| `ax`, `ay` | `start`, `center`, `end`: horizontal and vertical alignment of the children | frame |
| `spread`, `wrap` | booleans: space between children; rows wrap | frame |
| `columns` | 1–12 (grid; default 3) | frame |
| `stack` | `never`, `tablet`, `phone` (default): where rows and free frames turn into a column | frame |
| `clip` | boolean: hide what overflows | all |
| `w`, `h` | `fill`, `hug`, or pixels 1–10000 | all |
| `minW`, `maxW`, `minH`, `maxH` | pixels | all |
| `x`, `y` | pixels (−10000–10000), in a free frame | all |
| `bg`, `borderC`, `color` | `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `transparent` | all / text, button, icon, form for `color` |
| `accent` | colour, as above | form: the send button's background |
| `bgImage`, `bgFit` | image address; `cover` (default), `contain` | all |
| `radius`, `borderW` | 0–999, 0–50 | all |
| `shadow` | `none`, `sm`, `md`, `lg` | all |
| `opacity` | 0–1 | all |
| `font` | `inherit`, `sans`, `serif`, `mono`, or a bundled font's id from [design-fonts.json](design-fonts.json) | text, button |
| `size`, `weight`, `lh`, `ls` | font size 6–240; 100–900; line height 0.5–4; letter spacing −10–40 | text, button (`size` also icon: its size in pixels) |
| `align`, `italic`, `upper`, `underline` | text alignment; booleans | text, button |
| `fit` | `cover` (default), `contain`, `fill` | image |
| `show` | boolean (default true): shown at this size | all |

Defaults: frame `{layout: col, w: fill, h: hug, gap: 0, ax: start, ay: start, stack: phone, columns: 3}`;
text, image, video, html `{w: fill, h: hug}` (image `fit: cover`); button `{w: hug, h: hug, padding: [12,22,12,22],
bg: #111111, color: #ffffff, radius: 8, weight: 600}`; divider `{w: fill, h: 1, bg: #e4e4e1}`; spacer `{w: fill, h: 40}`; icon `{w: hug, h: hug, size: 32}`; form `{w: fill, h: hug, gap: 16}`.

## Rendering

Before rendering, linked sections are drawn in: each `component` becomes a `frame` with the component's `id`, `style`,
`tablet` and `phone`, holding the saved section's root children, whose ids (and their children's) get `<component id>-`
in front, so a section used twice stays apart. A section that is missing, or that links back to a section being drawn,
gives an empty frame. The rest of rendering works on that tree. When a saved section is saved, every page that shows
it (directly or through another section) is rendered again; when it is deleted, each link to it, in pages and in other
saved designs, is first replaced by a frame holding a copy of its layers (with new ids).

The PHP renderer is the reference, line for line; in short:

- HTML: the root becomes `<div class="pd-root">`; every other node gets the class `pd-<id>`. Frames use their `tag`
  (or `<a class="pd-<id> pd-a">` when linked), text its `tag` (a link inside as `<a class="pd-link">`), images
  `<figure>` with an `<img loading="lazy" decoding="async">` (or `<a class="pd-a">` when linked), buttons `<a class="pd-a">`
  or `<span>`, videos a `<div>` with an `<iframe>` (embeds) or `<video controls>`, dividers `<hr>`, spacers an empty
  `<div aria-hidden="true">`, icons a `<span>` (or `<a class="pd-a">` when linked) holding `<svg class="pd-i" viewBox="0 0 24 24"
  fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">` with the icon's
  shapes (`role="img" aria-label` when it has `alt`, otherwise `aria-hidden="true"`); the icon rule sets `color` and
  `font-size` (the size). Forms are a `<form class="pd-<id> pd-form" id="pdf-<id>" method="post" action="/forms/<id>">`
  with, per field, `<div class="pd-f">` holding a `<label for="pdf-<id>-<field>">` (a required field's label ends in
  `<span class="pd-req" aria-hidden="true"> *</span>`) and the control (`<input type>`, `<textarea rows="5">`, or a
  `<select>` starting with `<option value="">Choose…</option>`); a checkbox is `<div class="pd-f pd-check">` with the input
  first and `value="yes"`. Then a hidden `<div class="pd-hp">` with the `_hp` field, `<button type="submit"
  class="pd-submit">`, and two messages, `<p class="pd-msg pd-ok" id="pdf-<id>-ok" role="status">` and
  `<p class="pd-msg pd-err" id="pdf-<id>-err" role="alert">`, shown by the base CSS when they are the URL's target. The form's
  rule is a flex column (`gap`), with `color` and `--pd-accent` (from `accent`). The exact markup is in the reference renderer. A text with marks is cut where any mark starts or ends; each piece is wrapped, outermost
  first, in `<a class="pd-link" href>` (the last covering mark with an address), `<strong>` (any covering bold mark)
  and `<em>` (any italic); between pieces, tags are closed from the first level that changes and opened again.
  Text is escaped (`& < > " '` → `&amp; &lt; &gt; &quot; &#39;`); nothing is indented.
- CSS: `@font-face` rules for the bundled fonts the design uses (in the order first used, looking at each layer's
  desktop, tablet and phone style; `src:url("/fonts/<file>") format("woff2")`, the font's weight range,
  `font-style:normal;font-display:swap`), a fixed base block, then one rule per node (`.pd-root` for the root, `.pd-root .pd-<id>.pd-<id>` otherwise, plus
  `>img` / `>:is(iframe,video)` for images and videos), then `@media (max-width:1024px){…}` and
  `@media (max-width:640px){…}` with only what changes at that size. A property the size above set but this size does
  not is reset (resets come first in the rule); a node hidden at a size gets only `display:none`.
- Frames: `free` → `position:relative; display:block`, children `position:absolute; left; top`; `grid` →
  `grid-template-columns: repeat(n, minmax(0,1fr))` (tablets at most 2 and phones 1 unless set for that size);
  otherwise flexbox, `ax`/`ay` mapped to `justify-content`/`align-items` by direction. A stacked free frame grows with
  its content and orders its children by `y`, then `x`.
- Sizes: `fill` in a row is `flex:1 1 0`, in a column `align-self:stretch`; fixed widths also get `max-width:100%`.

A bundled font's stack is `"<name>",` followed by the system stack of its kind. Engines serve the files from `/fonts`.

## Forms

`POST /forms/{id}` takes an entry for form layer `{id}` (inside a linked section, the id as drawn: `<component>-<form>`). The engine finds the published page whose design holds that form
and accepts only its fields: required ones must be filled in (a checkbox ticked), `email` must be an email address and a
`select` one of its options; text is trimmed and cut to 300 characters (5,000 for `textarea`). Requests from other
sites get 419, more than 10 entries an hour from one address 429, an unknown form 404. A filled-in `_hp` field (bots)
is answered as a success and not stored. Entries are stored in `form_submissions` (`data`: a JSON list of
`{label, value}`, checkboxes `Yes`/`No`), the `form.submitted` event runs, and with `notify` every admin gets an
email. The answer is a redirect to `/p/{slug}#pdf-{id}-ok` (or `#pdf-{id}-err` when a field is wrong); a request that
accepts JSON gets `{ok, message}` or `422 {error, errors: {field: message}}`. The dashboard lists entries under
Design, Form entries (`/dashboard/api/forms/entries`).

## Where it shows

- **`theme` layout:** the theme's `page.twig` renders, with `page.design` true. Themes print `page.content` as it is,
  without the page title or text-styling wrappers (see the theme kit).
- **`canvas` layout:** `shared/templates/page-canvas.twig` renders the whole page (title, meta, Open Graph, the site's
  custom head and footer code). App-style rendering does not apply; links to such pages load normally.
- Signed-in editors can preview a saved page, drafts included, at `/preview/page/{id}`.
