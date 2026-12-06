<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\HttpException;
use App\Repositories\ActivityRepository;
use App\Repositories\PageRepository;

/**
 * Site types (blog, recipes, events, portfolio…) from shared/site-types/*.json.
 *
 * A type gives posts extra structured fields, renames "posts" in the
 * dashboard (e.g. "Recipes") and suggests starter pages and themes.
 * Plugins can add or change types with the `site_types` filter.
 */
final class SiteTypes
{
    public const DEFAULT = 'blog';

    public const FIELD_TYPES = ['text', 'textarea', 'number', 'url', 'date', 'datetime', 'select', 'list', 'bool', 'media', 'gallery'];

    /** @var array<string, array<string, mixed>>|null */
    private ?array $types = null;

    public function __construct(private readonly Application $app)
    {
    }

    /** @return array<string, array<string, mixed>> slug => definition, sorted with "blog" first */
    public function all(): array
    {
        if ($this->types !== null) {
            return $this->types;
        }
        $types = [];
        foreach (glob($this->app->path('shared/site-types/*.json')) ?: [] as $file) {
            $def = json_decode((string) file_get_contents($file), true);
            if (is_array($def)) {
                $def['slug'] ??= pathinfo($file, PATHINFO_FILENAME);
                $types[(string) $def['slug']] = $def;
            }
        }
        $types = (array) $this->app->hooks()->apply('site_types', $types);
        $out = [];
        foreach ($types as $slug => $def) {
            if (is_array($def) && preg_match('/^[a-z0-9-]{1,40}$/', (string) $slug)) {
                $out[(string) $slug] = $this->normalize((string) $slug, $def);
            }
        }
        uksort($out, fn ($a, $b) => [$a !== self::DEFAULT, $out[$a]['name']] <=> [$b !== self::DEFAULT, $out[$b]['name']]);
        return $this->types = $out;
    }

    /** Short form for pickers (no pages). @return list<array<string, mixed>> */
    public function summaries(): array
    {
        return array_values(array_map(fn ($t) => [
            'slug' => $t['slug'],
            'name' => $t['name'],
            'icon' => $t['icon'],
            'description' => $t['description'],
            'labels' => $t['labels'],
            'fields' => array_map(fn ($f) => $f['label'], $t['fields']),
            'recommended_themes' => $t['recommended_themes'],
        ], $this->all()));
    }

    /** @return array<string, mixed>|null */
    public function get(string $slug): ?array
    {
        return $this->all()[$slug] ?? null;
    }

    /** The active site type (setting `site.type`), falling back to "blog". */
    public function current(): array
    {
        $slug = (string) $this->app->setting('site.type', self::DEFAULT);
        return $this->get($slug) ?? $this->get(self::DEFAULT) ?? $this->normalize(self::DEFAULT, ['name' => 'Blog']);
    }

    /**
     * Validate post field values against a type's field definitions.
     *
     * Values for keys the type does not define are dropped, so callers should
     * merge the result over the post's stored fields to keep values from
     * another type (switching types must not lose data).
     *
     * @param array<string, mixed> $input
     * @return array{0: array<string, mixed>, 1: array<string, string>} [clean values, errors keyed "fields.<key>"]
     */
    public function validate(array $input, ?array $type = null): array
    {
        $type ??= $this->current();
        $clean = [];
        $errors = [];
        foreach ($type['fields'] as $field) {
            $key = $field['key'];
            $raw = $input[$key] ?? null;
            try {
                $value = $this->cleanValue($field, $raw);
            } catch (\InvalidArgumentException $e) {
                $errors['fields.' . $key] = $e->getMessage();
                continue;
            }
            if (!empty($field['required']) && ($value === null || $value === '' || $value === [])) {
                $errors['fields.' . $key] = $field['label'] . ' is required.';
                continue;
            }
            if ($value !== null) {
                $clean[$key] = $value;
            }
        }
        return [$clean, $errors];
    }

    /**
     * Switch the site to a type and create its starter pages that don't exist yet.
     *
     * @return array{type: array<string, mixed>, created: list<string>}
     */
    public function apply(string $slug, bool $createPages = true): array
    {
        $type = $this->get($slug) ?? throw HttpException::badRequest('Unknown site type.');
        $this->app->settings()->setMany(['site.type' => $slug]);
        $created = [];
        if ($createPages) {
            $pages = $this->app->get(PageRepository::class);
            $md = $this->app->get(Markdown::class);
            foreach ($type['pages'] as $page) {
                if ($pages->findBySlug($page['slug'], false) !== null) {
                    continue;
                }
                $pages->create([
                    'title' => $page['title'],
                    'slug' => $page['slug'],
                    'content_md' => $page['content'],
                    'content' => $md->toHtml($page['content']),
                ]);
                $created[] = $page['title'];
            }
        }
        $this->app->cache()->flush();
        $this->app->get(ActivityRepository::class)->log('site.type', $type['name']);
        return ['type' => $type, 'created' => $created];
    }

