# Penrook Node.js engine (planned)

This folder will hold a second Penrook engine written in **TypeScript** for Node.js. It is not started yet; the PHP
engine in `engines/php/` is the only one that runs today.

## Goal

Serve the same site as the PHP engine from the same files and database: same themes, same dashboard, same URLs, same
content. A site should be able to switch engines without changing anything else.

## What it must follow

Everything an engine must match is written down in [shared/contract/](../../shared/contract/README.md):

- every route in `shared/contract/routes.json`, with the same access rules;
- the JSON shapes and errors in `shared/contract/API.md`;
- the theme variables and Twig rules in `shared/contract/THEME-CONTEXT.md` (themes are rendered with Twig.js, as the
  browser already does in App-style mode);
- the Markdown rules in `shared/contract/MARKDOWN.md`;
- the shared database schema in `shared/database/migrations/` (MySQL/MariaDB and PostgreSQL; MongoDB is planned).

It reuses what is already engine-neutral: `shared/dashboard` (compiled dashboard), `shared/client` (Twig.js renderer),
`shared/theme-runtime`, `shared/templates`, `shared/features` and `config/config.php` (JSON after the guard line).

## Not covered

PHP plugins (`plugins/*/plugin.php`) only run on the PHP engine. The Node engine will need its own plugin format.

Contributions are welcome once the PHP engine reaches its first release; see
[.github/CONTRIBUTING.md](../../.github/CONTRIBUTING.md).
