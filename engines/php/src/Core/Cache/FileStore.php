<?php

declare(strict_types=1);

namespace App\Core\Cache;

/** Cache entries as files under storage/cache/data (atomic writes, lazy expiry). */
final class FileStore implements CacheStore
{
    public function __construct(private readonly string $dir)
    {
        if (!is_dir($this->dir)) {
            @mkdir($this->dir, 0775, true);
        }
    }

    public function get(string $key): ?string
    {
        $file = $this->path($key);
        $raw = is_file($file) ? @file_get_contents($file) : false;
        if ($raw === false || strlen($raw) < 10) {
            return null;
        }
        $expires = (int) substr($raw, 0, 10);
        if ($expires !== 0 && $expires < time()) {
            @unlink($file);
            return null;
        }
        return substr($raw, 10);
    }

    public function set(string $key, string $value, int $ttl = 0): void
    {
        $expires = $ttl > 0 ? time() + $ttl : 0;
        $this->write($this->path($key), str_pad((string) $expires, 10, '0', STR_PAD_LEFT) . $value);
    }

    public function delete(string $key): void
    {
        @unlink($this->path($key));
    }

    public function increment(string $key): int
    {
        $file = $this->path($key);
        @mkdir(dirname($file), 0775, true);
        $fp = @fopen($file, 'c+');
        if ($fp === false) {
            return 1;
        }
        flock($fp, LOCK_EX);
        $raw = stream_get_contents($fp) ?: '';
        $value = (strlen($raw) >= 10 ? (int) substr($raw, 10) : 0) + 1;
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, str_repeat('0', 10) . $value);
        fflush($fp);
        flock($fp, LOCK_UN);
        fclose($fp);
        return $value;
    }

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

    public function stats(): array
    {
        $files = glob($this->dir . '/*/*.cache') ?: [];
        $size = 0;
        foreach ($files as $f) {
            $size += (int) @filesize($f);
        }
        return ['driver' => 'file', 'entries' => count($files), 'size' => $size, 'location' => 'storage/cache/data'];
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
