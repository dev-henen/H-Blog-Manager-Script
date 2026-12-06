<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\HttpException;
use App\Repositories\ActivityRepository;
use App\Repositories\MediaRepository;
use App\Services\Media\MediaStorage;

/**
 * Validates and stores uploads under uploads/YYYY/MM/.
 * The type is detected from file contents (finfo), never from the name or
 * the browser-supplied MIME type, and files get random names.
 */
final class MediaUploader
{
    /** mime => [media type, extension] */
    public const ALLOWED = [
        'image/jpeg' => ['image', 'jpg'],
        'image/png' => ['image', 'png'],
        'image/gif' => ['image', 'gif'],
        'image/webp' => ['image', 'webp'],
        'image/avif' => ['image', 'avif'],
        'video/mp4' => ['video', 'mp4'],
        'video/webm' => ['video', 'webm'],
        'video/ogg' => ['video', 'ogv'],
        'video/quicktime' => ['video', 'mov'],
        'audio/mpeg' => ['audio', 'mp3'],
        'audio/ogg' => ['audio', 'ogg'],
        'audio/wav' => ['audio', 'wav'],
        'audio/x-wav' => ['audio', 'wav'],
        'application/pdf' => ['file', 'pdf'],
        'application/zip' => ['file', 'zip'],
        'text/plain' => ['file', 'txt'],
        'text/csv' => ['file', 'csv'],
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document' => ['file', 'docx'],
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' => ['file', 'xlsx'],
        'application/vnd.openxmlformats-officedocument.presentationml.presentation' => ['file', 'pptx'],
    ];

    public function __construct(private readonly Application $app)
    {
    }

    /**
     * @param array{name:string,type:string,tmp_name:string,error:int,size:int} $file
     * @return array<string, mixed> the stored media row
     */
    public function store(array $file, ?int $userId): array
    {
        if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            throw HttpException::badRequest($this->uploadError((int) ($file['error'] ?? UPLOAD_ERR_NO_FILE)));
        }
        if (!is_uploaded_file($file['tmp_name'])) {
            throw HttpException::badRequest('Invalid upload');
        }

        $mime = (string) (new \finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
        if (!isset(self::ALLOWED[$mime])) {
            throw HttpException::badRequest("\"{$file['name']}\" is not an allowed file type ($mime).");
        }
        [$type, $ext] = self::ALLOWED[$mime];

        $maxMb = match ($type) {
            'image' => (int) $this->app->setting('media.max_image_mb', 10),
            'video', 'audio' => (int) $this->app->setting('media.max_video_mb', 500),
            default => 50,
        };
        if ($file['size'] > $maxMb * 1024 * 1024) {
            throw HttpException::badRequest("\"{$file['name']}\" is larger than the {$maxMb} MB limit for {$type}s.");
        }

        $width = $height = null;
        if ($type === 'image') {
            $info = @getimagesize($file['tmp_name']);
            if ($info === false) {
                throw HttpException::badRequest("\"{$file['name']}\" is not a valid image.");
            }
            [$width, $height] = [$info[0], $info[1]];
        }

        $dir = gmdate('Y/m');
        $absDir = $this->app->path('uploads/' . $dir);
        if (!is_dir($absDir) && !@mkdir($absDir, 0775, true)) {
            throw new HttpException(500, 'The uploads folder is not writable.');
        }
        $base = \App\Support\Str::slug(pathinfo($file['name'], PATHINFO_FILENAME), 40) ?: $type;
        $name = $base . '-' . bin2hex(random_bytes(6)) . '.' . $ext;
        $target = $absDir . '/' . $name;
        if (!move_uploaded_file($file['tmp_name'], $target)) {
            throw new HttpException(500, 'Could not save the uploaded file.');
        }
        @chmod($target, 0644);
        $size = (int) $file['size'];

        // Camera details (no location), read before optimisation removes the metadata.
        $exif = $type === 'image' ? \App\Support\Exif::read($target) : [];
        if ($type === 'image') {
            $optimized = $this->app->get(ImageOptimizer::class)->optimize($target, $mime);
            if ($optimized !== null) {
                $name = basename($optimized['path']);
                $mime = $optimized['mime'];
                [$width, $height, $size] = [$optimized['width'], $optimized['height'], $optimized['size']];
            }
        }

        // Cloud storage (S3-compatible, Cloudinary): upload, then drop the local copy
        // unless storage.keep_local is on. If the upload fails the file stays local.
        $storage = $this->app->get(MediaStorage::class)->current();
        $storageName = 'local';
        if ($storage->name() !== 'local') {
            $local = $absDir . '/' . $name;
            try {
                $storage->put($local, $dir . '/' . $name, $mime);
                $storageName = $storage->name();
                if (!$this->app->setting('storage.keep_local', false)) {
                    @unlink($local);
                }
            } catch (\Throwable $e) {
                $this->app->report(new \RuntimeException('Cloud upload failed, kept the file locally: ' . $e->getMessage(), 0, $e));
            }
        }

        $repo = $this->app->get(MediaRepository::class);
        $id = $repo->create([
            'type' => $type,
            'storage' => $storageName,
            'path' => $dir . '/' . $name,
            'original_name' => mb_substr(basename($file['name']), 0, 255),
            'mime' => $mime,
            'size' => $size,
            'width' => $width,
            'height' => $height,
            'uploaded_by' => $userId,
            'exif' => $exif !== [] ? json_encode($exif, JSON_UNESCAPED_UNICODE) : null,
        ]);
        $media = (array) $repo->find($id);
        $this->app->get(ActivityRepository::class)->log('media.upload', (string) $media['original_name']);
        $this->app->hooks()->dispatch('media.uploaded', $media);
        return $media;
    }

    public function delete(int $id): void
    {
        $repo = $this->app->get(MediaRepository::class);
        $media = $repo->find($id);
        if ($media === null) {
            throw HttpException::notFound('Media not found');
        }
        $storages = $this->app->get(MediaStorage::class);
        $driver = (string) ($media['storage'] ?? 'local');
        if ($driver !== 'local') {
            try {
                $storages->driver($driver)->delete((string) $media['path']);
            } catch (\Throwable $e) {
                $this->app->report($e); // the record is removed anyway; an orphaned remote file is harmless
            }
        }
        // Also removes a kept local copy of a cloud file.
        $storages->driver('local')->delete((string) $media['path']);
        $repo->delete($id);
        $this->app->get(ActivityRepository::class)->log('media.delete', (string) $media['original_name']);
    }

    private function uploadError(int $code): string
    {
        return match ($code) {
            UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE => 'The file is larger than the server allows (upload_max_filesize = ' . ini_get('upload_max_filesize') . ').',
            UPLOAD_ERR_PARTIAL => 'The upload was interrupted. Please try again.',
            UPLOAD_ERR_NO_FILE => 'No file was uploaded.',
            UPLOAD_ERR_NO_TMP_DIR, UPLOAD_ERR_CANT_WRITE => 'The server could not store the upload.',
            default => 'Upload failed.',
        };
    }
}
