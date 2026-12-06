<?php

declare(strict_types=1);

use App\Core\Application;
use App\Core\Database;

/*
 * Site types became features (what the site is used for, several at once).
 * Keep sites working: Blog stays on, and the old site type turns on the
 * matching feature. The old setting is removed. (The site-type fields stored
 * on posts are dropped by the next migration.)
 */
return function (Database $db, Application $app): void {
    if (!$db->tableExists('settings')) {
        return;
    }
    $map = [
        'business' => 'case-studies', 'changelog' => 'changelog', 'courses' => 'courses', 'docs' => 'docs',
        'events' => 'events', 'jobs' => 'jobs', 'magazine' => 'magazine', 'news' => 'news',
        'newsletter' => 'newsletter-archive', 'nonprofit' => 'campaigns', 'photography' => 'images',
        'podcast' => 'podcast', 'portfolio' => 'portfolio', 'real-estate' => 'real-estate', 'recipes' => 'recipes',
        'restaurant' => 'restaurant-menu', 'reviews' => 'reviews', 'travel' => 'travel',
    ];
    $get = function (string $name) use ($db): mixed {
        $raw = $db->value('SELECT value FROM settings WHERE name = ?', [$name]);
        return $raw === null || $raw === false ? null : json_decode((string) $raw, true);
    };
    $enabled = $get('features.enabled');
    $enabled = is_array($enabled) ? array_values(array_map('strval', $enabled)) : [];
    if (!in_array('blog', $enabled, true)) {
        array_unshift($enabled, 'blog');
    }
    $type = $get('site.type');
    if (is_string($type) && isset($map[$type]) && !in_array($map[$type], $enabled, true)) {
        $enabled[] = $map[$type];
    }
    $json = json_encode($enabled);
    if ($db->value('SELECT COUNT(*) FROM settings WHERE name = ?', ['features.enabled'])) {
        $db->run('UPDATE settings SET value = ? WHERE name = ?', [$json, 'features.enabled']);
    } else {
        $db->run('INSERT INTO settings (name, value) VALUES (?, ?)', ['features.enabled', $json]);
    }
    $db->run('DELETE FROM settings WHERE name = ?', ['site.type']);
    @unlink($app->path('storage/cache/settings.php'));
};
