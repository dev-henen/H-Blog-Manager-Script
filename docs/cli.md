# Command line

```text
php engines/php/bin/penrook <command>

  serve [host:port]                 Run the local dev server (default 127.0.0.1:8000)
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
