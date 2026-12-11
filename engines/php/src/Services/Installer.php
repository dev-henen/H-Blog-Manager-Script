<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\Database;
use App\Core\Migrator;
use App\Core\Request;
use App\Core\Response;
use App\Services\Features\FeatureManager;

/**
 * Web installer shown until config/config.php exists.
 *
 * Steps: requirements check -> database + site + admin account -> done.
 * It also upgrades an existing Penrook 1.x database in place
 * (the old tables are kept as legacy_* backups).
 */
final class Installer
{
    public function __construct(private readonly Application $app)
    {
    }

    public function handle(Request $request): Response
    {
        if ($request->path !== '/install') {
            return Response::redirect('/install');
        }
        $view = $this->app->view();
        $requirements = $this->requirements();
        $ready = !in_array(false, array_column($requirements, 'ok'), true);

        $values = self::DEFAULTS;
        $errors = [];
        $features = $this->app->get(FeatureManager::class)->all();
        $chosenFeatures = ['blog'];

        if ($request->method === 'POST') {
            // What the site is for (checkboxes named features[]), several at once.
            $chosenFeatures = array_values(array_intersect(
                array_map('strval', array_filter((array) $request->input('features', []), 'is_scalar')),
                array_keys($features)
            ));
            if ($chosenFeatures === []) {
                $errors['features'] = 'Choose at least one thing the site will do.';
            }
            if (!$request->isSameOrigin()) {
                $errors['form'] = 'The request did not come from this page. Reload and try again.';
            }
            foreach ($values as $key => $default) {
                $values[$key] = match (true) {
                    $key === 'admin_password' || $key === 'db_pass' => (string) $request->input($key, ''),
                    // Checkboxes: an unticked box is simply missing from the form.
                    in_array($key, self::CHECKBOXES, true) => $request->input($key) !== null ? '1' : '',
                    default => $request->string($key, $default),
                };
            }
            $errors += $this->validate($values);
            if ($errors === [] && $ready) {
                try {
                    $result = $this->install($values + ['features' => $chosenFeatures]);
                    return $view->renderCore('install.twig', [
                        'step' => 'done',
                        'upgraded' => $result['upgraded'],
                        'email' => $values['admin_email'],
                    ]);
                } catch (\Throwable $e) {
                    $this->app->report($e);
                    $errors['form'] = $e instanceof \PDOException
                        ? 'Could not connect to the database: ' . $this->pdoMessage($e)
                        : $e->getMessage();
                }
            }
        }
        unset($values['db_pass'], $values['admin_password']);

        return $view->renderCore('install.twig', [
            'step' => 'form',
            'requirements' => $requirements,
            'ready' => $ready,
            'values' => $values,
            'errors' => $errors,
            // Blog first, then the rest by name.
            'features' => array_values(array_map(fn ($f) => [
                'id' => $f['id'], 'name' => $f['name'], 'description' => $f['description'],
            ], array_merge(array_intersect_key($features, ['blog' => true]), array_diff_key($features, ['blog' => true])))),
            'chosen_features' => $chosenFeatures,
            'themes' => $this->themes(),
            'timezones' => \DateTimeZone::listIdentifiers(),
            'submitted' => $request->method === 'POST',
        ], $errors !== [] ? 422 : 200);
    }

    private const CHECKBOXES = ['newsletter', 'cookie_notice'];

    /** The installer's answers and their defaults (the web form and `penrook install` share them). */
    public const DEFAULTS = [
        'db_driver' => 'mysql', 'db_host' => '127.0.0.1', 'db_port' => '', 'db_name' => '', 'db_user' => '', 'db_pass' => '',
        'site_name' => 'My Blog', 'site_description' => 'Thoughts, stories and ideas.',
        'theme' => 'default',
        'render_mode' => 'server', 'timezone' => 'UTC', 'language' => 'en', 'posts_per_page' => '20',
        'newsletter' => '1', 'cookie_notice' => '1',
        'admin_name' => '', 'admin_email' => '', 'admin_password' => '',
    ];

