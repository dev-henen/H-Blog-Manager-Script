<?php

declare(strict_types=1);

namespace App\Core\Cache;

/** Raw key/value storage behind App\Core\Cache. Values are strings. */
interface CacheStore
{
    public function get(string $key): ?string;

    public function set(string $key, string $value, int $ttl = 0): void;

    public function delete(string $key): void;

    /** Atomically increment an integer counter and return the new value. */
    public function increment(string $key): int;

    /** Remove every entry owned by this site. Returns the number removed when known. */
    public function clear(): int;

    /** @return array<string, mixed> driver name and usage numbers for the dashboard */
    public function stats(): array;
}
