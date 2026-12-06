<?php

declare(strict_types=1);

namespace App\Core\Cache;

/**
 * Redis cache. Uses the phpredis extension when installed (fastest) and
 * falls back to Predis (pure PHP, bundled) everywhere else.
 * All keys are prefixed so several sites can share one Redis server.
 */
final class RedisStore implements CacheStore
{
    private \Redis|\Predis\Client|null $client = null;
    private string $prefix;

    /** @param array{host?:string,port?:int,password?:string,database?:int,prefix?:string,timeout?:float,scheme?:string} $config */
    public function __construct(private readonly array $config)
    {
        $this->prefix = (string) ($config['prefix'] ?? 'penrook:');
    }

    public function client(): \Redis|\Predis\Client
    {
        if ($this->client !== null) {
            return $this->client;
        }
        $host = (string) ($this->config['host'] ?? '127.0.0.1');
        $port = (int) ($this->config['port'] ?? 6379);
        $password = (string) ($this->config['password'] ?? '');
        $database = (int) ($this->config['database'] ?? 0);
        $timeout = (float) ($this->config['timeout'] ?? 1.5);

        if (extension_loaded('redis')) {
            $redis = new \Redis();
            $redis->connect($host, $port, $timeout);
            if ($password !== '') {
                $redis->auth($password);
            }
            $redis->select($database);
            return $this->client = $redis;
        }
        $params = [
            'scheme' => (string) ($this->config['scheme'] ?? 'tcp'),
            'host' => $host,
            'port' => $port,
            'database' => $database,
            'timeout' => $timeout,
            'read_write_timeout' => $timeout,
        ];
        if ($password !== '') {
            $params['password'] = $password;
        }
        $client = new \Predis\Client($params);
        $client->connect();
        return $this->client = $client;
    }

    public function get(string $key): ?string
    {
        $value = $this->client()->get($this->prefix . $key);
        return $value === false || $value === null ? null : (string) $value;
    }

    public function set(string $key, string $value, int $ttl = 0): void
    {
        $ttl > 0
            ? $this->client()->setex($this->prefix . $key, $ttl, $value)
            : $this->client()->set($this->prefix . $key, $value);
    }

    public function delete(string $key): void
    {
        $this->client()->del($this->prefix . $key);
    }

    public function increment(string $key): int
    {
        return (int) $this->client()->incr($this->prefix . $key);
    }

    /** Deletes only this site's keys (SCAN by prefix, never FLUSHDB). */
    public function clear(): int
    {
        $client = $this->client();
        $count = 0;
        $pattern = $this->prefix . '*';
        if ($client instanceof \Redis) {
            $client->setOption(\Redis::OPT_SCAN, \Redis::SCAN_RETRY);
            $it = null;
            while (($keys = $client->scan($it, $pattern, 500)) !== false) {
                if ($keys) {
                    $count += (int) $client->del($keys);
                }
            }
            return $count;
        }
        foreach (new \Predis\Collection\Iterator\Keyspace($client, $pattern, 500) as $key) {
            $count += (int) $client->del([$key]);
        }
        return $count;
    }

    public function stats(): array
    {
        $info = $this->client()->info();
        // phpredis returns a flat array; Predis groups by section.
        $flat = [];
        foreach ((array) $info as $k => $v) {
            if (is_array($v)) {
                $flat += $v;
            } else {
                $flat[$k] = $v;
            }
        }
        $hits = (int) ($flat['keyspace_hits'] ?? 0);
        $misses = (int) ($flat['keyspace_misses'] ?? 0);
        return [
            'driver' => 'redis',
            'client' => extension_loaded('redis') ? 'phpredis' : 'predis',
            'version' => (string) ($flat['redis_version'] ?? ''),
            'memory' => (string) ($flat['used_memory_human'] ?? ''),
            'hit_rate' => $hits + $misses > 0 ? round($hits / ($hits + $misses) * 100, 1) : null,
            'uptime_days' => (int) ($flat['uptime_in_days'] ?? 0),
            'location' => ($this->config['host'] ?? '127.0.0.1') . ':' . ($this->config['port'] ?? 6379) . ' db ' . ($this->config['database'] ?? 0),
        ];
    }
}
