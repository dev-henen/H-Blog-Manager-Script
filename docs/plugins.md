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
