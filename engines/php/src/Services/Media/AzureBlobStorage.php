<?php

declare(strict_types=1);

namespace App\Services\Media;

/**
 * Azure Blob Storage, signed with Shared Key authorization (no SDK).
 *
 * Config: account, key (base64 account key), container, endpoint (optional:
 * defaults to https://<account>.blob.core.windows.net; set it for Azurite or
 * a sovereign cloud), public_url (optional custom domain / Azure CDN),
 * prefix (optional folder). Visitors need read access: set the container's
 * access level to "Blob (anonymous read access for blobs only)", or put a CDN
 * in front and use public_url.
 */
final class AzureBlobStorage implements Storage
{
    private const VERSION = '2023-11-03';

    /** @param array<string, mixed> $c */
    public function __construct(private readonly array $c)
    {
        foreach (['account' => 'storage account name', 'key' => 'access key', 'container' => 'container name'] as $k => $label) {
            if (trim((string) ($c[$k] ?? '')) === '') {
                throw new \InvalidArgumentException("Azure Blob Storage needs the $label.");
            }
        }
    }

    public function name(): string
    {
        return 'azure';
    }

    public function put(string $localFile, string $path, string $mime): void
    {
        $this->request('PUT', $this->blob($path), [
            'x-ms-blob-type' => 'BlockBlob',
            'x-ms-blob-cache-control' => 'public, max-age=31536000, immutable',
            'x-ms-blob-content-type' => $mime ?: 'application/octet-stream',
        ], $localFile);
    }

    public function delete(string $path): void
    {
        $this->request('DELETE', $this->blob($path));
    }

    public function url(string $path, string $mime = ''): string
    {
        $public = rtrim(trim((string) ($this->c['public_url'] ?? '')), '/');
        $blob = $this->encode($this->blob($path));
        if ($public !== '') {
            return $public . '/' . $blob;
        }
        return $this->base() . '/' . rawurlencode((string) $this->c['container']) . '/' . $blob;
    }

    /** Create the container with anonymous read access for blobs (setup helper; 409 = exists). */
    public function createContainer(): void
    {
        $this->request('PUT', '', ['x-ms-blob-public-access' => 'blob'], null, ['restype' => 'container']);
    }

    private function blob(string $path): string
    {
        $prefix = trim((string) ($this->c['prefix'] ?? ''), '/');
        return ($prefix !== '' ? $prefix . '/' : '') . ltrim($path, '/');
    }

    private function encode(string $blob): string
    {
        return implode('/', array_map('rawurlencode', explode('/', $blob)));
    }

    private function base(): string
    {
        $endpoint = rtrim(trim((string) ($this->c['endpoint'] ?? '')), '/');
        return $endpoint !== '' ? $endpoint : 'https://' . $this->c['account'] . '.blob.core.windows.net';
    }

    /**
     * @param array<string, string> $headers
     * @param array<string, string> $query
     */
    private function request(string $method, string $blob, array $headers = [], ?string $file = null, array $query = []): void
    {
        if (!function_exists('curl_init')) {
            throw new \RuntimeException('The PHP curl extension is required for Azure Blob Storage.');
        }
        $account = (string) $this->c['account'];
        $container = (string) $this->c['container'];
        $resourcePath = '/' . rawurlencode($container) . ($blob !== '' ? '/' . $this->encode($blob) : '');
        $base = $this->base();
        $url = $base . $resourcePath . ($query ? '?' . http_build_query($query) : '');
        // With a custom endpoint (Azurite: http://host:10000/<account>) the account is part of the path.
        $basePath = (string) (parse_url($base, PHP_URL_PATH) ?? '');
        $length = $file !== null ? (int) filesize($file) : 0;

        $headers += ['x-ms-date' => gmdate('D, d M Y H:i:s \G\M\T'), 'x-ms-version' => self::VERSION];
        ksort($headers);
        $canonHeaders = '';
        foreach ($headers as $k => $v) {
            $canonHeaders .= strtolower($k) . ':' . trim($v) . "\n";
        }
        // "/<account>" + the URL path (Azurite's URLs already contain the account, so it appears twice).
        $canonResource = '/' . $account . rtrim($basePath, '/') . $resourcePath;
        ksort($query);
        foreach ($query as $k => $v) {
            $canonResource .= "\n" . strtolower($k) . ':' . $v;
        }
        $contentType = $file !== null ? 'application/octet-stream' : '';
        $toSign = implode("\n", [
            $method, '', '', $length > 0 ? (string) $length : '', '', $contentType, '', '', '', '', '', '',
        ]) . "\n" . $canonHeaders . $canonResource;
        $signature = base64_encode(hash_hmac('sha256', $toSign, (string) base64_decode((string) $this->c['key']), true));

        $lines = ['Authorization: SharedKey ' . $account . ':' . $signature];
        foreach ($headers as $k => $v) {
            $lines[] = "$k: $v";
        }
        if ($contentType !== '') {
            $lines[] = 'Content-Type: ' . $contentType;
        }
        $ch = curl_init($url);
        $opts = [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => $lines,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => 300,
        ];
        $fh = null;
        if ($file !== null) {
            $fh = fopen($file, 'rb');
            $opts[CURLOPT_UPLOAD] = true;
            $opts[CURLOPT_INFILE] = $fh;
            $opts[CURLOPT_INFILESIZE] = $length;
        } else {
            $lines[] = 'Content-Length: 0';
            $opts[CURLOPT_HTTPHEADER] = $lines;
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
            throw new \RuntimeException('Could not reach Azure Blob Storage: ' . $error);
        }
        if ($status >= 300 && !($method === 'DELETE' && $status === 404) && !($status === 409 && isset($query['restype']))) {
            $code = preg_match('#<Code>([^<]+)</Code>#', $body, $m) ? $m[1] : "HTTP $status";
            $msg = preg_match('#<Message>([^<]+)</Message>#', $body, $m) ? ': ' . strtok($m[1], "\n") : '';
            throw new \RuntimeException("Azure error $code$msg");
        }
    }
}
