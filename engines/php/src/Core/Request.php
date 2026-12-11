<?php

declare(strict_types=1);

namespace App\Core;

final class Request
{
    /** @var array<string, string> */
    public array $params = [];

    private ?array $json = null;

    /**
     * @param array<string, mixed> $query
     * @param array<string, mixed> $post
     * @param array<string, mixed> $server
     * @param array<string, mixed> $cookies
     * @param array<string, mixed> $files
     */
    public function __construct(
        public readonly string $method,
        public readonly string $path,
        public readonly array $query,
        public readonly array $post,
        public readonly array $server,
        public readonly array $cookies,
        public readonly array $files,
        private readonly string $body = '',
    ) {
    }

    public static function fromGlobals(): self
    {
        $uri = $_SERVER['REQUEST_URI'] ?? '/';
        $path = rawurldecode(parse_url($uri, PHP_URL_PATH) ?: '/');
        $path = '/' . trim($path, '/');

        $method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
        $body = in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true)
            && !str_starts_with((string) ($_SERVER['CONTENT_TYPE'] ?? ''), 'multipart/')
            ? (string) file_get_contents('php://input')
            : '';

        return new self($method, $path, $_GET, $_POST, $_SERVER, $_COOKIE, $_FILES, $body);
    }

    public function input(string $key, mixed $default = null): mixed
    {
        $json = $this->json();
        return $json[$key] ?? $this->post[$key] ?? $this->query[$key] ?? $default;
    }

    public function has(string $key): bool
    {
        return array_key_exists($key, $this->json()) || array_key_exists($key, $this->post) || array_key_exists($key, $this->query);
    }

    public function string(string $key, string $default = ''): string
    {
        $value = $this->input($key, $default);
        return is_scalar($value) ? trim((string) $value) : $default;
    }

    public function int(string $key, int $default = 0): int
    {
        $value = $this->input($key, $default);
        return is_numeric($value) ? (int) $value : $default;
    }

    public function bool(string $key, bool $default = false): bool
    {
        $value = $this->input($key, $default);
        if (is_bool($value)) {
            return $value;
        }
        return in_array(strtolower((string) $value), ['1', 'true', 'on', 'yes'], true);
    }

    /** @return array<string, mixed> */
    public function all(): array
    {
        return array_merge($this->query, $this->post, $this->json());
    }

    /** @return array<string, mixed> */
    public function json(): array
    {
        if ($this->json === null) {
            $this->json = [];
            if ($this->body !== '' && str_contains((string) ($this->server['CONTENT_TYPE'] ?? ''), 'json')) {
                $decoded = json_decode($this->body, true);
                $this->json = is_array($decoded) ? $decoded : [];
            }
        }
        return $this->json;
    }

    public function param(string $name, string $default = ''): string
    {
        return $this->params[$name] ?? $default;
    }

    public function header(string $name): ?string
    {
        $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
        return $this->server[$key] ?? null;
    }

    public function isSecure(): bool
    {
        return (!empty($this->server['HTTPS']) && $this->server['HTTPS'] !== 'off')
            || ($this->server['SERVER_PORT'] ?? null) == 443
            || ($this->viaLocalProxy() && strtolower(trim(explode(',', (string) ($this->server['HTTP_X_FORWARDED_PROTO'] ?? ''))[0])) === 'https');
    }

    /**
     * True when the request came through a proxy on this machine (a web server or tunnel in front of PHP, such as
     * Penrook Server's Caddy and cloudflared). Only then are X-Forwarded-* headers believed: a visitor cannot make
     * their request come from this machine's loopback address.
     */
    public function viaLocalProxy(): bool
    {
        $remote = (string) ($this->server['REMOTE_ADDR'] ?? '');
        return $remote === '::1' || str_starts_with($remote, '127.');
    }

    public function host(): string
    {
        return (string) ($this->server['HTTP_HOST'] ?? 'localhost');
    }

    public function baseUrl(): string
    {
        return ($this->isSecure() ? 'https' : 'http') . '://' . $this->host();
    }

    public function ip(): string
    {
        $remote = (string) ($this->server['REMOTE_ADDR'] ?? '0.0.0.0');
        // Forwarded headers are client-controlled, so they count only behind a proxy on this machine, and only the
        // rightmost address that is not this machine's: proxies add the address they saw at the end, so anything a
        // visitor put in the header themselves is further left.
        if ($this->viaLocalProxy() && !empty($this->server['HTTP_X_FORWARDED_FOR'])) {
            foreach (array_reverse(array_map('trim', explode(',', (string) $this->server['HTTP_X_FORWARDED_FOR']))) as $candidate) {
                if (filter_var($candidate, FILTER_VALIDATE_IP) && $candidate !== '::1' && !str_starts_with($candidate, '127.')) {
                    return $candidate;
                }
            }
        }
        return $remote;
    }

    public function userAgent(): string
    {
        return substr((string) ($this->server['HTTP_USER_AGENT'] ?? ''), 0, 500);
    }

    public function wantsJson(): bool
    {
        return str_contains((string) $this->header('Accept'), 'application/json')
            || str_starts_with($this->path, '/api/')
            || str_starts_with($this->path, '/dashboard/api/');
    }

    public function fullUri(): string
    {
        return (string) ($this->server['REQUEST_URI'] ?? $this->path);
    }

    /**
     * True when the request comes from this site (Origin/Referer match Host).
     * Used as CSRF defence for the public forms that themes render.
     */
    public function isSameOrigin(): bool
    {
        $source = $this->header('Origin') ?? $this->header('Referer');
        if ($source === null || $source === '' || $source === 'null') {
            return false;
        }
        $host = parse_url($source, PHP_URL_HOST);
        $port = parse_url($source, PHP_URL_PORT);
        $origin = $host . ($port ? ':' . $port : '');
        return strcasecmp($origin, $this->host()) === 0;
    }

    /** @return array<string, mixed>|null */
    public function file(string $key): ?array
    {
        $file = $this->files[$key] ?? null;
        return is_array($file) ? $file : null;
    }

    /**
     * Normalises single and multiple file inputs into a flat list.
     *
     * @return list<array{name:string,type:string,tmp_name:string,error:int,size:int}>
     */
    public function fileList(string $key): array
    {
        $file = $this->files[$key] ?? null;
        if (!is_array($file) || !isset($file['name'])) {
            return [];
        }
        if (!is_array($file['name'])) {
            return [$file];
        }
        $list = [];
        foreach (array_keys($file['name']) as $i) {
            $list[] = [
                'name' => $file['name'][$i],
                'type' => $file['type'][$i],
                'tmp_name' => $file['tmp_name'][$i],
                'error' => $file['error'][$i],
                'size' => $file['size'][$i],
            ];
        }
        return $list;
    }
}
