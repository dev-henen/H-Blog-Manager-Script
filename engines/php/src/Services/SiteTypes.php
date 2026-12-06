<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\HttpException;
use App\Repositories\ActivityRepository;
use App\Repositories\PageRepository;
use App\Support\Fields;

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
        return Fields::validate($type['fields'], $input);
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

    /** @param array<string, mixed> $def */
    private function normalize(string $slug, array $def): array
    {
        // Site types use every field type except relation (that one links feature items).
        $fields = Fields::normalize((array) ($def['fields'] ?? []), self::FIELD_TYPES);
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
