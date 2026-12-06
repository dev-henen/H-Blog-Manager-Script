<?php

declare(strict_types=1);

namespace App\Core;

/**
 * Event + filter hooks: the extension point for plugins.
 *
 *   $hooks->on('post.published', fn (array $post) => ...);          // action
 *   $hooks->filter('render.html', fn (string $html) => $html . ''); // filter
 *
 * Built-in hook names are listed in README.md ("Plugins").
 */
final class Hooks
{
    /** @var array<string, array<int, list<callable>>> */
    private array $listeners = [];

    public function on(string $event, callable $listener, int $priority = 10): void
    {
        $this->listeners[$event][$priority][] = $listener;
    }

    /** Alias of on(), reads better for filters. */
    public function filter(string $name, callable $listener, int $priority = 10): void
    {
        $this->on($name, $listener, $priority);
    }

    public function dispatch(string $event, mixed ...$args): void
    {
        foreach ($this->sorted($event) as $listener) {
            try {
                $listener(...$args);
            } catch (\Throwable $e) {
                // A broken plugin must never take the site down.
                error_log("[penrook] hook '$event' failed: " . $e->getMessage());
            }
        }
    }

    public function apply(string $name, mixed $value, mixed ...$args): mixed
    {
        foreach ($this->sorted($name) as $listener) {
            try {
                $value = $listener($value, ...$args);
            } catch (\Throwable $e) {
                error_log("[penrook] filter '$name' failed: " . $e->getMessage());
            }
        }
        return $value;
    }

    public function has(string $event): bool
    {
        return !empty($this->listeners[$event]);
    }

    /** @return list<callable> */
    private function sorted(string $event): array
    {
        if (empty($this->listeners[$event])) {
            return [];
        }
        ksort($this->listeners[$event]);
        return array_merge(...array_values($this->listeners[$event]));
    }
}
