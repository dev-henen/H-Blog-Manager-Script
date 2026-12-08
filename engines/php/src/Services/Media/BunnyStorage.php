<?php

declare(strict_types=1);

namespace App\Services\Media;

/**
 * Bunny.net Storage: a storage zone served through a Bunny pull zone (CDN).
 *
 * Config: zone (storage zone name), key (the zone's password, from
 * Storage → FTP & API Access), region ("" = Falkenstein, or ny, la, sg,
 * syd, uk, se, br, jh), public_url (the connected pull zone, e.g.
 * https://my-site.b-cdn.net), prefix (optional folder), endpoint (optional,
 * replaces https://<region>.storage.bunnycdn.com; for tests and proxies, not in the dashboard).
 */
final class BunnyStorage implements Storage
{
    public const REGIONS = ['', 'de', 'ny', 'la', 'sg', 'syd', 'uk', 'se', 'br', 'jh'];

    /** @param array<string, mixed> $c */
    public function __construct(private readonly array $c)
    {
        foreach (['zone' => 'storage zone name', 'key' => 'storage zone password', 'public_url' => 'pull zone URL'] as $k => $label) {
            if (trim((string) ($c[$k] ?? '')) === '') {
                throw new \InvalidArgumentException("Bunny Storage needs the $label.");
            }
        }
    }

    public function name(): string
    {
        return 'bunny';
    }

    public function put(string $localFile, string $path, string $mime): void
    {
        $this->request('PUT', $path, $localFile);
    }

    public function delete(string $path): void
    {
        $this->request('DELETE', $path);
    }

    public function url(string $path, string $mime = ''): string
    {
        return rtrim((string) $this->c['public_url'], '/') . '/' . $this->encoded($path);
    }

    private function encoded(string $path): string
    {
        $prefix = trim((string) ($this->c['prefix'] ?? ''), '/');
        $key = ($prefix !== '' ? $prefix . '/' : '') . ltrim($path, '/');
        return implode('/', array_map('rawurlencode', explode('/', $key)));
    }

    private function request(string $method, string $path, ?string $file = null): void
    {
        if (!function_exists('curl_init')) {
            throw new \RuntimeException('The PHP curl extension is required for Bunny Storage.');
        }
        $region = strtolower(trim((string) ($this->c['region'] ?? '')));
        $host = $region === '' || $region === 'de' ? 'storage.bunnycdn.com' : "$region.storage.bunnycdn.com";
        $endpoint = rtrim((string) ($this->c['endpoint'] ?? '') ?: "https://$host", '/');
        $url = $endpoint . '/' . rawurlencode((string) $this->c['zone']) . '/' . $this->encoded($path);
        $ch = curl_init($url);
        $opts = [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => ['AccessKey: ' . $this->c['key'], 'Content-Type: application/octet-stream'],
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => 300,
        ];
        $fh = null;
        if ($file !== null) {
            $fh = fopen($file, 'rb');
            $opts[CURLOPT_UPLOAD] = true;
            $opts[CURLOPT_INFILE] = $fh;
            $opts[CURLOPT_INFILESIZE] = (int) filesize($file);
        }
        curl_setopt_array($ch, $opts);
        $body = (string) curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $error = curl_error($ch);
        curl_close($ch);
        if ($fh) {
            fclose($fh);
        }
        if ($status === 0) {
            throw new \RuntimeException('Could not reach Bunny Storage: ' . $error);
        }
        if ($status >= 300 && !($method === 'DELETE' && $status === 404)) {
            $data = json_decode($body, true);
            throw new \RuntimeException('Bunny Storage: ' . ($data['Message'] ?? "HTTP $status"));
        }
    }
}
