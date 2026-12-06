<?php

declare(strict_types=1);

namespace App\Services\Media;

/** Files in the site's own uploads/ folder (the default). */
final class LocalStorage implements Storage
{
    public function __construct(private readonly string $root)
    {
    }

    public function name(): string
    {
        return 'local';
    }

    public function put(string $localFile, string $path, string $mime): void
    {
        $target = $this->root . '/' . $path;
        if (realpath($localFile) === realpath($target)) {
            return; // the uploader already wrote it in place
        }
        @mkdir(dirname($target), 0775, true);
        if (!@copy($localFile, $target)) {
            throw new \RuntimeException('Could not write to the uploads folder.');
        }
    }

    public function delete(string $path): void
    {
        $file = realpath($this->root . '/' . $path);
        $root = realpath($this->root);
        if ($file !== false && $root !== false && str_starts_with($file, $root . DIRECTORY_SEPARATOR)) {
            @unlink($file);
        }
    }

    public function url(string $path, string $mime = ''): string
    {
        return '/uploads/' . $path;
    }
}
