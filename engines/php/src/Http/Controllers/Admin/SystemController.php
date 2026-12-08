<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\Application;
use App\Core\HttpException;
use App\Core\Migrator;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\ActivityRepository;
use App\Repositories\StatsRepository;
use App\Services\Backup;
use App\Services\CacheWarmer;
use App\Services\Maintenance;
use App\Services\Mailer;
use App\Services\Scheduler;
use App\Services\Updater;

/** Tools, system information, activity log and updates. */
final class SystemController extends AdminController
{
    public function info(): Response
    {
        $this->authorize('use_tools');
        $root = $this->app->root;
        $free = function_exists('disk_free_space') ? @disk_free_space($root) : false;
        $total = function_exists('disk_total_space') ? @disk_total_space($root) : false;
        return $this->ok([
            'app' => ['name' => 'Penrook', 'version' => Application::VERSION],
            'php' => [
                'version' => PHP_VERSION,
                'memory_limit' => ini_get('memory_limit'),
                'upload_max_filesize' => ini_get('upload_max_filesize'),
                'post_max_size' => ini_get('post_max_size'),
                'max_execution_time' => ini_get('max_execution_time'),
                'opcache' => function_exists('opcache_get_status') && (bool) @opcache_get_status(false),
                'extensions' => array_values(array_filter(['pdo_mysql', 'mbstring', 'fileinfo', 'zip', 'curl', 'openssl', 'intl', 'gd'], 'extension_loaded')),
            ],
            'database' => [
                'driver' => $this->app->db()->driver(),
                'server' => (string) $this->app->db()->value($this->app->db()->dialect()->versionSql()),
                'size' => $this->app->get(StatsRepository::class)->databaseSize(),
                'pending_migrations' => $this->app->get(Migrator::class)->pending(),
            ],
            'disk' => ['free' => $free === false ? null : (int) $free, 'total' => $total === false ? null : (int) $total],
            'mail_queue' => $this->app->get(Mailer::class)->queueCounts(),
            'cron' => [
                'fpm' => function_exists('fastcgi_finish_request'),
                'last_run' => is_file($this->app->path('storage/cache/scheduler.lock')) ? (int) filemtime($this->app->path('storage/cache/scheduler.lock')) : null,
            ],
        ]);
    }

    public function clearCache(): Response
    {
        $this->authorize('use_tools');
        $this->app->cache()->flush();
        $n = $this->app->cache()->clear();
        $this->app->view()->clearCompiled();
        $this->app->settings()->rebuild();
        $this->app->get(ActivityRepository::class)->log('tools.clear_cache');
        return $this->ok(['message' => "Cache cleared ($n entries)"]);
    }

    public function cache(): Response
    {
        $this->authorize('use_tools');
        return $this->ok($this->app->get(Maintenance::class)->cacheStatus());
    }

    public function configureCache(Request $request): Response
    {
        $this->authorize('manage_settings');
        $message = $this->app->get(Maintenance::class)->configureCache($request->json());
        return $this->ok(['message' => $message] + $this->app->get(Maintenance::class)->cacheStatus());
    }

    public function warmCache(): Response
    {
        $this->authorize('use_tools');
        $r = $this->app->get(CacheWarmer::class)->warm(20.0);
        return $this->ok($r + ['message' => "Pre-rendered {$r['warmed']} page(s) in {$r['seconds']}s"]);
    }

    public function optimizeDatabase(): Response
    {
        $this->authorize('use_tools');
        return $this->ok($this->app->get(Maintenance::class)->optimizeDatabase());
    }

    public function runScheduler(): Response
    {
        $this->authorize('use_tools');
        $summary = $this->app->get(Scheduler::class)->tick(true);
        return $this->ok(['summary' => $summary, 'message' => 'Background jobs ran']);
    }

    public function migrate(): Response
    {
        $this->authorize('use_tools');
        $ran = $this->app->get(Migrator::class)->migrate();
        $this->app->get(\App\Services\ThemeManager::class)->refreshRuntimes();
        return $this->ok(['ran' => $ran, 'message' => $ran ? count($ran) . ' migration(s) applied' : 'Database is up to date']);
    }

    public function exportBackup(): Response
    {
        $this->authorize('use_tools');
        return Response::download(
            $this->app->get(Backup::class)->export(),
            'penrook-backup-' . gmdate('Y-m-d-His') . '.json',
            'application/json'
        );
    }

    public function importBackup(Request $request): Response
    {
        $this->authorize('use_tools');
        $file = $request->file('backup');
        if ($file === null || ($file['error'] ?? 1) !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'])) {
            throw HttpException::badRequest('Choose a backup .json file.');
        }
        if (!$request->bool('confirm')) {
            throw HttpException::badRequest('Confirm that you want to replace all content.');
        }
        $counts = $this->app->get(Backup::class)->import((string) file_get_contents($file['tmp_name']));
        return $this->ok(['counts' => $counts, 'message' => 'Backup restored. You may need to log in again.']);
    }

    public function downloadUploads(): Response
    {
        $this->authorize('use_tools');
        $file = $this->app->get(Backup::class)->zipUploads();
        return Response::file($file, 'application/zip', 0)
            ->header('Content-Disposition', 'attachment; filename="penrook-uploads-' . gmdate('Y-m-d') . '.zip"')
            ->header('Cache-Control', 'no-store');
    }

    public function activity(Request $request): Response
    {
        $this->authorize('view_activity');
        return $this->ok($this->app->get(ActivityRepository::class)->paginate($this->page($request), 50));
    }

    public function updates(): Response
    {
        $this->authorize('manage_updates');
        return $this->ok($this->app->get(Updater::class)->status());
    }

    public function checkUpdates(): Response
    {
        $this->authorize('manage_updates');
        try {
            $status = $this->app->get(Updater::class)->check();
        } catch (\RuntimeException $e) {
            throw HttpException::badRequest('Could not check for updates: ' . $e->getMessage());
        }
        return $this->ok($status + ['message' => $status['available'] ? 'Version ' . $status['latest']['version'] . ' is available' : 'You are up to date']);
    }

    public function installUpdate(): Response
    {
        $this->authorize('manage_updates');
        $result = $this->app->get(Updater::class)->install();
        return $this->ok($result + ['message' => "Updated to {$result['to']}. Reloading…"]);
    }

    public function rollback(Request $request): Response
    {
        $this->authorize('manage_updates');
        $this->app->get(Updater::class)->rollback($request->string('backup'));
        return $this->ok(['message' => 'Previous version restored. Reloading…']);
    }
}
