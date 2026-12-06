# Features

Besides posts and pages, a Penrook site can be used for more things. Each is a **feature** the owner turns on in the
installer or on the dashboard's *Features* page. A feature adds its own section to the dashboard and its own pages to the
site. Turning a feature off hides it and keeps its content; deleting the content is a separate, confirmed action, and the
content can be downloaded as JSON first.

| Feature | What it adds | Public pages |
|---|---|---|
| Downloads | Apps, games or files with releases per platform, changelogs, file size, SHA-256 checksum and download counts | `/downloads`, `/downloads/{app}` |

(Video, Music, Images and Streaming are being added.)

## How features work

- Each feature is defined in `shared/features/<id>.json`: its **collections** (for Downloads: apps and releases), their
  labels, fields (the same field types as site types, plus `relation` to link items, such as a release to its app), the
  public address and the template names.
- Items of every feature are stored in one table (`feature_items`); extra behaviour lives in the engine
  (`engines/php/src/Services/Features/`).
- Pages are rendered by the **theme**. A theme lists the features it supports in `theme.json` (`"features"`); the Default
  theme supports all of them, and is used for a feature's pages when the active theme does not support it.
- Templates receive `collection`, `feature` and either `items` + `pagination` (list) or `item` + `children` + `parent`
  (one item). Themes add `feature_links` to their menu.
- Data is also available in the [public API](api.md) (`/api/v1/items/...`). Plugins can add or change features with the
  `features` filter ([plugins](plugins.md)).
