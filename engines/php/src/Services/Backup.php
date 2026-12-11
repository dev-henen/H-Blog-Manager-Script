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
    private const TABLES = ['users', 'tags', 'posts', 'post_tags', 'pages', 'media', 'subscribers', 'settings', 'post_views_daily', 'designs', 'form_submissions'];

    public function __construct(private readonly Application $app)
    {
    }

    public function export(): string
    {
        $db = $this->app->db();
        $data = ['format' => 'penrook-backup', 'version' => Application::VERSION, 'exported_at' => gmdate('c'), 'tables' => []];
        foreach (self::TABLES as $table) {
            $rows = $db->all('SELECT * FROM ' . $db->dialect()->quote($table));
            if ($table === 'settings') {
                $secret = [...SettingsRepository::SECRET, ...$this->app->get(Plugins::class)->secretSettings()];
                $rows = array_values(array_filter($rows, fn ($r) => !in_array($r['name'], $secret, true)));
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
        $tables = array_values(array_filter(self::TABLES, fn ($t) => isset($data['tables'][$t]) && is_array($data['tables'][$t])));
        $d = $db->dialect();
        // Children are emptied before parents and refilled after them, so
        // foreign keys stay valid without disabling them (portable across databases).
        $db->transaction(function () use ($db, $d, $data, $tables, &$counts) {
            foreach (array_reverse($tables) as $table) {
                $db->run('DELETE FROM ' . $d->quote($table));
            }
            foreach ($tables as $table) {
                $columns = array_flip($db->columns($table));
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
                if ($sql = $d->resetSequenceSql($table)) {
                    if (isset($columns['id'])) {
                        $db->run($sql);
                    }
                }
            }
        });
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
