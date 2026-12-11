# Contributing to Penrook

Thanks for helping. This guide covers setting up a development copy, how the code is organised, and what a good
pull request looks like.

## Ways to help

- **Report a bug:** open an issue with what you did, what you expected, what happened, and your PHP version, database and
  browser. Screenshots or the error from `storage/logs/` help a lot.
- **Suggest a feature:** open an issue describing the problem it solves before writing code, so we can agree on the approach.
- **Build a theme:** themes are one folder of Twig templates; see [docs/themes.md](../docs/themes.md) and the
  [theme kit](../docs/penrook-theme-kit.md).
- **Improve the docs** in [docs/](../docs/).

## Development setup

You need PHP 8.1+ (with `pdo_mysql` or `pdo_pgsql`, `mbstring`, `fileinfo`; `gd` and `zip` recommended), Composer,
Node.js 22.18+ (only for TypeScript and the browser tests) and either MySQL/MariaDB or PostgreSQL. Docker is optional and
gives you every test service in one command.

```bash
git clone https://github.com/dev-henen/penrook.git
cd penrook
(cd engines/php && composer install)
npm install                                      # TypeScript compiler and test tooling
docker compose -f docker/compose.test.yml up -d  # optional: PostgreSQL, MariaDB, Redis, S3, Azure test services
php engines/php/bin/penrook serve                # http://127.0.0.1:8000, then follow the installer
```

Test service addresses and credentials are listed in [docs/development.md](../docs/development.md).

## How the code is organised

- `engines/php/` is the PHP engine (`App\` namespace in `src/`, CLI in `bin/penrook`).
- `shared/` is engine-neutral and used by every engine: SQL migrations for MySQL and PostgreSQL, core templates, the
  dashboard, the theme runtime, the client renderer and the feature definitions. A future Node.js engine will use the same files.
- `themes/` holds the bundled themes. The Default theme has every template and is the reference for theme authors.
- Full layout: [docs/development.md](../docs/development.md#project-layout).

## Rules of the codebase

- **TypeScript only** for browser code in `shared/`: edit the `.ts` files under `src/`, never the compiled `.js`. Run
  `npm run build:ts` (or `npm run watch:ts`) and commit both the source and the output. `npm run check:ts` fails if they differ.
- **Both databases:** every schema change needs a migration in `shared/database/migrations/mysql/` and `.../pgsql/`.
- **No emojis or Unicode symbols as icons** anywhere (code, templates, UI text): use SVG icons (`shared/dashboard/src/icons.ts`
  in the dashboard, `partials/icons.twig` in themes).
- **Themes stay Twig.js-compatible** (the subset in the theme kit), so they also work with App-style rendering.
- Keep the theme contract in [docs/penrook-theme-kit.md](../docs/penrook-theme-kit.md) in sync when you change what
  templates receive.
- Keep the engine contract in [shared/contract/](../shared/contract/README.md) in sync (JSON shapes, Markdown rules,
  shared state). After changing routes, run `php engines/php/bin/penrook contract:routes`; `--check` fails when the
  route list is stale.
- Match the style of the surrounding code; PHP files use `declare(strict_types=1)`.

## Tests

Run the tests that cover your change:

| Command | Covers |
|---|---|
| `bash tests/api-test.sh` | Dashboard API end to end (env `B`, `EMAIL`, `PW`; needs `php` on PATH) |
| `node tests/ui-test.ts` | Every dashboard screen in headless Chrome, failing on console, page or network errors |
| `node tests/client-render-test.ts` | App-style rendering produces the same HTML as the server, for every theme |
| `node tests/client-nav-test.ts` | Navigating a site in App-style mode in headless Chrome |
| `node tests/workspace-test.ts` | Dashboard tabs (editing in tabs), windows, right-click menus, palette and resizing in headless Chrome |
| `node tests/design-test.ts` | The page designer: layers, dragging, resizing, snapping, overrides, saving, sections, layouts |
| `php tests/storage-mock-test.php` | Cloudinary and Bunny Storage drivers against a local mock of their APIs |
| `php engines/php/bin/penrook theme:lint themes/<name>` | A theme's templates compile |

The browser tests need `puppeteer-core` (point the `PUPPETEER` env var at its folder) and Chrome (`CHROME`).
Changes to the database layer should be tried on both MySQL/MariaDB and PostgreSQL.

## Pull requests

1. Branch from `penrook-v2` (the 2.0 development branch).
2. Keep each pull request focused on one change.
3. Run `npm run check:ts` and the relevant tests.
4. Describe what changed, why, and how you tested it. Add screenshots for visible changes.
5. Update the docs when behaviour, settings or the theme contract change, and note user-visible changes in
   [CHANGELOG.md](../CHANGELOG.md).

## Releasing (maintainers)

1. Set `Application::VERSION` in `engines/php/src/Core/Application.php` and add the version to `CHANGELOG.md`.
2. Commit, then push a tag with the same version: `git tag v2.0.1 && git push origin v2.0.1`.
3. The [release workflow](workflows/release.yml) checks that the tag matches the code version, builds
   `penrook-<version>.zip` (tracked files minus the `export-ignore` paths in `.gitattributes`, plus
   `engines/php/vendor`), and attaches it and `penrook-install.php` to the GitHub release. Sites' updaters and the
   one-file installer download that zip; GitHub publishes its SHA-256, which both verify.

## License

By contributing you agree that your contribution is distributed under the project's [LICENSE](../LICENSE).
