<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\HttpException;
use App\Repositories\ActivityRepository;

/**
 * Self-updater backed by GitHub Releases.
 *
 * Modes (Settings > Updates):
 *   manual - check periodically, show the update in the dashboard, admin clicks to install
 *   auto   - check periodically and install automatically
 *   paused - never check
 *
 * A release must carry a "penrook-<version>.zip" asset (built by
 * .github/workflows/release.yml, includes vendor/). Installing:
 * download -> verify SHA-256 -> sanity-check package -> back up current
 * code -> copy new code -> migrations run on the next request, which also
 * refreshes every theme's runtime/ copy (ThemeManager::refreshRuntimes).
 * User data (config/, storage/, uploads/, custom themes and plugins) is
 * never touched. Any failure restores the backup.
 */
final class Updater
{
    public const DEFAULT_REPO = 'dev-henen/penrook';
    private const CHECK_INTERVAL = 43200; // 12 hours

    /** Paths owned by the application and replaced on update. */
    private const MANAGED = [
        'index.php', '.htaccess', 'README.md', 'LICENSE', 'LICENSES', 'CHANGELOG.md',
        'engines', 'shared', 'docs', 'images', 'fonts',
        'themes/.htaccess', 'themes/default', 'themes/metro', 'themes/lumen', 'themes/journal',
        'plugins/.htaccess', 'plugins/webhook-notify',
        'uploads/.htaccess', 'storage/.htaccess', 'config/.htaccess',
    ];

    /** Directories where files missing from the new package are removed. */
    private const PRUNE = ['engines/php/src', 'engines/php/vendor', 'shared'];

    public function __construct(private readonly Application $app)
    {
    }

    /** @return array<string, mixed> */
    public function status(): array
    {
        $s = $this->app->settings();
        $latest = $s->get('updates.latest');
        $available = is_array($latest) && !empty($latest['version'])
            && version_compare((string) $latest['version'], Application::VERSION, '>');
        return [
            'current' => Application::VERSION,
            'mode' => $this->mode(),
            'repo' => $this->repo(),
            'last_check' => (int) $s->get('updates.last_check', 0),
            'latest' => is_array($latest) ? $latest : null,
            'available' => $available,
            'installable' => $available && !empty($latest['package_url']),
            'last_result' => $s->get('updates.last_result'),
            'last_error' => $s->get('updates.last_error'),
            'requirements' => $this->requirements(),
            'backups' => $this->backups(),
        ];
    }

    public function mode(): string
    {
        $mode = (string) $this->app->setting('updates.mode', 'manual');
        return in_array($mode, ['manual', 'auto', 'paused'], true) ? $mode : 'manual';
    }

    public function repo(): string
    {
        $repo = (string) $this->app->setting('updates.repo', self::DEFAULT_REPO);
        return preg_match('#^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$#', $repo) ? $repo : self::DEFAULT_REPO;
    }

    /** Called by the scheduler: check on schedule, and install when in auto mode. */
    public function scheduledCheck(): ?string
    {
        if ($this->mode() === 'paused') {
            return null;
        }
        $last = (int) $this->app->setting('updates.last_check', 0);
        if ($last > time() - self::CHECK_INTERVAL) {
            return null;
        }
        try {
            $status = $this->check();
        } catch (\Throwable $e) {
            // Record the attempt too, so a failing check waits the normal interval
            // instead of retrying every minute (GitHub allows 60 anonymous calls/hour).
            $this->app->settings()->setMany(['updates.last_check' => time(), 'updates.last_error' => $e->getMessage()]);
            return 'check failed: ' . $e->getMessage();
        }
        if ($this->mode() === 'auto' && $status['installable']) {
            try {
                $this->install();
                return 'installed ' . $status['latest']['version'];
            } catch (\Throwable $e) {
                $this->app->report($e);
                return 'auto-install failed';
            }
        }
        return $status['available'] ? 'available' : 'up to date';
    }

