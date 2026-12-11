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
| `type` | all | `frame`, `text`, `image`, `button`, `video`, `divider`, `spacer`, `html`, `icon` |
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
| `href`, `newTab` | frame, text, image, button, icon | Link (`http(s)://`, `mailto:`, `tel:`, a site path or `#anchor`); links inside a linked frame are dropped |
| `html` | html | Raw HTML, only from users with the `unfiltered_html` capability (admins) |
| `locked`, `open` | all | Designer state (locked layer, expanded in the layers panel); not rendered |

At the top level, next to `root`, library layouts may carry `"layout": "theme"` or `"canvas"` (the page layout they are made for).

Style keys (anything else is rejected; numbers are clamped to the ranges):

| Key | Values | Applies to |
|---|---|---|
| `layout` | `col` (default), `row`, `grid`, `free` | frame |
| `gap`, `padding` | 0–400; `[top, right, bottom, left]` 0–800 | frame (padding also text, button) |
| `ax`, `ay` | `start`, `center`, `end`: horizontal and vertical alignment of the children | frame |
| `spread`, `wrap` | booleans: space between children; rows wrap | frame |
| `columns` | 1–12 (grid; default 3) | frame |
| `stack` | `never`, `tablet`, `phone` (default): where rows and free frames turn into a column | frame |
| `clip` | boolean: hide what overflows | all |
| `w`, `h` | `fill`, `hug`, or pixels 1–10000 | all |
| `minW`, `maxW`, `minH`, `maxH` | pixels | all |
| `x`, `y` | pixels (−10000–10000), in a free frame | all |
| `bg`, `borderC`, `color` | `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, `transparent` | all / text, button, icon for `color` |
| `bgImage`, `bgFit` | image address; `cover` (default), `contain` | all |
| `radius`, `borderW` | 0–999, 0–50 | all |
| `shadow` | `none`, `sm`, `md`, `lg` | all |
| `opacity` | 0–1 | all |
| `font` | `inherit`, `sans`, `serif`, `mono` | text, button |
| `size`, `weight`, `lh`, `ls` | font size 6–240; 100–900; line height 0.5–4; letter spacing −10–40 | text, button (`size` also icon: its size in pixels) |
| `align`, `italic`, `upper`, `underline` | text alignment; booleans | text, button |
| `fit` | `cover` (default), `contain`, `fill` | image |
| `show` | boolean (default true): shown at this size | all |

Defaults: frame `{layout: col, w: fill, h: hug, gap: 0, ax: start, ay: start, stack: phone, columns: 3}`;
text, image, video, html `{w: fill, h: hug}` (image `fit: cover`); button `{w: hug, h: hug, padding: [12,22,12,22],
bg: #111111, color: #ffffff, radius: 8, weight: 600}`; divider `{w: fill, h: 1, bg: #e4e4e1}`; spacer `{w: fill, h: 40}`; icon `{w: hug, h: hug, size: 32}`.

## Rendering

The PHP renderer is the reference, line for line; in short:

- HTML: the root becomes `<div class="pd-root">`; every other node gets the class `pd-<id>`. Frames use their `tag`
  (or `<a class="pd-<id> pd-a">` when linked), text its `tag` (a link inside as `<a class="pd-link">`), images
  `<figure>` with an `<img loading="lazy" decoding="async">` (or `<a class="pd-a">` when linked), buttons `<a class="pd-a">`
  or `<span>`, videos a `<div>` with an `<iframe>` (embeds) or `<video controls>`, dividers `<hr>`, spacers an empty
  `<div aria-hidden="true">`, icons a `<span>` (or `<a class="pd-a">` when linked) holding `<svg class="pd-i" viewBox="0 0 24 24"
  fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">` with the icon's
  shapes (`role="img" aria-label` when it has `alt`, otherwise `aria-hidden="true"`); the icon rule sets `color` and
  `font-size` (the size). A text with marks is cut where any mark starts or ends; each piece is wrapped, outermost
  first, in `<a class="pd-link" href>` (the last covering mark with an address), `<strong>` (any covering bold mark)
  and `<em>` (any italic); between pieces, tags are closed from the first level that changes and opened again.
  Text is escaped (`& < > " '` → `&amp; &lt; &gt; &quot; &#39;`); nothing is indented.
- CSS: a fixed base block, then one rule per node (`.pd-root` for the root, `.pd-root .pd-<id>.pd-<id>` otherwise, plus
  `>img` / `>:is(iframe,video)` for images and videos), then `@media (max-width:1024px){…}` and
  `@media (max-width:640px){…}` with only what changes at that size. A property the size above set but this size does
  not is reset (resets come first in the rule); a node hidden at a size gets only `display:none`.
- Frames: `free` → `position:relative; display:block`, children `position:absolute; left; top`; `grid` →
  `grid-template-columns: repeat(n, minmax(0,1fr))` (tablets at most 2 and phones 1 unless set for that size);
  otherwise flexbox, `ax`/`ay` mapped to `justify-content`/`align-items` by direction. A stacked free frame grows with
  its content and orders its children by `y`, then `x`.
- Sizes: `fill` in a row is `flex:1 1 0`, in a column `align-self:stretch`; fixed widths also get `max-width:100%`.

## Where it shows

- **`theme` layout:** the theme's `page.twig` renders, with `page.design` true. Themes print `page.content` as it is,
  without the page title or text-styling wrappers (see the theme kit).
- **`canvas` layout:** `shared/templates/page-canvas.twig` renders the whole page (title, meta, Open Graph, the site's
  custom head and footer code). App-style rendering does not apply; links to such pages load normally.
- Signed-in editors can preview a saved page, drafts included, at `/preview/page/{id}`.
