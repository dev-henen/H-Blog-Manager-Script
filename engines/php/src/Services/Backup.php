<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\HttpException;
use App\Repositories\ActivityRepository;
use App\Repositories\SettingsRepository;

/**
 * Whole-site backup as one JSON document (content, users, settings) plus an
 * optional zip of the uploads folder. Restoring replaces all content.
 */
final class Backup
{
    private const TABLES = ['users', 'tags', 'posts', 'post_tags', 'pages', 'media', 'subscribers', 'settings', 'post_views_daily'];

    public function __construct(private readonly Application $app)
    {
    }

    public function export(): string
    {
        $db = $this->app->db();
        $data = ['format' => 'penrook-backup', 'version' => Application::VERSION, 'exported_at' => gmdate('c'), 'tables' => []];
        foreach (self::TABLES as $table) {
            $rows = $db->all("SELECT * FROM `$table`");
            if ($table === 'settings') {
                $rows = array_values(array_filter($rows, fn ($r) => !in_array($r['name'], SettingsRepository::SECRET, true)));
            }
            $data['tables'][$table] = $rows;
        }
        $this->app->get(ActivityRepository::class)->log('tools.backup_export');
        return (string) json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    }

    /** @return array<string, int> rows restored per table */
    public function import(string $json): array
    {
        $data = json_decode($json, true);
        if (!is_array($data) || ($data['format'] ?? '') !== 'penrook-backup' || !is_array($data['tables'] ?? null)) {
            throw HttpException::badRequest('This is not a Penrook backup file.');
        }
        $db = $this->app->db();
        $counts = [];
        $currentUser = $this->app->auth()->id();
        $db->pdo()->exec('SET FOREIGN_KEY_CHECKS = 0');
        try {
            $db->transaction(function () use ($db, $data, &$counts) {
                foreach (self::TABLES as $table) {
                    if (!isset($data['tables'][$table]) || !is_array($data['tables'][$table])) {
                        continue;
                    }
                    $columns = array_flip($db->column(
                        'SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?',
                        [$table]
                    ));
                    $db->run("DELETE FROM `$table`");
                    $counts[$table] = 0;
                    foreach ($data['tables'][$table] as $row) {
                        if (!is_array($row)) {
                            continue;
                        }
                        $row = array_intersect_key($row, $columns);
                        if ($row !== []) {
                            $db->insert($table, $row);
                            $counts[$table]++;
                        }
                    }
                }
            });
        } finally {
            $db->pdo()->exec('SET FOREIGN_KEY_CHECKS = 1');
        }
        $this->app->settings()->rebuild();
        $this->app->cache()->flush();
        $this->app->get(ActivityRepository::class)->log('tools.backup_import', json_encode($counts) ?: '', $currentUser !== null && $db->value('SELECT id FROM users WHERE id = ?', [$currentUser]) ? $currentUser : null);
        return $counts;
    }

    /** Zip the uploads folder into storage/tmp and return the path. */
    public function zipUploads(): string
    {
        if (!class_exists(\ZipArchive::class)) {
            throw HttpException::badRequest('The PHP zip extension is required.');
        }
        $dir = $this->app->path('storage/tmp');
        @mkdir($dir, 0775, true);
        foreach (glob($dir . '/uploads-*.zip') ?: [] as $old) {
            if (filemtime($old) < time() - 3600) {
                @unlink($old);
            }
        }
        $file = $dir . '/uploads-' . gmdate('Ymd-His') . '-' . bin2hex(random_bytes(4)) . '.zip';
        $zip = new \ZipArchive();
        if ($zip->open($file, \ZipArchive::CREATE) !== true) {
            throw new HttpException(500, 'Could not create the archive.');
        }
        $root = $this->app->path('uploads');
        $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($root, \FilesystemIterator::SKIP_DOTS));
        foreach ($it as $f) {
            if ($f->isFile() && $f->getFilename() !== '.htaccess') {
                $zip->addFile($f->getPathname(), 'uploads/' . str_replace('\\', '/', substr($f->getPathname(), strlen($root) + 1)));
            }
        }
        $zip->close();
        return $file;
    }
}
