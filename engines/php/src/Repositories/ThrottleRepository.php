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
        $db = $this->app->db();
        $row = $db->one('SELECT hits, reset_at FROM throttle WHERE ' . $db->dialect()->quote('key') . ' = ?', [$this->key($key)]);
        return $row !== null && (int) $row['reset_at'] > time() && (int) $row['hits'] >= $maxHits;
    }

    public function hit(string $key, int $decaySeconds): void
    {
        $now = time();
        $db = $this->app->db();
        $d = $db->dialect();
        $hits = $d->current('throttle', 'hits');
        $reset = $d->current('throttle', 'reset_at');
        // A new window starts when the old one has expired; otherwise count up.
        $sql = $d->upsert('throttle', ['key', 'hits', 'reset_at'], ['key'], [
            'hits' => "CASE WHEN $reset <= :now1 THEN 1 ELSE $hits + 1 END",
            'reset_at' => "CASE WHEN $reset <= :now2 THEN " . $d->excluded('reset_at') . " ELSE $reset END",
        ]);
        $db->run($sql, ['key' => $this->key($key), 'hits' => 1, 'reset_at' => $now + $decaySeconds, 'now1' => $now, 'now2' => $now]);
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
