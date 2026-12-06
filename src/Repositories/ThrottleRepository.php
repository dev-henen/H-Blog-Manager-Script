<?php

declare(strict_types=1);

namespace App\Repositories;

use App\Core\Application;
use App\Core\HttpException;

/**
 * Fixed-window rate limiting backed by the `throttle` table.
 * Used for logins, password resets, OTP checks and newsletter sign-ups.
 */
final class ThrottleRepository
{
    public function __construct(private readonly Application $app)
    {
    }

    public function tooMany(string $key, int $maxHits): bool
    {
        $row = $this->app->db()->one('SELECT hits, reset_at FROM throttle WHERE `key` = ?', [$this->key($key)]);
        return $row !== null && (int) $row['reset_at'] > time() && (int) $row['hits'] >= $maxHits;
    }

    public function hit(string $key, int $decaySeconds): void
    {
        $now = time();
        $this->app->db()->run(
            'INSERT INTO throttle (`key`, hits, reset_at) VALUES (?, 1, ?)
             ON DUPLICATE KEY UPDATE
                hits = IF(reset_at <= ?, 1, hits + 1),
                reset_at = IF(reset_at <= ?, VALUES(reset_at), reset_at)',
            [$this->key($key), $now + $decaySeconds, $now, $now]
        );
    }

    public function clear(string $key): void
    {
        $this->app->db()->delete('throttle', ['key' => $this->key($key)]);
    }

    /** Hit, and throw 429 once the limit is exceeded. */
    public function guard(string $key, int $maxHits, int $decaySeconds): void
    {
        if ($this->tooMany($key, $maxHits)) {
            throw new HttpException(429);
        }
        $this->hit($key, $decaySeconds);
    }

    public function prune(): void
    {
        $this->app->db()->run('DELETE FROM throttle WHERE reset_at < ?', [time()]);
    }

    private function key(string $key): string
    {
        return substr(hash('sha256', $key), 0, 64);
    }
}
