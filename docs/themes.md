# Themes

A theme is one folder of Twig templates. It can cover posts and pages and any of the [features](features.md)
(Downloads, Video, Music, Images, Streaming). Templates a theme does not have fall back to the Default theme, which has
every template and is the best example to start from.

```text
themes/my-theme/
├── theme.json          name, version, author, description, screenshot, site_types, features
├── templates/          home, post, page, search, tag, featured-posts, view-more-posts,
│   ├── partials/       login, newsletters, 404, error
│   └── downloads/      feature pages, e.g. downloads/index.twig and downloads/item.twig
├── css/  js/  images/
└── runtime/            added automatically: cookie notice, infinite scroll, legacy video player
```

- `"features"` in theme.json lists the features the theme has templates for. Appearance warns when an enabled feature
  is not covered (its pages then use the Default theme's templates).
- **Template contract:** every template, variable, form and route is documented in the
  [theme kit](penrook-theme-kit.md) (the same file the AI theme builder in *Appearance* is made from).
- **Check a theme:** `php engines/php/bin/penrook theme:lint themes/my-theme`
- **Package it:** `php engines/php/bin/penrook theme:pack themes/my-theme my-theme.penrook`
- Keep templates within the Twig.js-compatible subset listed in the theme kit, so they also work with App-style rendering.
