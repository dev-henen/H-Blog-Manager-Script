# Command line

```text
php engines/php/bin/penrook <command>

  serve [host:port]                 Run the local dev server (default 127.0.0.1:8000)
  install --answers <file.json>     Install without a browser (or the JSON on standard input)
  migrate                           Apply database migrations
  cron                              Run background jobs (add to crontab every 5 min)
  cache:clear                       Clear page cache and compiled templates
  cache:warm                        Pre-render the home page, feed, menu pages and newest posts
  db:optimize                       Reclaim space and refresh database statistics
  user:create <email> [name] [role] Create a user with a temporary password
  user:password <email> [password]  Reset a user's password (signs them out everywhere)
  theme:convert <dir> <slug> [name] Convert a 1.x .tpl theme folder into themes/<slug>
  theme:pack <dir> [file]           Bundle a theme folder into a .penrook file
  theme:lint <dir>                  Check that a theme's templates compile
  update:check | update:install     Check for / install a release from GitHub
  contract:routes [--check]         Write (or check) shared/contract/routes.json
  version                           Show the installed version
```

## Installing without a browser

`penrook install` takes the web installer's answers as JSON and prints `{"ok":true}`, or `{"ok":false,"errors":{...}}`
with exit code 1. Answers left out get the installer's defaults; `features` is a list of feature ids (default `["blog"]`).

```json
{
  "db_driver": "pgsql", "db_host": "127.0.0.1", "db_port": "5432", "db_name": "mysite", "db_user": "mysite", "db_pass": "…",
  "site_name": "My site", "site_description": "", "theme": "default", "render_mode": "server", "timezone": "UTC",
  "language": "en", "posts_per_page": "20", "newsletter": true, "cookie_notice": true,
  "admin_name": "Alex", "admin_email": "alex@example.com", "admin_password": "…", "features": ["blog", "events"]
}
```
