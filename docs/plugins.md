# Plugins and hooks

A plugin is a folder in `plugins/` with a `plugin.json` and a `plugin.php` that returns a function receiving the
application. Enable plugins in *Appearance*.

```php
<?php // plugins/hello/plugin.php
return function (App\Core\Application $app): void {
    $app->hooks()->on('post.published', function (array $post) use ($app) {
        // For example: call a webhook, post to a chat, rebuild a static mirror.
    });
    $app->hooks()->filter('post.content', fn (string $html) => $html . '<p>Thanks for reading!</p>');
};
```

| Events (`on`) | Filters (`filter`) |
|---|---|
| `post.saved`, `post.published`, `post.deleted`, `page.saved`, `media.uploaded`, `subscriber.added`, `scheduler.tick`, `routes.register`, `twig.theme`, `twig.core`, `markdown.environment`, `feature_item.saved`, `feature_item.deleted` | `post.content`, `markdown.html`, `render.html`, `features`, `feature_item.content` |

The `features` filter receives the feature definitions (`shared/features/*.json`, keyed by id) and may add or change them.

## plugin.json and settings

```json
{
    "name": "Hello",
    "description": "Shown in Appearance, Plugins.",
    "version": "1.0.0",
    "author": "You",
    "settings": [
        { "key": "url", "label": "Webhook URL", "type": "url", "help": "Shown under the field." },
        { "key": "token", "label": "API token", "type": "secret" },
        { "key": "loud", "label": "Shout", "type": "bool", "default": false },
        { "key": "mode", "label": "Mode", "type": "select", "options": ["fast", "careful"], "default": "fast" }
    ]
}
```

When a plugin declares `settings`, Appearance shows a *Settings* button with a form for them. Field types: `text`, `url`,
`email`, `textarea`, `secret`, `bool` and `select` (with `options`); optional `help`, `default` and `max` (length).
Keys use lowercase letters, digits and `_`. Values are site settings named `plugin.<folder>.<key>`:

```php
$url = $app->setting('plugin.hello.url', '');
```

`secret` values are masked in the dashboard and left out of backups.

## Example: Webhook notify

`plugins/webhook-notify/` ships with Penrook. It sends a JSON `POST` to a URL when a post is published, a feature item is
published or saved while published, or someone subscribes (each event can be switched off). The body is
`{"event": "...", "site": {"name", "url"}, "data": {...}, "sent_at": "..."}`; the `X-Penrook-Event` header names the
event and, with a signing secret, `X-Penrook-Signature: sha256=<HMAC-SHA256 of the body>` lets the receiver check it.
Requests go out at the end of the request (after the page has been sent, on PHP-FPM) with a 5-second timeout; failures
are written to the PHP error log.

## Replacing a service or repository

A plugin can swap any class the application builds with `$app->get()`, for example a repository backed by another
database. The replacement must extend the original class and take the application in its constructor; bind it before
anything uses it.

```php
return function (App\Core\Application $app): void {
    $app->bind(App\Repositories\PostRepository::class, Acme\MongoPostRepository::class);
};
```

Plugins load after the settings have been read, so anything used before that (the settings repository, for example)
must be bound in `config/config.php` under `bindings` instead (see [configuration](configuration.md)).
