<?php

declare(strict_types=1);

namespace App\Support;

/**
 * Turns database rows into the shape used by theme templates and the public
 * JSON API, so both always expose the same fields.
 */
final class Presenter
{
    public const PLACEHOLDER_IMAGE = '/images/placeholder.svg';

    private static string $dateFormat = 'M j, Y';
    private static ?\DateTimeZone $timezone = null;

    /** Called once per request with the site settings. */
    public static function configure(string $dateFormat, string $timezone): void
    {
        self::$dateFormat = $dateFormat !== '' ? $dateFormat : 'M j, Y';
        try {
            self::$timezone = new \DateTimeZone($timezone);
        } catch (\Exception) {
            self::$timezone = new \DateTimeZone('UTC');
        }
    }

    /** Format a UTC database datetime in the site timezone and date format. */
    public static function date(?string $utc, ?string $format = null): string
    {
        if ($utc === null || $utc === '') {
            return '';
        }
        $dt = new \DateTimeImmutable($utc, new \DateTimeZone('UTC'));
        return $dt->setTimezone(self::$timezone ?? new \DateTimeZone('UTC'))->format($format ?? self::$dateFormat);
    }

    /** @param array<string, mixed> $row */
    public static function post(array $row, bool $full = false): array
    {
        $content = (string) ($row['content'] ?? $row['content_head'] ?? '');
        $excerpt = trim((string) ($row['excerpt'] ?? '')) ?: Str::excerpt($content, 200);
        $published = $row['published_at'] ?? $row['created_at'] ?? null;
        $out = [
            'id' => (int) $row['id'],
            'title' => (string) $row['title'],
            'slug' => (string) $row['slug'],
            'url' => '/read/' . $row['slug'],
            'excerpt' => $excerpt,
            'image' => (string) ($row['image'] ?? '') ?: self::PLACEHOLDER_IMAGE,
            'has_image' => !empty($row['image']),
            'date' => self::date($published),
            'published_at' => $published ? gmdate('Y-m-d\TH:i:s\Z', (int) strtotime($published . ' UTC')) : null,
            'updated_at' => isset($row['updated_at']) ? gmdate('Y-m-d\TH:i:s\Z', (int) strtotime($row['updated_at'] . ' UTC')) : null,
            'featured' => (bool) ($row['featured'] ?? false),
            'views' => (int) ($row['views'] ?? 0),
            'author' => ['name' => (string) ($row['author_name'] ?? '')],
            'tags' => array_map(
                fn ($t) => ['name' => $t['name'], 'slug' => $t['slug'], 'url' => '/tag/' . $t['slug']],
                $row['tags'] ?? []
            ),
            'meta_description' => (string) ($row['meta_description'] ?? '') ?: Str::excerpt($content, 160),
            // Site-type values keyed by field key (e.g. prep_time, price). An array so
            // Twig can loop over it; the public API sends it as a JSON object.
            'fields' => \App\Services\PostService::decodeFields($row['fields'] ?? null),
        ];
        if ($full) {
            $out['content'] = $content;
            $out['reading_time'] = Str::readingTime($content);
        }
        return $out;
    }

    /** @param list<array<string, mixed>> $rows */
    public static function posts(array $rows): array
    {
        return array_map(fn ($r) => self::post($r), $rows);
    }

    /** @param array<string, mixed> $row */
    public static function page(array $row, bool $full = true): array
    {
        $out = [
            'id' => (int) $row['id'],
            'title' => (string) $row['title'],
            'slug' => (string) $row['slug'],
            'url' => '/p/' . $row['slug'],
            'meta_description' => (string) ($row['meta_description'] ?? '') ?: Str::excerpt((string) ($row['content'] ?? ''), 160),
            'updated_at' => isset($row['updated_at']) ? gmdate('Y-m-d\TH:i:s\Z', (int) strtotime($row['updated_at'] . ' UTC')) : null,
        ];
        if ($full) {
            $out['content'] = (string) ($row['content'] ?? '');
        }
        return $out;
    }

    /** Pagination block for templates and API responses. */
    public static function pagination(int $page, int $pages, int $total, string $baseUrl, string $param = 'page'): array
    {
        $sep = str_contains($baseUrl, '?') ? '&' : '?';
        $link = fn (int $p) => $p === 1 ? $baseUrl : $baseUrl . $sep . $param . '=' . $p;
        return [
            'page' => $page,
            'pages' => $pages,
            'total' => $total,
            'previous' => $page > 1 ? $link($page - 1) : null,
            'next' => $page < $pages ? $link($page + 1) : null,
        ];
    }
}
