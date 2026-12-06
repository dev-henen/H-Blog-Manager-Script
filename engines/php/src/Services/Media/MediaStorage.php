<?php

declare(strict_types=1);

namespace App\Services\Media;

use App\Core\Application;

/**
 * Picks the storage driver from settings (storage.driver) and resolves the
 * driver a given file was stored with.
 */
final class MediaStorage
{
    public const DRIVERS = ['local', 's3', 'cloudinary', 'bunny', 'azure'];

    /** @var array<string, Storage> */
    private array $drivers = [];

    public function __construct(private readonly Application $app)
    {
    }

    /** The driver new uploads go to. */
    public function current(): Storage
    {
        return $this->driver((string) $this->app->setting('storage.driver', 'local'));
    }

    /** Falls back to local storage when a driver is misconfigured, so URLs never break. */
    public function driver(string $name): Storage
    {
        if (isset($this->drivers[$name])) {
            return $this->drivers[$name];
        }
        try {
            return $this->drivers[$name] = $this->make($name, $this->settings());
        } catch (\InvalidArgumentException) {
            return $this->drivers[$name] = new LocalStorage($this->app->path('uploads'));
        }
    }

    /**
     * Build a driver from explicit values (used to test settings before saving).
     *
     * @param array<string, mixed> $s settings keyed like storage.s3_bucket
     */
    public function make(string $name, array $s): Storage
    {
        $g = fn (string $k) => $s["storage.$k"] ?? '';
        return match ($name) {
            's3' => new S3Storage([
                'endpoint' => $g('s3_endpoint'), 'region' => $g('s3_region'), 'bucket' => $g('s3_bucket'),
                'key' => $g('s3_key'), 'secret' => $g('s3_secret'), 'path_style' => (bool) $g('s3_path_style'),
                'prefix' => $g('s3_prefix'), 'public_url' => $g('s3_public_url'), 'acl_public' => (bool) $g('s3_acl_public'),
            ]),
            'cloudinary' => new CloudinaryStorage([
                'cloud_name' => $g('cloudinary_cloud'), 'api_key' => $g('cloudinary_key'),
                'api_secret' => $g('cloudinary_secret'), 'folder' => $g('cloudinary_folder'),
            ]),
            'bunny' => new BunnyStorage([
                'zone' => $g('bunny_zone'), 'key' => $g('bunny_key'), 'region' => $g('bunny_region'),
                'public_url' => $g('bunny_public_url'), 'prefix' => $g('bunny_prefix'),
            ]),
            'azure' => new AzureBlobStorage([
                'account' => $g('azure_account'), 'key' => $g('azure_key'), 'container' => $g('azure_container'),
                'endpoint' => $g('azure_endpoint'), 'public_url' => $g('azure_public_url'), 'prefix' => $g('azure_prefix'),
            ]),
            default => new LocalStorage($this->app->path('uploads')),
        };
    }

    /**
     * Upload, read back over HTTP and delete a small test file.
     *
     * @param array<string, mixed> $s
     * @return string the public URL that was checked
     */
    public function test(string $name, array $s): string
    {
        $driver = $this->make($name, $s + $this->settings());
        $tmp = $this->app->path('storage/tmp/penrook-storage-test.txt');
        @mkdir(dirname($tmp), 0775, true);
        $token = bin2hex(random_bytes(8));
        file_put_contents($tmp, "Penrook storage test $token\n");
        $path = 'penrook-test/' . $token . '.txt';
        try {
            $driver->put($tmp, $path, 'text/plain');
            $url = $driver->url($path, 'text/plain');
            $readable = $this->readable($url, $token);
            $driver->delete($path);
        } finally {
            @unlink($tmp);
        }
        if ($readable !== true) {
            throw new \RuntimeException("The test file was uploaded, but visitors can't read it at $url ($readable). Make the bucket or folder publicly readable, or set a public URL.");
        }
        return $url;
    }

    /** @return true|string true, or why the URL could not be read */
    private function readable(string $url, string $token): bool|string
    {
        if (!preg_match('#^https?://#', $url) || !function_exists('curl_init')) {
            return true; // local or not checkable
        }
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_FOLLOWLOCATION => true]);
        $body = (string) curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        return str_contains($body, $token) ? true : "HTTP $status";
    }

    /** @return array<string, mixed> */
    private function settings(): array
    {
        return array_filter($this->app->settings()->all(), fn ($k) => str_starts_with((string) $k, 'storage.'), ARRAY_FILTER_USE_KEY);
    }
}