    /**
     * Install without the web form (`penrook install`, used by the desktop server app): the same answers, defaults
     * and checks as the form. `features` is a list of feature ids (default: blog).
     *
     * @param array<string, mixed> $answers
     * @return array{ok: bool, errors?: array<string, string>, upgraded?: bool}
     */
    public function installWith(array $answers): array
    {
        if ($this->app->installed()) {
            return ['ok' => false, 'errors' => ['form' => 'Penrook is already installed here.']];
        }
        $values = self::DEFAULTS;
        foreach ($values as $key => $default) {
            if (array_key_exists($key, $answers) && is_scalar($answers[$key])) {
                $values[$key] = in_array($key, self::CHECKBOXES, true) ? ($answers[$key] && $answers[$key] !== '0' ? '1' : '') : trim((string) $answers[$key]);
            }
        }
        $all = $this->app->get(FeatureManager::class)->all();
        $features = array_values(array_intersect(array_map('strval', (array) ($answers['features'] ?? ['blog'])), array_keys($all)));
        $errors = $this->validate($values);
        if ($features === []) {
            $errors['features'] = 'Choose at least one thing the site will do.';
        }
        $requirements = $this->requirements();
        foreach ($requirements as $r) {
            if (!$r['ok']) {
                $errors['requirements'] = $r['label'] . ': ' . $r['hint'];
                break;
            }
        }
        if ($errors !== []) {
            return ['ok' => false, 'errors' => $errors];
        }
        try {
            $result = $this->install($values + ['features' => $features]);
        } catch (\PDOException $e) {
            return ['ok' => false, 'errors' => ['db' => 'Could not connect to the database: ' . $this->pdoMessage($e)]];
        }
        return ['ok' => true, 'upgraded' => $result['upgraded']];
    }

    /** @return list<array{label:string,ok:bool,hint:string}> */
    public function requirements(): array
    {
        $writable = fn (string $p) => is_dir($this->app->path($p)) ? is_writable($this->app->path($p)) : is_writable($this->app->root);
        return [
            ['label' => 'PHP 8.1 or newer', 'ok' => PHP_VERSION_ID >= 80100, 'hint' => 'You have PHP ' . PHP_VERSION . '. Ask your host to switch to PHP 8.1+.'],
            ['label' => 'Database driver (pdo_mysql or pdo_pgsql)', 'ok' => extension_loaded('pdo_mysql') || extension_loaded('pdo_pgsql'), 'hint' => 'Enable pdo_mysql (MySQL/MariaDB) or pdo_pgsql (PostgreSQL).'],
            ['label' => 'Fileinfo extension', 'ok' => extension_loaded('fileinfo'), 'hint' => 'Enable the fileinfo extension (needed for uploads).'],
            ['label' => 'Mbstring extension', 'ok' => extension_loaded('mbstring') || function_exists('mb_substr'), 'hint' => 'Enable the mbstring extension.'],
            ['label' => 'Dependencies (vendor/) present', 'ok' => is_file($this->app->path('engines/php/vendor/autoload.php')), 'hint' => 'Upload the full release zip, or run "composer install".'],
            ['label' => 'config/ folder writable', 'ok' => $writable('config'), 'hint' => 'Make config/ writable (chmod 775).'],
            ['label' => 'storage/ folder writable', 'ok' => $writable('storage'), 'hint' => 'Make storage/ writable (chmod 775).'],
            ['label' => 'uploads/ folder writable', 'ok' => $writable('uploads'), 'hint' => 'Make uploads/ writable (chmod 775).'],
            ['label' => 'Zip extension (themes & updates)', 'ok' => class_exists(\ZipArchive::class), 'hint' => 'Optional but recommended: enable the zip extension.', 'optional' => true],
        ];
    }

    /** @return array<string, string> */
    private function validate(array $v): array
    {
        $e = [];
        if (!in_array($v['db_driver'], ['mysql', 'pgsql'], true)) {
            $e['db_driver'] = 'Choose MySQL/MariaDB or PostgreSQL';
        } elseif (!extension_loaded($v['db_driver'] === 'pgsql' ? 'pdo_pgsql' : 'pdo_mysql')) {
            $e['db_driver'] = 'The PHP extension for this database (' . ($v['db_driver'] === 'pgsql' ? 'pdo_pgsql' : 'pdo_mysql') . ') is not enabled on this server';
        }
        if ($v['db_host'] === '') {
            $e['db_host'] = 'Required';
        }
        if (!preg_match('/^[A-Za-z0-9_$-]{1,64}$/', $v['db_name'])) {
            $e['db_name'] = 'Use letters, numbers, _ or - only';
        }
        if ($v['db_user'] === '') {
            $e['db_user'] = 'Required';
        }
        if ($v['site_name'] === '') {
            $e['site_name'] = 'Required';
        }
        if (!array_key_exists($v['theme'], $this->themes())) {
            $e['theme'] = 'Choose a theme';
        }
        if (!in_array($v['render_mode'], ['server', 'client', 'headless'], true)) {
            $e['render_mode'] = 'Choose how visitors see the site';
        }
        if (!in_array($v['timezone'], \DateTimeZone::listIdentifiers(), true)) {
            $e['timezone'] = 'Choose a time zone';
        }
        if (!preg_match('/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/', $v['language']) || strlen($v['language']) > 10) {
            $e['language'] = 'Use a language code such as en, fr or pt-BR';
        }
        if (!ctype_digit($v['posts_per_page']) || (int) $v['posts_per_page'] < 1 || (int) $v['posts_per_page'] > 100) {
            $e['posts_per_page'] = 'Enter a number from 1 to 100';
        }
        if ($v['admin_name'] === '') {
            $e['admin_name'] = 'Required';
        }
        if (!filter_var($v['admin_email'], FILTER_VALIDATE_EMAIL)) {
            $e['admin_email'] = 'Enter a valid email address';
        }
        if (($msg = Auth::validatePassword($v['admin_password'])) !== null) {
            $e['admin_password'] = $msg;
        }
        return $e;
    }