    /** @return array<string, mixed> fresh status */
    public function check(): array
    {
        $includePre = (bool) $this->app->setting('updates.prerelease', false);
        $repo = $this->repo();
        $url = $includePre
            ? "https://api.github.com/repos/$repo/releases?per_page=10"
            : "https://api.github.com/repos/$repo/releases/latest";
        $body = $this->http($url, 'application/vnd.github+json');
        $data = json_decode($body, true);
        if (!is_array($data)) {
            throw new \RuntimeException('GitHub returned an unexpected response.');
        }
        $release = $includePre ? ($this->firstUsable($data) ?? []) : $data;

        $latest = null;
        if (!empty($release['tag_name'])) {
            $package = null;
            foreach ((array) ($release['assets'] ?? []) as $asset) {
                if (preg_match('/^penrook-.*\.zip$/i', (string) ($asset['name'] ?? ''))) {
                    $package = $asset;
                    break;
                }
            }
            $latest = [
                'version' => ltrim((string) $release['tag_name'], 'vV'),
                'name' => (string) ($release['name'] ?? $release['tag_name']),
                'notes' => mb_substr((string) ($release['body'] ?? ''), 0, 20000),
                'published_at' => (string) ($release['published_at'] ?? ''),
                'html_url' => (string) ($release['html_url'] ?? ''),
                'package_url' => $package['browser_download_url'] ?? null,
                'package_size' => (int) ($package['size'] ?? 0),
                'digest' => (string) ($package['digest'] ?? ''),
            ];
        }
        $this->app->settings()->setMany([
            'updates.last_check' => time(),
            'updates.latest' => $latest,
            'updates.last_error' => null,
        ]);
        return $this->status();
    }

    /** @return array<string, mixed> result */
    public function install(): array
    {
        $status = $this->status();
        if (!$status['installable']) {
            throw HttpException::badRequest('No installable update is available.');
        }
        $missing = array_keys(array_filter($status['requirements'], fn ($ok) => !$ok));
        if ($missing !== []) {
            throw HttpException::badRequest('This server is missing: ' . implode(', ', $missing));
        }
        $latest = $status['latest'];
        $lock = $this->app->path('storage/update.lock');
        if (is_file($lock) && filemtime($lock) > time() - 900) {
            throw HttpException::badRequest('An update is already running.');
        }
        @touch($lock);
        @set_time_limit(600);
        ignore_user_abort(true);

        $work = $this->app->path('storage/updates/' . preg_replace('/[^0-9A-Za-z.-]/', '', $latest['version']));
        $backup = null;
        try {
            $this->rrmdir($work);
            @mkdir($work, 0775, true);
            $zipFile = $work . '/package.zip';
            file_put_contents($zipFile, $this->http((string) $latest['package_url'], 'application/octet-stream', 300));

            if (preg_match('/^sha256:([a-f0-9]{64})$/i', (string) $latest['digest'], $m)
                && !hash_equals(strtolower($m[1]), hash_file('sha256', $zipFile))) {
                throw new \RuntimeException('Checksum mismatch: the download is corrupted or was tampered with.');
            }

            $extract = $work . '/extract';
            $zip = new \ZipArchive();
            if ($zip->open($zipFile) !== true) {
                throw new \RuntimeException('The update package is not a valid zip file.');
            }
            $this->safeExtract($zip, $extract);
            $zip->close();

            $source = $this->findPackageRoot($extract);
            $newVersion = $this->packageVersion($source);
            if (!version_compare($newVersion, Application::VERSION, '>')) {
                throw new \RuntimeException("Package version $newVersion is not newer than " . Application::VERSION . '.');
            }
            if (!is_file($source . '/engines/php/vendor/autoload.php')) {
                throw new \RuntimeException('The update package is incomplete (vendor/ missing).');
            }

            $backup = $this->backup();
            $this->copyManaged($source);
            @file_put_contents($this->app->path('storage/cache/migrate.pending'), $newVersion);
            $this->resetCaches();

            $result = ['ok' => true, 'from' => Application::VERSION, 'to' => $newVersion, 'at' => time(), 'backup' => basename($backup)];
            $this->app->settings()->set('updates.last_result', $result);
            $this->app->get(ActivityRepository::class)->log('update.install', Application::VERSION . ' → ' . $newVersion);
            return $result;
        } catch (\Throwable $e) {
            if ($backup !== null) {
                $this->restore($backup);
            }
            $result = ['ok' => false, 'error' => $e->getMessage(), 'at' => time()];
            try {
                $this->app->settings()->set('updates.last_result', $result);
            } catch (\Throwable) {
            }
            throw new HttpException(500, 'Update failed: ' . $e->getMessage() . ($backup ? ' (previous version restored)' : ''));
        } finally {
            @unlink($lock);
            $this->rrmdir($work);
        }
    }

