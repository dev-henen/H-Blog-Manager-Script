<?php

declare(strict_types=1);

namespace App\Repositories;

use App\Core\Application;

final class ActivityRepository
{
    public function __construct(private readonly Application $app)
    {
    }

    public function log(string $action, string $subject = '', ?int $userId = null): void
    {
        try {
            $this->app->db()->insert('activity_log', [
                'user_id' => $userId ?? $this->app->auth()->id(),
                'action' => mb_substr($action, 0, 60),
                'subject' => mb_substr($subject, 0, 255),
                'ip' => $this->app->request()->ip(),
            ]);
        } catch (\Throwable $e) {
            $this->app->report($e);
        }
    }

    /** @return array{items:list<array<string,mixed>>,total:int,page:int,per_page:int,pages:int} */
    public function paginate(int $page, int $perPage = 50): array
    {
        $db = $this->app->db();
        $total = (int) $db->value('SELECT COUNT(*) FROM activity_log');
        $page = max(1, $page);
        $items = $db->all(
            'SELECT a.*, u.name AS user_name FROM activity_log a LEFT JOIN users u ON u.id = a.user_id
             ORDER BY a.id DESC LIMIT ? OFFSET ?',
            [$perPage, ($page - 1) * $perPage]
        );
        return ['items' => $items, 'total' => $total, 'page' => $page, 'per_page' => $perPage, 'pages' => (int) max(1, ceil($total / $perPage))];
    }

    public function prune(int $days = 180): void
    {
        $this->app->db()->run('DELETE FROM activity_log WHERE created_at < ?', [\App\Core\Database::ago($days * 86400)]);
    }
}
