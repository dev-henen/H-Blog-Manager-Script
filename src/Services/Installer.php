<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\Database;
use App\Core\Migrator;
use App\Core\Request;
use App\Core\Response;

/**
 * Web installer shown until config/config.php exists.
 *
 * Steps: requirements check -> database + site + admin account -> done.
 * It also upgrades an existing H-Blog-Manager-Script 1.x database in place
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

        $values = [
            'db_host' => '127.0.0.1', 'db_port' => '3306', 'db_name' => '', 'db_user' => '', 'db_pass' => '',
            'site_name' => 'My Blog', 'site_description' => 'Thoughts, stories and ideas.',
            'admin_name' => '', 'admin_email' => '', 'admin_password' => '',
        ];
        $errors = [];

        if ($request->method === 'POST') {
            if (!$request->isSameOrigin()) {
                $errors['form'] = 'The request did not come from this page. Reload and try again.';
            }
            foreach ($values as $key => $default) {
                $values[$key] = $key === 'admin_password' || $key === 'db_pass'
                    ? (string) $request->input($key, '')
                    : $request->string($key, $default);
            }
            $errors += $this->validate($values);
            if ($errors === [] && $ready) {
                try {
                    $result = $this->install($values);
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
        ], $errors !== [] ? 422 : 200);
    }

    /** @return list<array{label:string,ok:bool,hint:string}> */
    public function requirements(): array
    {
        $writable = fn (string $p) => is_dir($this->app->path($p)) ? is_writable($this->app->path($p)) : is_writable($this->app->root);
        return [
            ['label' => 'PHP 8.1 or newer', 'ok' => PHP_VERSION_ID >= 80100, 'hint' => 'You have PHP ' . PHP_VERSION . '. Ask your host to switch to PHP 8.1+.'],
            ['label' => 'PDO MySQL extension', 'ok' => extension_loaded('pdo_mysql'), 'hint' => 'Enable the pdo_mysql extension.'],
            ['label' => 'Fileinfo extension', 'ok' => extension_loaded('fileinfo'), 'hint' => 'Enable the fileinfo extension (needed for uploads).'],
            ['label' => 'Mbstring extension', 'ok' => extension_loaded('mbstring') || function_exists('mb_substr'), 'hint' => 'Enable the mbstring extension.'],
            ['label' => 'Dependencies (vendor/) present', 'ok' => is_file($this->app->path('vendor/autoload.php')), 'hint' => 'Upload the full release zip, or run "composer install".'],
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
        $dbConfig = [
            'host' => $v['db_host'],
            'port' => (int) ($v['db_port'] ?: 3306),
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
        $hash = password_hash($v['admin_password'], PASSWORD_DEFAULT);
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
        ];
        if (!$upgraded || $current['site.name'] === \App\Repositories\SettingsRepository::DEFAULTS['site.name']) {
            $toSave['site.name'] = $v['site_name'];
            $toSave['site.description'] = $v['site_description'];
        }
        $settings->setMany($toSave);

        if (!$upgraded && (int) $db->value('SELECT COUNT(*) FROM pages') === 0) {
            $this->seedContent($v['site_name']);
        }

        $this->writeConfig($config);
        return ['upgraded' => $upgraded];
    }

    private function createDatabaseIfMissing(array $c): void
    {
        try {
            $pdo = new \PDO(
                sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $c['host'], $c['port']),
                $c['user'],
                $c['pass'],
                [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]
            );
            $pdo->exec('CREATE DATABASE IF NOT EXISTS `' . str_replace('`', '', $c['name']) . '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        } catch (\PDOException) {
            // Shared hosts often forbid CREATE DATABASE; the database must then already exist.
        }
    }

    private function seedContent(string $siteName): void
    {
        $pages = $this->app->get(\App\Repositories\PageRepository::class);
        $name = htmlspecialchars($siteName, ENT_QUOTES, 'UTF-8');
        $pages->create(['title' => 'About', 'slug' => 'about', 'is_system' => 1, 'menu_order' => 0,
            'content' => "<h2>About $name</h2><p>Tell your readers who you are and what this site is about. Edit this page in Dashboard &rarr; Pages.</p>"]);
        $pages->create(['title' => 'Contact', 'slug' => 'contact', 'is_system' => 1, 'menu_order' => 1,
            'content' => '<h2>Get in touch</h2><p>Add your email address or social links here.</p>']);
        $pages->create(['title' => 'Privacy Policy', 'slug' => 'privacy-policy', 'is_system' => 1, 'menu_order' => 2, 'show_in_menu' => 0,
            'content' => '<h2>Privacy Policy</h2><p>Describe what data you collect (for example newsletter emails) and how you use it.</p>']);

        $this->app->get(\App\Repositories\PostRepository::class)->create([
            'author_id' => (int) $this->app->db()->value('SELECT id FROM users ORDER BY id LIMIT 1'),
            'title' => 'Welcome to ' . $siteName,
            'slug' => 'welcome',
            'content' => '<p>This is your first post. Open the <a href="/dashboard">dashboard</a> to edit or delete it, then start writing.</p>'
                . '<h2>Things to try</h2><ul><li>Pick a theme in <strong>Appearance</strong>.</li><li>Upload images in <strong>Media</strong>.</li>'
                . '<li>Set up email in <strong>Settings &rarr; Email</strong> so newsletters work.</li></ul>',
            'status' => 'published',
            'published_at' => gmdate('Y-m-d H:i:s'),
            'notified_at' => gmdate('Y-m-d H:i:s'),
        ]);
    }

    private function writeConfig(array $config): void
    {
        $dir = $this->app->path('config');
        @mkdir($dir, 0775, true);
        $php = "<?php\n\n// Generated by the Penrook installer on " . gmdate('Y-m-d H:i') . " UTC.\n"
            . "// Keep this file private: it holds your database password and app key.\n\n"
            . 'return ' . var_export($config, true) . ";\n";
        $file = $dir . '/config.php';
        if (@file_put_contents($file, $php, LOCK_EX) === false) {
            throw new \RuntimeException('Could not write config/config.php. Make the config/ folder writable and try again.');
        }
        @chmod($file, 0640);
        if (function_exists('opcache_invalidate')) {
            @opcache_invalidate($file, true);
        }
    }

    private function pdoMessage(\PDOException $e): string
    {
        $msg = $e->getMessage();
        return match (true) {
            str_contains($msg, '1045') => 'wrong username or password.',
            str_contains($msg, '1049') => 'the database does not exist. Create it in your hosting panel first.',
            str_contains($msg, '2002') => 'cannot reach the database server. Check the host (often "localhost").',
            default => $msg,
        };
    }
}