    /** Restore a backup by file name (from status()['backups']). */
    public function rollback(string $name): void
    {
        $file = $this->app->path('storage/backups/' . basename($name));
        if (!is_file($file) || !str_ends_with($file, '.zip')) {
            throw HttpException::notFound('Backup not found');
        }
        $this->restore($file);
        @file_put_contents($this->app->path('storage/cache/migrate.pending'), 'rollback');
        $this->resetCaches();
        $this->app->get(ActivityRepository::class)->log('update.rollback', basename($file));
    }

    /** @return array<string, bool> */
    public function requirements(): array
    {
        return [
            'ZipArchive' => class_exists(\ZipArchive::class),
            'cURL or allow_url_fopen' => function_exists('curl_init') || (bool) ini_get('allow_url_fopen'),
            'OpenSSL' => extension_loaded('openssl'),
            'writable files' => is_writable($this->app->path('engines/php/src')) && is_writable($this->app->path('index.php')),
        ];
    }

    /** @return list<array{name:string,size:int,created:int}> */
    public function backups(): array
    {
        $out = [];
        foreach (glob($this->app->path('storage/backups/penrook-code-*.zip')) ?: [] as $f) {
            $out[] = ['name' => basename($f), 'size' => (int) filesize($f), 'created' => (int) filemtime($f)];
        }
        usort($out, fn ($a, $b) => $b['created'] <=> $a['created']);
        return $out;
    }

    private function firstUsable(array $releases): ?array
    {
        foreach ($releases as $r) {
            if (is_array($r) && empty($r['draft'])) {
                return $r;
            }
        }
        return null;
    }

    private function backup(): string
    {
        $dir = $this->app->path('storage/backups');
        @mkdir($dir, 0775, true);
        $file = $dir . '/penrook-code-' . Application::VERSION . '-' . gmdate('Ymd-His') . '.zip';
        $zip = new \ZipArchive();
        if ($zip->open($file, \ZipArchive::CREATE | \ZipArchive::OVERWRITE) !== true) {
            throw new \RuntimeException('Could not create a backup in storage/backups.');
        }
        foreach (self::MANAGED as $rel) {
            $abs = $this->app->path($rel);
            if (is_file($abs)) {
                $zip->addFile($abs, $rel);
            } elseif (is_dir($abs)) {
                foreach ($this->files($abs) as $f) {
                    $zip->addFile($f, $rel . '/' . substr($f, strlen($abs) + 1));
                }
            }
        }
        $zip->close();
        // Keep the 3 most recent code backups.
        foreach (array_slice($this->backups(), 3) as $old) {
            @unlink($dir . '/' . $old['name']);
        }
        return $file;
    }

    private function restore(string $backupZip): void
    {
        $zip = new \ZipArchive();
        if ($zip->open($backupZip) !== true) {
            throw new \RuntimeException('Backup archive is unreadable.');
        }
        $this->safeExtract($zip, $this->app->root);
        $zip->close();
    }

    private function copyManaged(string $source): void
    {
        foreach (self::MANAGED as $rel) {
            $from = $source . '/' . $rel;
            $to = $this->app->path($rel);
            if (is_file($from)) {
                @mkdir(dirname($to), 0775, true);
                if (!@copy($from, $to)) {
                    throw new \RuntimeException("Could not write $rel. Check file permissions.");
                }
            } elseif (is_dir($from)) {
                foreach ($this->files($from) as $f) {
                    $target = $to . '/' . substr($f, strlen($from) + 1);
                    @mkdir(dirname($target), 0775, true);
                    if (!@copy($f, $target)) {
                        throw new \RuntimeException('Could not write ' . $rel . '/' . substr($f, strlen($from) + 1));
                    }
                }
            }
        }
        foreach (self::PRUNE as $rel) {
            $new = $source . '/' . $rel;
            $cur = $this->app->path($rel);
            if (!is_dir($new) || !is_dir($cur)) {
                continue;
            }
            foreach ($this->files($cur) as $f) {
                if (!file_exists($new . '/' . substr($f, strlen($cur) + 1))) {
                    @unlink($f);
                }
            }
        }
    }

