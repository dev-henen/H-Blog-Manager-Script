<?php

declare(strict_types=1);

namespace App\Services\Media;

/**
 * Cloudinary: files are uploaded through its Upload API and served from
 * res.cloudinary.com, images with automatic format and quality (f_auto,q_auto).
 *
 * Config: cloud_name, api_key, api_secret, folder (optional), api_base (optional,
 * default https://api.cloudinary.com; for tests and proxies, not in the dashboard).
 */
final class CloudinaryStorage implements Storage
{
    private const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'svg'];
    private const VIDEO_EXT = ['mp4', 'webm', 'ogv', 'mov', 'mp3', 'ogg', 'wav', 'm4a'];

    /** @param array<string, mixed> $c */
    public function __construct(private readonly array $c)
    {
        foreach (['cloud_name', 'api_key', 'api_secret'] as $k) {
            if (trim((string) ($c[$k] ?? '')) === '') {
                throw new \InvalidArgumentException("Cloudinary needs a $k.");
            }
        }
    }

    public function name(): string
    {
        return 'cloudinary';
    }

    public function put(string $localFile, string $path, string $mime): void
    {
        [$type, $publicId] = $this->identify($path);
        $this->call("$type/upload", ['public_id' => $publicId, 'overwrite' => 'true'], $localFile, $mime);
    }

    public function delete(string $path): void
    {
        [$type, $publicId] = $this->identify($path);
        $this->call("$type/destroy", ['public_id' => $publicId, 'invalidate' => 'true']);
    }

    public function url(string $path, string $mime = ''): string
    {
        [$type, $publicId, $ext] = $this->identify($path);
        $base = 'https://res.cloudinary.com/' . rawurlencode((string) $this->c['cloud_name']) . "/$type/upload/";
        $encoded = implode('/', array_map('rawurlencode', explode('/', $publicId)));
        return match ($type) {
            'image' => $base . 'f_auto,q_auto/' . $encoded . '.' . $ext,
            'video' => $base . $encoded . '.' . $ext,
            default => $base . $encoded, // raw files keep their extension in the public id
        };
    }

    /**
     * Cloudinary's signature: SHA-1 of the alphabetically sorted parameters
     * ("a=1&b=2") followed by the API secret. Public for tests.
     *
     * @param array<string, string> $params
     */
    public static function sign(array $params, string $secret): string
    {
        unset($params['file'], $params['api_key'], $params['resource_type'], $params['cloud_name']);
        ksort($params);
        $pairs = [];
        foreach ($params as $k => $v) {
            if ($v !== '') {
                $pairs[] = "$k=$v";
            }
        }
        return sha1(implode('&', $pairs) . $secret);
    }

    /** @return array{0:string,1:string,2:string} [resource type, public id, extension] */
    private function identify(string $path): array
    {
        $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
        $folder = trim((string) ($this->c['folder'] ?? ''), '/');
        $id = ($folder !== '' ? $folder . '/' : '') . ltrim($path, '/');
        if (in_array($ext, self::IMAGE_EXT, true)) {
            return ['image', (string) preg_replace('/\.[^.\/]+$/', '', $id), $ext];
        }
        if (in_array($ext, self::VIDEO_EXT, true)) {
            return ['video', (string) preg_replace('/\.[^.\/]+$/', '', $id), $ext]; // audio is a "video" resource
        }
        return ['raw', $id, $ext];
    }

    /** @param array<string, string> $params */
    private function call(string $endpoint, array $params, ?string $file = null, string $mime = ''): array
    {
        if (!function_exists('curl_init')) {
            throw new \RuntimeException('The PHP curl extension is required for Cloudinary.');
        }
        $params['timestamp'] = (string) time();
        $params['signature'] = self::sign($params, (string) $this->c['api_secret']);
        $params['api_key'] = (string) $this->c['api_key'];
        if ($file !== null) {
            $params['file'] = new \CURLFile($file, $mime ?: 'application/octet-stream', basename($file));
        }
        $apiBase = rtrim((string) ($this->c['api_base'] ?? '') ?: 'https://api.cloudinary.com', '/');
        $ch = curl_init($apiBase . '/v1_1/' . rawurlencode((string) $this->c['cloud_name']) . '/' . $endpoint);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $params,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => 300,
        ]);
        $body = (string) curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $error = curl_error($ch);
        curl_close($ch);
        if ($status === 0) {
            throw new \RuntimeException('Could not reach Cloudinary: ' . $error);
        }
        $data = json_decode($body, true);
        if ($status >= 300 || !is_array($data) || isset($data['error'])) {
            throw new \RuntimeException('Cloudinary: ' . ($data['error']['message'] ?? "HTTP $status"));
        }
        return $data;
    }
}