    /** @return array{upgraded:bool} */
    public function install(array $v): array
    {
        $driver = $v['db_driver'] === 'pgsql' ? 'pgsql' : 'mysql';
        $dbConfig = [
            'driver' => $driver,
            'host' => $v['db_host'],
            'port' => (int) ($v['db_port'] ?: ($driver === 'pgsql' ? 5432 : 3306)),
            'name' => $v['db_name'],
            'user' => $v['db_user'],
            'pass' => $v['db_pass'],
            'charset' => 'utf8mb4',
        ];
        $this->createDatabaseIfMissing($dbConfig);

        $config = [
            'db' => $dbConfig,
            'app' => [
                'key' => bin2hex(random_bytes(32)),
                'debug' => false,
                'installed_at' => gmdate('c'),
            ],
        ];
        $this->app->config = $config;
        $this->app->set(Database::class, new Database($dbConfig));
        $db = $this->app->db();
        $db->pdo(); // fail early on bad credentials

        $upgraded = $db->tableExists('posts') && $db->columnExists('posts', 'URI');
        foreach (['storage/cache', 'storage/logs', 'storage/sessions', 'storage/backups', 'storage/tmp', 'uploads'] as $dir) {
            @mkdir($this->app->path($dir), 0775, true);
        }
        $this->app->get(Migrator::class)->migrate();

        $users = $this->app->get(\App\Repositories\UserRepository::class);
        $existing = $users->findByEmail($v['admin_email']);
        $hash = password_hash($v['admin_password'], PASSWORD_BCRYPT);
        if ($existing) {
            $users->update((int) $existing['id'], ['name' => $v['admin_name'], 'password_hash' => $hash, 'role' => 'admin', 'status' => 'active']);
        } else {
            $users->create(['name' => $v['admin_name'], 'email' => $v['admin_email'], 'password_hash' => $hash, 'role' => 'admin', 'status' => 'active']);
        }

        $settings = $this->app->settings();
        $current = $settings->rebuild();
        $toSave = [
            'mail.from_address' => $current['mail.from_address'] ?: '',
            'updates.repo' => Updater::DEFAULT_REPO,
            'updates.mode' => 'manual',
            'site.render_mode' => $v['render_mode'],
            'site.timezone' => $v['timezone'],
            'site.language' => $v['language'],
            'site.posts_per_page' => (int) $v['posts_per_page'],
            'newsletter.enabled' => $v['newsletter'] === '1',
            'site.cookie_notice' => $v['cookie_notice'] === '1',
            'features.enabled' => array_values((array) ($v['features'] ?? [])),
        ];
        if (!$upgraded) {
            $toSave['theme.active'] = $v['theme'];
        }
        if (!$upgraded || $current['site.name'] === \App\Repositories\SettingsRepository::DEFAULTS['site.name']) {
            $toSave['site.name'] = $v['site_name'];
            $toSave['site.description'] = $v['site_description'];
        }
        $settings->setMany($toSave);

        if (!$upgraded && (int) $db->value('SELECT COUNT(*) FROM pages') === 0) {
            $this->seedContent($v['site_name'], array_values((array) ($v['features'] ?? [])));
        }

        $this->writeConfig($config);
        return ['upgraded' => $upgraded];
    }

