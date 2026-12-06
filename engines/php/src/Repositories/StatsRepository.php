<?php

declare(strict_types=1);

namespace App\Repositories;

use App\Core\Application;

final class StatsRepository
{
    public function __construct(private readonly Application $app)
    {
    }

    /** @return array<string, int> */
    public function totals(?int $authorId = null): array
    {
        $db = $this->app->db();
        $authorSql = $authorId ? ' AND author_id = ' . (int) $authorId : '';
        $posts = $db->one(
            "SELECT COUNT(*) AS total,
                    SUM(status = 'published') AS published,
                    SUM(status = 'draft') AS drafts,
                    SUM(status = 'scheduled' AND published_at > UTC_TIMESTAMP()) AS scheduled,
                    COALESCE(SUM(views), 0) AS views
             FROM posts WHERE 1 = 1$authorSql"
        ) ?? [];
        $subscribers = $this->app->get(SubscriberRepository::class)->counts();
        $media = $this->app->get(MediaRepository::class)->totals();
        return [
            'posts' => (int) ($posts['total'] ?? 0),
            'published' => (int) ($posts['published'] ?? 0),
            'drafts' => (int) ($posts['drafts'] ?? 0),
            'scheduled' => (int) ($posts['scheduled'] ?? 0),
            'views' => (int) ($posts['views'] ?? 0),
            'pages' => $this->app->get(PageRepository::class)->count(),
            'subscribers' => $subscribers['active'],
            'media' => $media['count'],
            'media_size' => $media['size'],
            'views_today' => (int) $db->value('SELECT COALESCE(SUM(views), 0) FROM post_views_daily WHERE day = UTC_DATE()'),
        ];
    }

    /**
     * Daily views for the last N days with zero-filled gaps.
     *
     * @return list<array{day:string,views:int}>
     */
    public function viewsByDay(int $days = 30): array
    {
        $days = max(7, min($days, 365));
        $rows = $this->app->db()->all(
            'SELECT day, SUM(views) AS views FROM post_views_daily
             WHERE day > UTC_DATE() - INTERVAL ? DAY GROUP BY day',
            [$days]
        );
        $map = [];
        foreach ($rows as $r) {
            $map[(string) $r['day']] = (int) $r['views'];
        }
        $out = [];
        for ($i = $days - 1; $i >= 0; $i--) {
            $d = gmdate('Y-m-d', strtotime("-$i days"));
            $out[] = ['day' => $d, 'views' => $map[$d] ?? 0];
        }
        return $out;
    }

    /** @return list<array<string,mixed>> */
    public function topPosts(int $days = 30, int $limit = 5): array
    {
        return $this->app->db()->all(
            'SELECT p.id, p.title, p.slug, SUM(v.views) AS views FROM post_views_daily v
             JOIN posts p ON p.id = v.post_id
             WHERE v.day > UTC_DATE() - INTERVAL ? DAY
             GROUP BY p.id ORDER BY views DESC LIMIT ?',
            [$days, $limit]
        );
    }

    /** @return list<array{day:string,count:int}> */
    public function subscribersByDay(int $days = 30): array
    {
        $rows = $this->app->db()->all(
            'SELECT DATE(created_at) AS day, COUNT(*) AS c FROM subscribers
             WHERE created_at > UTC_TIMESTAMP() - INTERVAL ? DAY GROUP BY DATE(created_at)',
            [$days]
        );
        $map = [];
        foreach ($rows as $r) {
            $map[(string) $r['day']] = (int) $r['c'];
        }
        $out = [];
        for ($i = $days - 1; $i >= 0; $i--) {
            $d = gmdate('Y-m-d', strtotime("-$i days"));
            $out[] = ['day' => $d, 'count' => $map[$d] ?? 0];
        }
        return $out;
    }

    public function databaseSize(): int
    {
        return (int) $this->app->db()->value(
            'SELECT COALESCE(SUM(data_length + index_length), 0) FROM information_schema.tables WHERE table_schema = DATABASE()'
        );
    }
}
