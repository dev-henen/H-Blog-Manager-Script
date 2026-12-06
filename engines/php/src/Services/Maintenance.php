<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\Cache\RedisStore;
use App\Core\HttpException;
use App\Repositories\ActivityRepository;
use App\Repositories\StatsRepository;

/** Database housekeeping and cache driver configuration (System → Tools / Cache). */
final class Maintenance
{
    public function __construct(private readonly Application $app)
    {
    }

    /**
     * MySQL/MariaDB: OPTIMIZE TABLE (rebuilds tables, reclaims space, refreshes
     * index statistics). PostgreSQL: VACUUM (ANALYZE).
     *
     * @return array{before:int,after:int,tables:int,message:string}
     */
    public function optimizeDatabase(): array
    {
        $db = $this->app->db();
        $stats = $this->app->get(StatsRepository::class);
        $before = $stats->databaseSize();
        $tables = $db->dialect()->isPgsql()
            ? []
            : array_map('strval', $db->column("SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'"));
        $start = microtime(true);
        foreach ($db->dialect()->optimizeSql($tables) as $sql) {
            // OPTIMIZE returns a status row per table: read it so the connection stays usable.
            $stmt = $db->pdo()->query($sql);
            if ($stmt !== false) {
                $stmt->fetchAll();
                $stmt->closeCursor();
            }
        }
        $after = $stats->databaseSize();
        $this->app->get(ActivityRepository::class)->log('tools.optimize_db');
        $saved = max(0, $before - $after);
        $message = sprintf(
            'Database optimised in %.1fs%s.',
            microtime(true) - $start,
            $saved > 0 ? ', freed ' . \App\Support\Str::bytes($saved) : ''
        );
        return ['before' => $before, 'after' => $after, 'tables' => count($tables), 'message' => $message];
    }

    /** @return array<string, mixed> */
    public function cacheStatus(): array
    {
        $cache = $this->app->cache();
        $config = (array) ($this->app->config['cache'] ?? []);
        $redis = (array) ($config['redis'] ?? []);
        return [
            'configured' => (string) ($config['driver'] ?? 'file'),
            'active' => $cache->driver(),
            'fallback_reason' => $cache->fallbackReason(),
            'stats' => $cache->stats(),
            'page_ttl' => (int) $this->app->setting('cache.page_ttl', 300),
            'redis' => [
                'host' => (string) ($redis['host'] ?? '127.0.0.1'),
                'port' => (int) ($redis['port'] ?? 6379),
                'database' => (int) ($redis['database'] ?? 0),
                'prefix' => (string) ($redis['prefix'] ?? 'penrook:'),
                'password' => empty($redis['password']) ? '' : '********',
            ],
            'redis_client' => extension_loaded('redis') ? 'phpredis' : 'Predis (bundled)',
            'warm_paths' => count($this->app->get(CacheWarmer::class)->paths()),
        ];
    }

    /**
     * Switch between file and Redis caching by rewriting config/config.php.
     * A Redis connection is tested first, so a typo can't slow the site down.
     *
     * @param array<string, mixed> $input driver, host, port, password, database, prefix
     */
    public function configureCache(array $input): string
    {
        $driver = (string) ($input['driver'] ?? 'file');
        if (!in_array($driver, ['file', 'redis'], true)) {
            throw HttpException::badRequest('Choose files or Redis.');
        }
        $config = $this->app->config;
        $current = (array) ($config['cache']['redis'] ?? []);
        if ($driver === 'file') {
            $config['cache'] = ['driver' => 'file'] + (isset($config['cache']['redis']) ? ['redis' => $current] : []);
        } else {
            $password = (string) ($input['password'] ?? '');
            $redis = [
                'host' => trim((string) ($input['host'] ?? '127.0.0.1')) ?: '127.0.0.1',
                'port' => (int) ($input['port'] ?? 6379) ?: 6379,
                'password' => $password === '********' ? (string) ($current['password'] ?? '') : $password,
                'database' => max(0, min(15, (int) ($input['database'] ?? 0))),
                'prefix' => preg_replace('/[^A-Za-z0-9:_.-]/', '', (string) ($input['prefix'] ?? 'penrook:')) ?: 'penrook:',
            ];
            if (!preg_match('/^[A-Za-z0-9.\-:\[\]]+$/', $redis['host'])) {
                throw HttpException::badRequest('Enter a valid Redis host name or IP address.', ['host' => 'Invalid host']);
            }
            try {
                $store = new RedisStore($redis + ['timeout' => 2.0]);
                $store->set('__ping', '1', 10);
                if ($store->get('__ping') !== '1') {
                    throw new \RuntimeException('could not read back a test value');
                }
            } catch (\Throwable $e) {
                throw HttpException::badRequest('Could not connect to Redis: ' . $e->getMessage() . '. Nothing was changed.');
            }
            $config['cache'] = ['driver' => 'redis', 'redis' => $redis];
        }
        if (!Application::writeConfig($this->app->path('config/config.php'), $config)) {
            throw new HttpException(500, 'Could not write config/config.php. Make the config/ folder writable.');
        }
        @unlink($this->app->path('storage/cache/redis-down'));
        $this->app->config = $config;
        $this->app->get(ActivityRepository::class)->log('tools.cache_driver', $driver);
        return $driver === 'redis' ? 'Now caching in Redis.' : 'Now caching in files.';
    }
}