    /** @param array<string, mixed> $field */
    private function cleanValue(array $field, mixed $raw): mixed
    {
        $type = $field['type'];
        if ($type === 'bool') {
            return $raw === null ? null : filter_var($raw, FILTER_VALIDATE_BOOLEAN);
        }
        if ($type === 'list' || $type === 'gallery') {
            $items = is_array($raw) ? $raw : preg_split('/\r?\n/', (string) $raw);
            $items = array_values(array_filter(array_map(fn ($v) => trim(is_scalar($v) ? (string) $v : ''), $items ?: []), fn ($v) => $v !== ''));
            if ($items === []) {
                return null;
            }
            if (count($items) > 200) {
                throw new \InvalidArgumentException('Use at most 200 items.');
            }
            if ($type === 'gallery') {
                return array_map(fn ($u) => $this->cleanUrl($u, true), $items);
            }
            return array_map(fn ($v) => mb_substr($v, 0, 500), $items);
        }
        if (is_array($raw) || is_object($raw)) {
            throw new \InvalidArgumentException('Unexpected value.');
        }
        $value = trim((string) $raw);
        if ($value === '') {
            return null;
        }
        switch ($type) {
            case 'textarea':
                return mb_substr(str_replace("\r\n", "\n", $value), 0, 10000);
            case 'number':
                if (!is_numeric($value)) {
                    throw new \InvalidArgumentException('Enter a number.');
                }
                $n = $value + 0;
                if (isset($field['min']) && $n < $field['min']) {
                    throw new \InvalidArgumentException('Must be at least ' . $field['min'] . '.');
                }
                if (isset($field['max']) && $n > $field['max']) {
                    throw new \InvalidArgumentException('Must be at most ' . $field['max'] . '.');
                }
                return $n;
            case 'url':
                return $this->cleanUrl($value, false);
            case 'media':
                return $this->cleanUrl($value, true);
            case 'date':
                $d = \DateTimeImmutable::createFromFormat('!Y-m-d', $value);
                if ($d === false || $d->format('Y-m-d') !== $value) {
                    throw new \InvalidArgumentException('Use the format YYYY-MM-DD.');
                }
                return $value;
            case 'datetime':
                // Stored as entered, in the site's timezone (YYYY-MM-DDTHH:MM).
                $value = substr(str_replace(' ', 'T', $value), 0, 16);
                $d = \DateTimeImmutable::createFromFormat('!Y-m-d\TH:i', $value);
                if ($d === false || $d->format('Y-m-d\TH:i') !== $value) {
                    throw new \InvalidArgumentException('Pick a date and time.');
                }
                return $value;
            case 'select':
                if (!in_array($value, $field['options'], true)) {
                    throw new \InvalidArgumentException('Choose one of: ' . implode(', ', $field['options']) . '.');
                }
                return $value;
            default: // text
                return mb_substr(preg_replace('/\s+/u', ' ', $value) ?? $value, 0, 500);
        }
    }

    private function cleanUrl(string $value, bool $allowRelative): string
    {
        $value = trim($value);
        $ok = preg_match('#^https?://[^\s/]+#i', $value)
            || ($allowRelative && preg_match('#^/[^/\s]#', $value))
            || preg_match('#^mailto:\S+@\S+$#i', $value) && !$allowRelative;
        if (!$ok) {
            throw new \InvalidArgumentException($allowRelative ? 'Pick a file from Media or enter a full URL.' : 'Start the link with https://');
        }
        return mb_substr($value, 0, 1000);
    }

    /** @param array<string, mixed> $def */
    private function normalize(string $slug, array $def): array
    {
        $fields = [];
        foreach ((array) ($def['fields'] ?? []) as $f) {
            if (!is_array($f) || !preg_match('/^[a-z][a-z0-9_]{0,39}$/', (string) ($f['key'] ?? ''))) {
                continue;
            }
            $type = in_array($f['type'] ?? 'text', self::FIELD_TYPES, true) ? (string) $f['type'] : 'text';
            $field = [
                'key' => (string) $f['key'],
                'label' => (string) ($f['label'] ?? $f['key']),
                'type' => $type,
                'help' => (string) ($f['help'] ?? ''),
                'required' => !empty($f['required']),
            ];
            if ($type === 'select') {
                $field['options'] = array_values(array_map('strval', (array) ($f['options'] ?? [])));
            }
            if ($type === 'number') {
                foreach (['min', 'max'] as $k) {
                    if (isset($f[$k]) && is_numeric($f[$k])) {
                        $field[$k] = $f[$k] + 0;
                    }
                }
            }
            if (in_array($type, ['media', 'gallery'], true)) {
                $field['accept'] = in_array($f['accept'] ?? 'image', ['image', 'video', 'audio', 'any'], true) ? (string) ($f['accept'] ?? 'image') : 'image';
            }
            if (array_key_exists('default', $f)) {
                $field['default'] = $f['default'];
            }
            $fields[] = $field;
        }
        $pages = [];
        foreach ((array) ($def['pages'] ?? []) as $p) {
            if (is_array($p) && !empty($p['title']) && preg_match('/^[a-z0-9-]{1,120}$/', (string) ($p['slug'] ?? ''))) {
                $pages[] = ['title' => (string) $p['title'], 'slug' => (string) $p['slug'], 'content' => (string) ($p['content'] ?? '')];
            }
        }
        $labels = (array) ($def['labels'] ?? []);
        return [
            'slug' => $slug,
            'name' => (string) ($def['name'] ?? ucfirst($slug)),
            'icon' => (string) ($def['icon'] ?? ''),
            'description' => (string) ($def['description'] ?? ''),
            'labels' => [
                'post' => (string) ($labels['post'] ?? 'Post'),
                'posts' => (string) ($labels['posts'] ?? 'Posts'),
            ],
            'fields' => $fields,
            'pages' => $pages,
            'recommended_themes' => array_values(array_map('strval', (array) ($def['recommended_themes'] ?? []))),
        ];
    }
}
