# Installing Penrook

## Requirements

- **PHP 8.1 or newer** with `pdo_mysql` or `pdo_pgsql`, `mbstring` and `fileinfo`
- **MySQL/MariaDB or PostgreSQL** (tested with MariaDB 10.4 and PostgreSQL 16)
- **Optional:** `zip` (theme packages and updates), `gd` or `imagick` (image optimisation), `curl` (cloud storage),
  `redis` (faster Redis client; a pure-PHP client is bundled), a Redis server for caching

Shared hosting is fine. Without a real cron job, background work (scheduled posts, newsletters, update checks) runs while
people use the site.

## Steps

1. **Get the code**, in one of three ways:

   - **One-file installer (easiest):** download `penrook-install.php` from the
     [latest release](https://github.com/dev-henen/penrook/releases/latest), upload it to an empty folder on your server
     and open it in a browser (for example `https://example.com/penrook-install.php`). It checks the server, downloads
     the release package, verifies its checksum, unpacks it, deletes itself and opens the setup. It needs the PHP `zip`,
     `openssl` and `curl` extensions (or `allow_url_fopen`) and a folder PHP can write to.
   - **Release package:** download `penrook-<version>.zip` from the same page, unzip it and upload the contents of its
     `penrook/` folder. It already includes everything Penrook needs (no Composer).
   - **From source:**

     ```bash
     git clone https://github.com/dev-henen/penrook.git
     cd penrook/engines/php && composer install --no-dev && cd ../..
     ```

2. **Point your web server** at the project folder and make `config/`, `storage/` and `uploads/` writable by PHP.

   - **Apache:** the included `.htaccess` files route requests and keep private folders private (`mod_rewrite` needed).
   - **Nginx:** an example server block (adjust paths and the PHP-FPM socket):

     ```nginx
     server {
         listen 80;
         server_name example.com;
         root /var/www/penrook;
         index index.php;

         # Private folders and source files are never served.
         location ~ ^/(config|engines|shared|storage|docs|node_modules)(/|$) { return 403; }
         location ~ \.(twig|tpl|lock|sql|ini|env|md|penrook)$ { return 403; }
         # Uploaded files are data, never code.
         location ~ ^/uploads/.*\.(php\d?|phtml|phar)$ { return 403; }

         location / { try_files $uri /index.php$is_args$args; }

         location = /index.php {
             include fastcgi_params;
             fastcgi_param SCRIPT_FILENAME $document_root/index.php;
             fastcgi_pass unix:/run/php/php8.3-fpm.sock;
         }
     }
     ```

3. **Open the site in a browser.** The installer checks the server and asks for the database, what the site is for
   (the features: blog, recipes, events, downloads and so on), a starting theme, a few settings (how pages are rendered, time zone, language, posts per page,
   newsletter, cookie notice) and your admin account, then creates everything.

4. **Optional:** add a cron job for exact timing of scheduled posts and newsletters (the URL is shown in
   *Settings, Advanced*), or run `php engines/php/bin/penrook cron` every 5 minutes.

## Upgrading from H-Blog-Manager-Script 1.x

Install Penrook with the **same database**. The installer detects the 1.x tables, imports posts, pages, media, tags and
subscribers, and keeps the old tables as `legacy_*` backups. 1.x themes can be installed from *Appearance* and are converted
automatically. Copy your old uploaded files into the new `uploads/` folder.

See also: [configuration](configuration.md).