    /** Extract while refusing absolute paths and "../" entries (zip-slip). */
    private function safeExtract(\ZipArchive $zip, string $dest): void
    {
        @mkdir($dest, 0775, true);
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $name = (string) $zip->getNameIndex($i);
            $name = str_replace('\\', '/', $name);
            if ($name === '' || str_starts_with($name, '/') || preg_match('#(^|/)\.\.(/|$)#', $name) || preg_match('#^[a-z]:#i', $name)) {
                throw new \RuntimeException("Unsafe path in archive: $name");
            }
            $target = $dest . '/' . $name;
            if (str_ends_with($name, '/')) {
                @mkdir($target, 0775, true);
                continue;
            }
            @mkdir(dirname($target), 0775, true);
            $stream = $zip->getStream($zip->getNameIndex($i));
            if ($stream === false) {
                throw new \RuntimeException("Could not read $name from archive");
            }
            $out = @fopen($target, 'wb');
            if ($out === false) {
                fclose($stream);
                throw new \RuntimeException("Could not write $name");
            }
            stream_copy_to_stream($stream, $out);
            fclose($stream);
            fclose($out);
        }
    }

    private function findPackageRoot(string $dir): string
    {
        if (is_file($dir . '/engines/php/src/Core/Application.php')) {
            return $dir;
        }
        foreach (glob($dir . '/*', GLOB_ONLYDIR) ?: [] as $sub) {
            if (is_file($sub . '/engines/php/src/Core/Application.php')) {
                return $sub;
            }
        }
        throw new \RuntimeException('This does not look like a Penrook package.');
    }

    private function packageVersion(string $root): string
    {
        $code = (string) file_get_contents($root . '/engines/php/src/Core/Application.php');
        if (!preg_match("/const VERSION = '([^']+)'/", $code, $m)) {
            throw new \RuntimeException('Could not read the package version.');
        }
        return $m[1];
    }

    private function resetCaches(): void
    {
        if (function_exists('opcache_reset')) {
            @opcache_reset();
        }
        $this->app->view()->clearCompiled();
        @unlink($this->app->path('storage/cache/settings.php'));
        $this->app->cache()->flush();
    }

    /** @return list<string> */
    private function files(string $dir): array
    {
        $out = [];
        $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS));
        foreach ($it as $f) {
            if ($f->isFile()) {
                $out[] = str_replace('\\', '/', $f->getPathname());
            }
        }
        return $out;
    }

    private function rrmdir(string $dir): void
    {
        if (!is_dir($dir)) {
            return;
        }
        $it = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($it as $f) {
            $f->isDir() ? @rmdir($f->getPathname()) : @unlink($f->getPathname());
        }
        @rmdir($dir);
    }

    private function http(string $url, string $accept, int $timeout = 20): string
    {
        $headers = ['User-Agent: Penrook-Updater/' . Application::VERSION, 'Accept: ' . $accept];
        if (function_exists('curl_init')) {
            $ch = curl_init($url);
            curl_setopt_array($ch, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_FOLLOWLOCATION => true,
                CURLOPT_MAXREDIRS => 5,
                CURLOPT_TIMEOUT => $timeout,
                CURLOPT_CONNECTTIMEOUT => 10,
                CURLOPT_HTTPHEADER => $headers,
                CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
                CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS,
            ]);
            $body = curl_exec($ch);
            $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            $error = curl_error($ch);
            curl_close($ch);
            if ($body === false) {
                throw new \RuntimeException('Network error: ' . $error);
            }
        } else {
            $ctx = stream_context_create(['http' => ['header' => implode("\r\n", $headers), 'timeout' => $timeout, 'follow_location' => 1]]);
            $body = @file_get_contents($url, false, $ctx);
            $code = 200;
            if (isset($http_response_header[0]) && preg_match('/\s(\d{3})\s/', $http_response_header[0], $m)) {
                $code = (int) $m[1];
            }
            if ($body === false) {
                throw new \RuntimeException('Network error while contacting GitHub.');
            }
        }
        if ($code === 404) {
            throw new \RuntimeException('No releases found for ' . $this->repo() . '.');
        }
        if ($code >= 400) {
            throw new \RuntimeException("GitHub responded with HTTP $code.");
        }
        return (string) $body;
    }
}
