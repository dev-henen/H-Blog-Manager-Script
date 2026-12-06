<?php

declare(strict_types=1);

use App\Core\Application;
use App\Core\Database;
use App\Support\Str;

/*
 * Copies data from H-Blog-Manager-Script 1.x (legacy_* tables, config.ini,
 * social_links.json) into the new schema. Old login sessions are NOT
 * imported: their cookies contained passwords, so everyone signs in again.
 */
return function (Database $db, Application $app): void {
    if ($db->driver() !== 'mysql') {
        return; // 1.x only ever ran on MySQL/MariaDB
    }
    if (!$db->tableExists('legacy_posts') || (int) $db->value('SELECT COUNT(*) FROM posts') > 0) {
        return;
    }
    $decode = fn (?string $s) => html_entity_decode((string) $s, ENT_QUOTES | ENT_HTML5, 'UTF-8');

    // Users: bcrypt hashes stay valid with password_verify().
    if ($db->tableExists('legacy_users')) {
        foreach ($db->all('SELECT * FROM legacy_users') as $u) {
            $db->run(
                'INSERT IGNORE INTO users (id, name, email, password_hash, role, status, avatar, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                [
                    (int) $u['ID'], $decode($u['FullName']) ?: 'Admin', strtolower((string) $u['Email']),
                    (string) $u['Password'], 'admin', $u['Status'] === 'disabled' ? 'disabled' : 'active',
                    null, $u['RegDate'] ?: gmdate('Y-m-d H:i:s'),
                ]
            );
        }
    }
    $authorId = $db->value('SELECT id FROM users ORDER BY id LIMIT 1');

    // Posts, views, featured flags and labels -> tags.
    $views = [];
    if ($db->tableExists('legacy_views')) {
        foreach ($db->all('SELECT PostID, SUM(NumberOfViews) AS v FROM legacy_views GROUP BY PostID') as $v) {
            $views[(int) $v['PostID']] = (int) $v['v'];
        }
    }
    $featured = [];
    if ($db->tableExists('legacy_feature_post')) {
        foreach ($db->all('SELECT PostID, FeaturedTime FROM legacy_feature_post') as $f) {
            $featured[(int) $f['PostID']] = $f['FeaturedTime'];
        }
    }
    $tagIds = [];
    foreach ($db->all('SELECT * FROM legacy_posts ORDER BY ID') as $p) {
        $id = (int) $p['ID'];
        $slug = Str::slug((string) $p['URI']) ?: 'post-' . $id;
        $image = (string) ($p['FeatureImage'] ?? '');
        if ($image === '' || str_contains($image, '/404.png')) {
            $image = null;
        }
        $db->run(
            'INSERT INTO posts (id, author_id, title, slug, content, image, status, featured, featured_at,
                                views, published_at, created_at, notified_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                $id, $authorId, $decode($p['Title']), $slug, (string) $p['Content'], $image,
                $p['Status'] === 'publish' ? 'published' : 'draft',
                isset($featured[$id]) ? 1 : 0, $featured[$id] ?? null,
                $views[$id] ?? 0, $p['PostTime'], $p['PostTime'], $p['PostTime'],
            ]
        );
        $labels = json_decode((string) $p['Labels'], true);
        foreach (is_array($labels) ? $labels : [] as $label) {
            $name = trim((string) $label);
            $tagSlug = Str::slug($name);
            if ($tagSlug === '') {
                continue;
            }
            if (!isset($tagIds[$tagSlug])) {
                $existing = $db->value('SELECT id FROM tags WHERE slug = ?', [$tagSlug]);
                $tagIds[$tagSlug] = $existing ? (int) $existing : $db->insert('tags', ['name' => mb_substr($name, 0, 60), 'slug' => $tagSlug]);
            }
            $db->run('INSERT IGNORE INTO post_tags (post_id, tag_id) VALUES (?, ?)', [$id, $tagIds[$tagSlug]]);
        }
    }

    // Pages: "default" privilege pages become protected system pages.
    if ($db->tableExists('legacy_pages')) {
        $order = 0;
        foreach ($db->all('SELECT * FROM legacy_pages ORDER BY ID') as $pg) {
            $db->run(
                'INSERT IGNORE INTO pages (id, title, slug, content, status, show_in_menu, menu_order, is_system, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [
                    (int) $pg['ID'], $decode($pg['Title']), Str::slug((string) $pg['URI']) ?: 'page-' . $pg['ID'],
                    (string) $pg['Content'], 'published', $pg['ShowInMenu'] === 'true' ? 1 : 0, $order++,
                    $pg['Privilege'] === 'default' ? 1 : 0, $pg['PageTime'],
                ]
            );
        }
    }

    // Media: read size/mime from disk when the file still exists.
    if ($db->tableExists('legacy_medias')) {
        $finfo = new finfo(FILEINFO_MIME_TYPE);
        foreach ($db->all('SELECT * FROM legacy_medias ORDER BY ID') as $m) {
            $path = basename((string) $m['URI']);
            $file = $app->path('uploads/' . $path);
            $exists = is_file($file);
            $dims = $exists && $m['MediaType'] === 'image' ? @getimagesize($file) : false;
            $db->run(
                'INSERT IGNORE INTO media (id, type, path, original_name, mime, size, width, height, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [
                    (int) $m['ID'], $m['MediaType'] === 'video' ? 'video' : 'image', $path, $path,
                    $exists ? (string) $finfo->file($file) : '', $exists ? (int) filesize($file) : 0,
                    $dims ? (int) $dims[0] : null, $dims ? (int) $dims[1] : null, $m['UploadDate'],
                ]
            );
        }
    }

    if ($db->tableExists('legacy_newsletters')) {
        foreach ($db->all('SELECT * FROM legacy_newsletters') as $n) {
            $db->run(
                'INSERT IGNORE INTO subscribers (email, token, status, created_at) VALUES (?, ?, ?, ?)',
                [strtolower((string) $n['Email']), bin2hex(random_bytes(16)), 'active', $n['SubscriptionDate']]
            );
        }
    }

    // Old flat-file settings.
    $settings = [];
    $ini = $app->path('config.ini');
    if (is_file($ini)) {
        $cfg = @parse_ini_file($ini) ?: [];
        if (!empty($cfg['application_name'])) {
            $settings['site.name'] = $cfg['application_name'];
        }
        if (!empty($cfg['application_description'])) {
            $settings['site.description'] = $cfg['application_description'];
        }
    }
    $socialFile = $app->path('social_links.json');
    if (is_file($socialFile)) {
        $links = json_decode((string) file_get_contents($socialFile), true);
        if (is_array($links)) {
            $settings['social.links'] = array_values(array_map(
                fn ($l) => ['name' => strtolower((string) ($l['name'] ?? '')), 'url' => (string) ($l['URL'] ?? '')],
                array_filter($links, 'is_array')
            ));
        }
    }
    foreach ($settings as $name => $value) {
        $db->run(
            'INSERT INTO settings (name, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)',
            [$name, json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)]
        );
    }
};
