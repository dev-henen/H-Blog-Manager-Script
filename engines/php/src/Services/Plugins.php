<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\HttpException;

/**
 * Installed plugins (plugins/<slug>/plugin.php + plugin.json) and their settings.
 *
 * plugin.json may declare "settings": a list of fields the dashboard shows as a
 * form. Values are stored as the site settings "plugin.<slug>.<key>", so a plugin
 * reads them with $app->setting('plugin.<slug>.<key>'). Field types: text, url,
 * email, textarea, secret (masked, never exported in backups), bool, select
 * (with "options"). Optional per field: label, help, default, max (length).
 */
class Plugins
{
    private const TYPES = ['text', 'url', 'email', 'textarea', 'secret', 'bool', 'select'];
    public const MASK = '********';

    public function __construct(protected readonly Application $app)
    {
    }

    /** @return list<array<string, mixed>> */
    public function all(): array
    {
        $enabled = (array) $this->app->setting('plugins.enabled', []);
        $items = [];
        foreach (glob($this->app->path('plugins/*/plugin.php')) ?: [] as $file) {
            $slug = basename(dirname($file));
            if (!$this->validSlug($slug)) {
                continue;
            }
            $meta = $this->meta($slug);
            $items[] = [
                'slug' => $slug,
                'name' => (string) ($meta['name'] ?? $slug),
                'description' => (string) ($meta['description'] ?? ''),
                'version' => (string) ($meta['version'] ?? ''),
                'author' => (string) ($meta['author'] ?? ''),
                'settings' => $this->fields($slug),
                'values' => $this->values($slug, true),
                'enabled' => in_array($slug, $enabled, true),
            ];
        }
        usort($items, fn ($a, $b) => strcasecmp($a['name'], $b['name']));
        return $items;
    }

    public function exists(string $slug): bool
    {
        return $this->validSlug($slug) && is_file($this->app->path("plugins/$slug/plugin.php"));
    }

    /**
     * The plugin's declared settings, normalised.
     *
     * @return list<array{key:string,label:string,type:string,help:string,default:mixed,options:list<string>,max:int}>
     */
    public function fields(string $slug): array
    {
        $out = [];
        foreach ((array) ($this->meta($slug)['settings'] ?? []) as $f) {
            if (!is_array($f) || !preg_match('/^[a-z][a-z0-9_]{0,40}$/', (string) ($f['key'] ?? ''))) {
                continue;
            }
            $type = in_array($f['type'] ?? 'text', self::TYPES, true) ? (string) ($f['type'] ?? 'text') : 'text';
            $out[] = [
                'key' => (string) $f['key'],
                'label' => (string) ($f['label'] ?? $f['key']),
                'type' => $type,
                'help' => (string) ($f['help'] ?? ''),
                'default' => $f['default'] ?? ($type === 'bool' ? false : ''),
                'options' => array_values(array_map('strval', (array) ($f['options'] ?? []))),
                'max' => max(1, min(20000, (int) ($f['max'] ?? ($type === 'textarea' ? 5000 : 500)))),
            ];
        }
        return $out;
    }

    /** @return array<string, mixed> key => value (secrets masked when $mask) */
    public function values(string $slug, bool $mask = false): array
    {
        $out = [];
        foreach ($this->fields($slug) as $f) {
            $value = $this->app->setting("plugin.$slug.{$f['key']}", $f['default']);
            if ($mask && $f['type'] === 'secret') {
                $value = (string) $value === '' ? '' : self::MASK;
            }
            $out[$f['key']] = $value;
        }
        return $out;
    }

    /**
     * Validate and store the plugin's settings. Fields missing from $input keep
     * their value; a secret sent back as the mask is kept.
     *
     * @param array<string, mixed> $input
     */
    public function save(string $slug, array $input): void
    {
        if (!$this->exists($slug)) {
            throw HttpException::notFound('Plugin not found');
        }
        $values = [];
        $errors = [];
        foreach ($this->fields($slug) as $f) {
            if (!array_key_exists($f['key'], $input)) {
                continue;
            }
            $raw = $input[$f['key']];
            $value = match ($f['type']) {
                'bool' => (bool) $raw,
                'textarea' => mb_substr((string) $raw, 0, $f['max']),
                default => mb_substr(trim((string) $raw), 0, $f['max']),
            };
            if ($f['type'] === 'secret' && $value === self::MASK) {
                continue;
            }
            if ($f['type'] === 'url' && $value !== '' && !preg_match('#^https?://[^\s/]+#i', (string) $value)) {
                $errors[$f['key']] = 'Start with http:// or https://';
            } elseif ($f['type'] === 'email' && $value !== '' && !filter_var($value, FILTER_VALIDATE_EMAIL)) {
                $errors[$f['key']] = 'Enter a valid email';
            } elseif ($f['type'] === 'select' && $f['options'] !== [] && !in_array($value, $f['options'], true)) {
                $errors[$f['key']] = 'Choose one of the options';
            }
            $values["plugin.$slug.{$f['key']}"] = $value;
        }
        if ($errors !== []) {
            throw HttpException::badRequest('Check the highlighted fields.', $errors);
        }
        if ($values !== []) {
            $this->app->settings()->setMany($values);
        }
    }

    /** Setting names that hold plugin secrets (kept out of backups). @return list<string> */
    public function secretSettings(): array
    {
        $out = [];
        foreach (glob($this->app->path('plugins/*/plugin.json')) ?: [] as $file) {
            $slug = basename(dirname($file));
            if (!$this->validSlug($slug)) {
                continue;
            }
            foreach ($this->fields($slug) as $f) {
                if ($f['type'] === 'secret') {
                    $out[] = "plugin.$slug.{$f['key']}";
                }
            }
        }
        return $out;
    }

    /** @return array<string, mixed> */
    private function meta(string $slug): array
    {
        $meta = json_decode((string) @file_get_contents($this->app->path("plugins/$slug/plugin.json")), true);
        return is_array($meta) ? $meta : [];
    }

    private function validSlug(string $slug): bool
    {
        return (bool) preg_match('/^[a-z0-9_-]{1,64}$/i', $slug);
    }
}
