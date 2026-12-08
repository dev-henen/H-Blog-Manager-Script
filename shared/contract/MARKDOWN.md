# Markdown rules

Every engine must turn the same Markdown into the same HTML. Markdown is converted when a post, page or feature item is
saved; the result is stored in the `content` column (see [README.md](README.md)). The PHP reference is
`engines/php/src/Services/Markdown.php` (league/commonmark) and `ContentSanitizer.php` (symfony/html-sanitizer).

## 1. Conversion

[CommonMark](https://spec.commonmark.org/) plus these GitHub-flavoured extensions:

- tables, task lists (`- [ ]`, `- [x]`), strikethrough (`~~text~~`), autolinks (bare `https://`, `www.` and email
  addresses become links), footnotes (`[^1]`, back-reference symbol `↑`).

Options:

- Raw HTML is **allowed** (1.x content and hand-written embeds rely on it), except these tags, which are escaped:
  `title`, `textarea`, `style`, `xmp`, `noembed`, `noframes`, `plaintext`.
- Unsafe links (`javascript:`, `vbscript:`, `file:`, and `data:` other than `data:image/png|gif|jpeg|webp`) are
  removed.
- Maximum nesting level: 50.

## 2. Penrook extras (applied to the HTML, in this order)

1. **Media players.** An image whose source ends in a media extension (an optional `?query` is kept) becomes a player:
   - `.mp3 .ogg .wav .m4a` → `<audio controls preload="metadata" src="…"></audio>`
   - `.mp4 .webm .ogv .mov` → `<video controls preload="metadata" playsinline src="…"></video>`
   - With alt text, the player is wrapped: `<figure class="media">PLAYER<figcaption>ALT</figcaption></figure>`.
2. **Video embeds.** A paragraph that holds only one URL (a bare URL or a single link) of a known video page becomes
   `<div class="embed"><iframe src="EMBED" title="Embedded video" loading="lazy" allow="accelerometer; encrypted-media;
   gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`. EMBED is:
   - YouTube (`youtube.com/watch?v=ID`, `/shorts/ID`, `/live/ID`, `/embed/ID`, `youtu.be/ID`, also `www.` and `m.`):
     `https://www.youtube-nocookie.com/embed/ID`
   - Vimeo (`vimeo.com/NUMBER`): `https://player.vimeo.com/video/NUMBER`
   - Twitch video (`twitch.tv/videos/NUMBER`): `https://player.twitch.tv/?video=NUMBER&parent=HOST`
   - Twitch channel (`twitch.tv/NAME`): `https://player.twitch.tv/?channel=NAME&parent=HOST`

   Other URLs are left as they are.
3. **Lazy images.** Every `<img` without a `loading` attribute gets `loading="lazy"` as its first attribute.

The PHP engine then applies the `markdown.html` plugin filter.

## 3. Sanitising

Users with the `unfiltered_html` capability (admins) keep the HTML as converted. For everyone else it is sanitised:

- Safe elements only (no `script`, `style`, `form` elements, event handler attributes and the like).
- Links may use `http`, `https`, `mailto`, `tel` or be relative; media sources `http`, `https` or relative.
- Also allowed: `video` (`src controls poster width height preload loop muted playsinline class`), `audio`
  (`src controls preload loop class`), `source` (`src type`), `figure` and `figcaption` (`class`), `iframe`
  (`src width height allow allowfullscreen frameborder title`).
- Attributes allowed on every element: `style`, `class`, `id`. Also: `target` and `rel` on `a`; `width` on `img td th
  table col`; `height` on `img`; `colspan` and `rowspan` on `td th`.
- Input is limited to 5,000,000 characters.
- After sanitising, an `iframe` is removed unless its host is `www.youtube.com`, `youtube.com`,
  `www.youtube-nocookie.com` or `player.vimeo.com`.

## 4. Derived values

- **Excerpt** (lists, `meta_description` fallback; a post's own `excerpt` wins when set): a space replaces each `<br>`
  and closing `p h1-h6 li div td tr` tag, `script`/`style` elements are dropped, the remaining tags are stripped,
  entities decoded and whitespace collapsed. Text longer than the limit is cut to the limit, then back to the last space
  if that space is past 60% of the limit; trailing ` ,.;:-` are trimmed and `…` appended. Limits: 200 characters for
  post and item lists, 160 for meta descriptions.
- **Reading time** (full posts): `max(1, ceil(words / 220))` minutes, counting words in the text without tags.

When a rule changes, change it here, in the PHP engine and in `tests/` together.
