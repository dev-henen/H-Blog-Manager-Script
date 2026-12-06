<?php

declare(strict_types=1);

namespace App\Services\Media;

/**
 * Where uploaded files live. Paths are relative ("2026/12/photo-ab12cd.webp")
 * and identical across drivers, so a file can be found again whichever
 * driver stored it (media.storage records the driver per file).
 */
interface Storage
{
    /** Driver id stored in media.storage: local, s3, cloudinary. */
    public function name(): string;

    /** Copy a local file to $path. */
    public function put(string $localFile, string $path, string $mime): void;

    public function delete(string $path): void;

    /** Public URL of a stored file. */
    public function url(string $path, string $mime = ''): string;
}
