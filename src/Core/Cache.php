<?php

declare(strict_types=1);

namespace App\Core;

/**
 * File cache with atomic writes and namespace versioning.
 *
 * Invalidation works by bumping a version number (one tiny file write)
 * instead of deleting thousands of files: old entries are simply never
 * read again and get garbage collected by clear()/prune().
 */
final class Cache
{
    private ?int $version = null;

    public function __construct(private readonly string $dir)
    {
        if (!is_dir($this->dir)) {
            @mkdir($this->dir, 0775, true);
        }
    }

    public function get(string $key, mixed $default = null): mixed
    {
        $file = $this->path($key);
        if (!is_file($file)) {
            return $default;
        }
        $raw = @file_get_contents($file);
        if ($raw === false || strlen($raw) < 10) {
            return $default;
        }
        $expires = (int) substr($raw, 0, 10);
        if ($expires !== 0 && $expires < time()) {
            @unlink($file);
            return $default;
        }
        $value = @unserialize(substr($raw, 10), ['allowed_classes' => false]);
        return $value === false && substr($raw, 10) !== serialize(false) ? $default : $value;
    }

    public function set(string $key, mixed $value, int $ttl = 0): void
    {
        $expires = $ttl > 0 ? time() + $ttl : 0;
        $this->write($this->path($key), str_pad((string) $expires, 10, '0', STR_PAD_LEFT) . serialize($value));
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
        @unlink($this->path($key));
    }

    /** Invalidate every versioned entry (pages, fragments) in O(1). */
    public function flush(): void
    {
        $this->version = $this->version() + 1;
        $this->write($this->dir . '/version', (string) $this->version);
    }

    public function version(): int
    {
        if ($this->version === null) {
            $raw = @file_get_contents($this->dir . '/version');
            $this->version = $raw === false ? 1 : max(1, (int) $raw);
        }
        return $this->version;
    }

    /** Versioned key: invalidated by flush(). */
    public function key(string $name): string
    {
        return 'v' . $this->version() . ':' . $name;
    }

    /** Delete every cache file (keeps the version counter). */
    public function clear(): int
    {
        $count = 0;
        foreach (glob($this->dir . '/*/*.cache') ?: [] as $file) {
            if (@unlink($file)) {
                $count++;
            }
        }
        return $count;
    }

    private function path(string $key): string
    {
        $hash = sha1($key);
        return $this->dir . '/' . substr($hash, 0, 2) . '/' . $hash . '.cache';
    }

    private function write(string $file, string $contents): void
    {
        $dir = dirname($file);
        if (!is_dir($dir)) {
            @mkdir($dir, 0775, true);
        }
        $tmp = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
        if (@file_put_contents($tmp, $contents, LOCK_EX) !== false) {
            @rename($tmp, $file);
        }
    }
}