    private function createDatabaseIfMissing(array $c): void
    {
        $name = preg_replace('/[^A-Za-z0-9_$-]/', '', (string) $c['name']);
        try {
            if ($c['driver'] === 'pgsql') {
                // Connect to the maintenance database to create the site database if needed.
                $pdo = new \PDO(sprintf('pgsql:host=%s;port=%d;dbname=postgres', $c['host'], $c['port']), $c['user'], $c['pass'], [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]);
                $exists = $pdo->prepare('SELECT 1 FROM pg_database WHERE datname = ?');
                $exists->execute([$name]);
                if (!$exists->fetchColumn()) {
                    $pdo->exec('CREATE DATABASE "' . $name . '" ENCODING \'UTF8\'');
                }
                return;
            }
            $pdo = new \PDO(
                sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $c['host'], $c['port']),
                $c['user'],
                $c['pass'],
                [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]
            );
            $pdo->exec('CREATE DATABASE IF NOT EXISTS `' . $name . '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        } catch (\PDOException) {
            // Shared hosts often forbid CREATE DATABASE; the database must then already exist.
        }
    }

    /** Installed themes for the picker: slug => name (read from disk; settings don't exist yet). @return array<string, string> */
    private function themes(): array
    {
        $out = [];
        foreach (glob($this->app->path('themes/*/templates'), GLOB_ONLYDIR) ?: [] as $dir) {
            $slug = basename(dirname($dir));
            $meta = json_decode((string) @file_get_contents(dirname($dir) . '/theme.json'), true);
            $out[$slug] = (string) ((is_array($meta) ? $meta['name'] ?? null : null) ?? ucfirst($slug));
        }
        uksort($out, fn ($a, $b) => [$a !== 'default', $a] <=> [$b !== 'default', $b]);
        return $out;
    }

    /** @param list<string> $featureIds */
    private function seedContent(string $siteName, array $featureIds): void
    {
        $md = $this->app->get(Markdown::class);
        $page = fn (string $text) => ['content_md' => $text, 'content' => $md->toHtml($text)];
        $pages = $this->app->get(\App\Repositories\PageRepository::class);
        // Starter pages come from the chosen features (About, Contact, Menu, Services…), each slug once.
        $manager = $this->app->get(FeatureManager::class);
        $order = 0;
        $seen = ['privacy-policy' => true];
        foreach ($featureIds as $id) {
            foreach ($manager->get($id)['pages'] ?? [] as $p) {
                if (!isset($seen[$p['slug']])) {
                    $seen[$p['slug']] = true;
                    $pages->create(['title' => $p['title'], 'slug' => $p['slug'], 'is_system' => 1, 'menu_order' => $order++] + $page($p['content']));
                }
            }
        }
        $pages->create(['title' => 'Privacy Policy', 'slug' => 'privacy-policy', 'is_system' => 1, 'menu_order' => $order, 'show_in_menu' => 0]
            + $page("## Privacy Policy\n\nDescribe what data you collect (for example newsletter emails) and how you use it."));

        if (!in_array('blog', $featureIds, true)) {
            return;
        }
        $this->app->get(\App\Repositories\PostRepository::class)->create([
            'author_id' => (int) $this->app->db()->value('SELECT id FROM users ORDER BY id LIMIT 1'),
            'title' => 'Welcome to ' . $siteName,
            'slug' => 'welcome',
            'status' => 'published',
            'published_at' => gmdate('Y-m-d H:i:s'),
            'notified_at' => gmdate('Y-m-d H:i:s'),
        ] + $page("This is your first post. Open the [dashboard](/dashboard) to edit or delete it, then start writing.\n\n"
            . "## Things to try\n\n- Pick a theme in **Appearance**.\n- Upload images in **Media**.\n"
            . "- Set up email in **Settings → Email** so newsletters work.\n- Write in Markdown: `**bold**`, `## headings`, lists, tables, and paste a YouTube link on its own line to embed it."));
    }

    private function writeConfig(array $config): void
    {
        if (!Application::writeConfig($this->app->path('config/config.php'), $config)) {
            throw new \RuntimeException('Could not write config/config.php. Make the config/ folder writable and try again.');
        }
    }

    private function pdoMessage(\PDOException $e): string
    {
        $msg = $e->getMessage();
        return match (true) {
            str_contains($msg, '1045'), str_contains($msg, 'password authentication failed') => 'wrong username or password.',
            str_contains($msg, '1049'), (bool) preg_match('/database ".*" does not exist/', $msg) => 'the database does not exist. Create it in your hosting panel first.',
            str_contains($msg, '2002'), str_contains($msg, 'could not connect'), str_contains($msg, 'Connection refused') => 'cannot reach the database server. Check the host and port.',
            str_contains($msg, 'could not find driver') => 'the PHP extension for this database is not enabled (pdo_mysql or pdo_pgsql).',
            default => $msg,
        };
    }
}
