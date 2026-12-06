<?php

declare(strict_types=1);

namespace App\Core;

use App\Core\Cache\CacheStore;
use App\Core\Cache\FileStore;
use App\Core\Cache\RedisStore;

/**
 * Application cache with pluggable storage (files or Redis, set in
 * config/config.php under "cache") and namespace versioning.
 *
 * Invalidation bumps a version number instead of deleting entries, so
 * "clear everything after a post is saved" is a single tiny write. If
 * Redis is unreachable the cache falls back to files and logs the error,
 * so a Redis outage slows the site down instead of taking it offline.
 */
final class Cache
{
    private ?CacheStore $store = null;
    private ?int $version = null;
    private ?string $fallbackReason = null;

    /** @param array{driver?:string,redis?:array<string,mixed>} $config */
    public function __construct(private readonly string $dir, private readonly array $config = [], private readonly ?\Closure $onError = null)
    {
    }

    public function store(): CacheStore
    {
        if ($this->store !== null) {
            return $this->store;
        }
        if (($this->config['driver'] ?? 'file') === 'redis') {
            // Circuit breaker: after a failed connection, skip Redis for a minute
            // instead of making every request wait for the connect timeout.
            $marker = $this->dir . '/redis-down';
            $recentlyDown = is_file($marker) && filemtime($marker) > time() - 60;
            if ($recentlyDown) {
                $this->fallbackReason = 'Redis was unreachable less than a minute ago: ' . (string) @file_get_contents($marker);
            } else {
                try {
                    $redis = new RedisStore((array) ($this->config['redis'] ?? []));
                    $redis->client();
                    if (is_file($marker)) {
                        @unlink($marker);
                    }
                    return $this->store = $redis;
                } catch (\Throwable $e) {
                    $this->fallbackReason = $e->getMessage();
                    @file_put_contents($marker, mb_substr($e->getMessage(), 0, 300));
                    if ($this->onError) {
                        ($this->onError)($e);
                    }
                }
            }
        }
        return $this->store = new FileStore($this->dir . '/data');
    }

    public function driver(): string
    {
        return $this->store() instanceof RedisStore ? 'redis' : 'file';
    }

    /** Set when Redis was configured but could not be reached. */
    public function fallbackReason(): ?string
    {
        $this->store();
        return $this->fallbackReason;
    }

    public function get(string $key, mixed $default = null): mixed
    {
        try {
            $raw = $this->store()->get($key);
        } catch (\Throwable) {
            return $default;
        }
        if ($raw === null) {
            return $default;
        }
        $value = @unserialize($raw, ['allowed_classes' => false]);
        return $value === false && $raw !== serialize(false) ? $default : $value;
    }

    public function set(string $key, mixed $value, int $ttl = 0): void
    {
        try {
            $this->store()->set($key, serialize($value), $ttl);
        } catch (\Throwable) {
            // A cache write failing must never break the request.
        }
    }

    /**
     * @template T
     * @param callable(): T $callback
     * @return T
     */
    public function remember(string $key, int $ttl, callable $callback): mixed
    {
        $sentinel = "\0miss";
        $value = $this->get($key, $sentinel);
        if ($value !== $sentinel) {
            return $value;
        }
        $value = $callback();
        $this->set($key, $value, $ttl);
        return $value;
    }

    public function forget(string $key): void
    {
        try {
            $this->store()->delete($key);
        } catch (\Throwable) {
        }
    }

    /** Invalidate every versioned entry (pages, fragments) in O(1). */
    public function flush(): void
    {
        // Ask the cache warmer (Services\CacheWarmer) to re-render key pages.
        @touch($this->dir . '/warm.pending');
        try {
            $this->version = $this->store()->increment('__version');
        } catch (\Throwable) {
            $this->version = ($this->version ?? 1) + 1;
        }
    }

    public function version(): int
    {
        if ($this->version === null) {
            try {
                $raw = $this->store()->get('__version');
                $this->version = $raw === null ? 1 : max(1, (int) $raw);
            } catch (\Throwable) {
                $this->version = 1;
            }
        }
        return $this->version;
    }

    /** Versioned key: invalidated by flush(). */
    public function key(string $name): string
    {
        return 'v' . $this->version() . ':' . $name;
    }

    /** Physically delete entries (keeps the version counter). */
    public function clear(): int
    {
        try {
            $version = $this->version();
            $count = $this->store()->clear();
            $this->store()->set('__version', (string) ($version + 1));
            $this->version = $version + 1;
            return $count;
        } catch (\Throwable) {
            return 0;
        }
    }

    /** @return array<string, mixed> */
    public function stats(): array
    {
        try {
            $stats = $this->store()->stats();
        } catch (\Throwable $e) {
            $stats = ['driver' => $this->driver(), 'error' => $e->getMessage()];
        }
        $stats['configured'] = $this->config['driver'] ?? 'file';
        $stats['fallback_reason'] = $this->fallbackReason;
        return $stats;
    }
}
