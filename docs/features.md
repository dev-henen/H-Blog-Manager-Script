# Features

A feature is something a site is used for: Blog, Recipes, Events, Jobs, Real estate, Podcast, Portfolio, Reviews,
Travel, Restaurant menu, Courses, Documentation, Changelog, Case studies, Campaigns, Magazine, News, Newsletter
archive, Images, Downloads, Video, Music and Live streaming. The owner picks one or more in the installer and
can change them on the dashboard's *Features* page. Each feature adds its own dashboard section, its own pages on the
site, starter pages (About, Contact and so on) and a link in the site menu. Turning a feature off hides it and keeps its
content; deleting the content is a separate, confirmed action, and the content can be downloaded as JSON first.

Images, Downloads, Video, Music and Live streaming have dedicated pages in the Default theme (galleries with a
full-screen viewer, download tables, video and audio players, HLS live streams with a live badge and replays); the other
features use its generic list and item pages for now.

The **Blog** feature is the classic posts system (posts, tags, featured posts, RSS, newsletter announcements). With
the Blog off, post pages, tags, the featured page and the RSS feed are not available and the home page shows the other
features.

## How features work

- Each feature is defined in `shared/features/<id>.json`: its **collections** (for Downloads: apps and releases), their
  labels, fields (text, number, date, choices, lists, media, galleries, and `relation` to link items, such as a release
  to its app), the public address, the template names and its starter pages.
- Items of every feature are stored in one table (`feature_items`); extra behaviour lives in the engine
  (`engines/php/src/Services/Features/`).
- Pages are rendered by the **theme**. A theme lists the features it supports in `theme.json` (`"features"`); the Default
  theme supports all of them, and is used for a feature's pages when the active theme does not support it.
- Templates receive `collection`, `feature` and either `items` + `pagination` (list) or `item` + `children` + `parent`
  (one item). Themes add `feature_links` to their menu.
- Data is also available in the [public API](api.md) (`/api/v1/items/...`). Plugins can add or change features with the
  `features` filter ([plugins](plugins.md)).
