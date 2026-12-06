<?php

declare(strict_types=1);

namespace App\Services\Media;

/**
 * Any S3-compatible object storage: Amazon S3, Cloudflare R2, Backblaze B2,
 * DigitalOcean Spaces, Wasabi, MinIO… Requests are signed with AWS
 * Signature V4 using curl, so no SDK is needed.
 *
 * Config: endpoint (https://s3.us-east-1.amazonaws.com, https://<id>.r2.cloudflarestorage.com…),
 * region ("auto" for R2), bucket, key, secret, path_style (bool), prefix,
 * public_url (custom domain or CDN in front of the bucket), acl_public (bool).
 */
final class S3Storage implements Storage
{
    /** @param array<string, mixed> $c */
    public function __construct(private readonly array $c)
    {
        foreach (['endpoint', 'bucket', 'key', 'secret'] as $k) {
            if (trim((string) ($c[$k] ?? '')) === '') {
                throw new \InvalidArgumentException("S3 storage needs a $k.");
            }
        }
    }

    public function name(): string
    {
        return 's3';
    }

    public function put(string $localFile, string $path, string $mime): void
    {
        $headers = [
            'content-type' => $mime ?: 'application/octet-stream',
            'cache-control' => 'public, max-age=31536000, immutable',
        ];
        if (!empty($this->c['acl_public'])) {
            $headers['x-amz-acl'] = 'public-read';
        }
        $this->request('PUT', $this->objectKey($path), $headers, $localFile);
    }

    public function delete(string $path): void
    {
        $this->request('DELETE', $this->objectKey($path));
    }

    public function url(string $path, string $mime = ''): string
    {
        $key = $this->encodeKey($this->objectKey($path));
        $public = rtrim(trim((string) ($this->c['public_url'] ?? '')), '/');
        if ($public !== '') {
            return $public . '/' . $key;
        }
        [$base] = $this->location($this->objectKey($path));
        return $base;
    }

    private function objectKey(string $path): string
    {
        $prefix = trim((string) ($this->c['prefix'] ?? ''), '/');
        return ($prefix !== '' ? $prefix . '/' : '') . ltrim($path, '/');
    }

    private function encodeKey(string $key): string
    {
        return implode('/', array_map('rawurlencode', explode('/', $key)));
    }

    /** @return array{0:string,1:string,2:string} [url, host header, canonical uri] */
    private function location(string $key): array
    {
        $endpoint = rtrim(trim((string) $this->c['endpoint']), '/');
        if (!preg_match('#^https?://#i', $endpoint)) {
            $endpoint = 'https://' . $endpoint;
        }
        $p = parse_url($endpoint);
        $scheme = $p['scheme'] ?? 'https';
        $host = (string) ($p['host'] ?? '');
        $port = isset($p['port']) ? ':' . $p['port'] : '';
        $bucket = (string) $this->c['bucket'];
        $encoded = $this->encodeKey($key);
        if (!empty($this->c['path_style'])) {
            $uri = '/' . rawurlencode($bucket) . '/' . $encoded;
            return ["$scheme://$host$port$uri", $host . $port, $uri];
        }
        $uri = '/' . $encoded;
        return ["$scheme://$bucket.$host$port$uri", "$bucket.$host$port", $uri];
    }

    /** @param array<string, string> $headers */
    private function request(string $method, string $key, array $headers = [], ?string $file = null): void
    {
        if (!function_exists('curl_init')) {
            throw new \RuntimeException('The PHP curl extension is required for S3 storage.');
        }
        [$url, $host, $uri] = $this->location($key);
        $payloadHash = $file !== null ? (string) hash_file('sha256', $file) : hash('sha256', '');
        $amzDate = gmdate('Ymd\THis\Z');
        $date = substr($amzDate, 0, 8);
        $region = trim((string) ($this->c['region'] ?? '')) ?: 'us-east-1';

        $headers += ['host' => $host, 'x-amz-content-sha256' => $payloadHash, 'x-amz-date' => $amzDate];
        ksort($headers);
        $canonicalHeaders = '';
        foreach ($headers as $k => $v) {
            $canonicalHeaders .= strtolower($k) . ':' . trim($v) . "\n";
        }
        $signedHeaders = implode(';', array_map('strtolower', array_keys($headers)));
        $canonical = "$method\n$uri\n\n$canonicalHeaders\n$signedHeaders\n$payloadHash";
        $scope = "$date/$region/s3/aws4_request";
        $toSign = "AWS4-HMAC-SHA256\n$amzDate\n$scope\n" . hash('sha256', $canonical);
        $kDate = hash_hmac('sha256', $date, 'AWS4' . $this->c['secret'], true);
        $kRegion = hash_hmac('sha256', $region, $kDate, true);
        $kService = hash_hmac('sha256', 's3', $kRegion, true);
        $kSigning = hash_hmac('sha256', 'aws4_request', $kService, true);
        $signature = hash_hmac('sha256', $toSign, $kSigning);
        $headers['authorization'] = "AWS4-HMAC-SHA256 Credential={$this->c['key']}/$scope, SignedHeaders=$signedHeaders, Signature=$signature";

        $ch = curl_init($url);
        $lines = [];
        foreach ($headers as $k => $v) {
            if ($k !== 'host') {
                $lines[] = "$k: $v";
            }
        }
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
            throw new \RuntimeException('Could not reach the storage server: ' . $error);
        }
        if ($status >= 300 && !($method === 'DELETE' && $status === 404)) {
            $code = preg_match('#<Code>([^<]+)</Code>#', $body, $m) ? $m[1] : "HTTP $status";
            $msg = preg_match('#<Message>([^<]+)</Message>#', $body, $m) ? ': ' . $m[1] : '';
            throw new \RuntimeException("Storage error $code$msg");
        }
    }
}
