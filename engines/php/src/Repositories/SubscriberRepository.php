<?php

declare(strict_types=1);

namespace App\Repositories;

use App\Core\Application;

final class SubscriberRepository
{
    public function __construct(private readonly Application $app)
    {
    }

    /**
     * Subscribe (or re-subscribe) an address.
     *
     * @return array{token:string,new:bool}
     */
    public function subscribe(string $email): array
    {
        $email = strtolower(trim($email));
        $db = $this->app->db();
        $row = $db->one('SELECT id, token, status FROM subscribers WHERE email = ?', [$email]);
        if ($row !== null) {
            if ($row['status'] !== 'active') {
                $db->update('subscribers', ['status' => 'active', 'unsubscribed_at' => null], ['id' => (int) $row['id']]);
                return ['token' => $row['token'], 'new' => true];
            }
            return ['token' => $row['token'], 'new' => false];
        }
        $token = bin2hex(random_bytes(16));
        $db->insert('subscribers', ['email' => $email, 'token' => $token, 'status' => 'active']);
        return ['token' => $token, 'new' => true];
    }

    public function unsubscribeByToken(string $token): ?string
    {
        if (!preg_match('/^[a-f0-9]{32}$/', $token)) {
            return null;
        }
        $db = $this->app->db();
        $row = $db->one('SELECT id, email FROM subscribers WHERE token = ?', [$token]);
        if ($row === null) {
            return null;
        }
        $db->run("UPDATE subscribers SET status = 'unsubscribed', unsubscribed_at = CURRENT_TIMESTAMP WHERE id = ?", [(int) $row['id']]);
        return (string) $row['email'];
    }

    /** @return array{items:list<array<string,mixed>>,total:int,page:int,per_page:int,pages:int} */
    public function paginate(string $q, string $status, int $page, int $perPage): array
    {
        [$where, $params] = $this->filters($q, $status);
        $db = $this->app->db();
        $total = (int) $db->value("SELECT COUNT(*) FROM subscribers WHERE $where", $params);
        $page = max(1, $page);
        $items = $db->all(
            "SELECT id, email, status, created_at, unsubscribed_at FROM subscribers WHERE $where ORDER BY id DESC LIMIT :limit OFFSET :offset",
            $params + ['limit' => $perPage, 'offset' => ($page - 1) * $perPage]
        );
        return ['items' => $items, 'total' => $total, 'page' => $page, 'per_page' => $perPage, 'pages' => (int) max(1, ceil($total / $perPage))];
    }

    /** Yields active subscribers in chunks so huge lists never load into memory at once. */
    public function eachActive(int $chunk = 500): \Generator
    {
        $lastId = 0;
        do {
            $rows = $this->app->db()->all(
                "SELECT id, email, token FROM subscribers WHERE status = 'active' AND id > ? ORDER BY id LIMIT ?",
                [$lastId, $chunk]
            );
            foreach ($rows as $row) {
                $lastId = (int) $row['id'];
                yield $row;
            }
        } while (count($rows) === $chunk);
    }

    public function delete(int $id): void
    {
        $this->app->db()->delete('subscribers', ['id' => $id]);
    }

    /** @return array{active:int,unsubscribed:int} */
    public function counts(): array
    {
        $out = ['active' => 0, 'unsubscribed' => 0];
        foreach ($this->app->db()->all('SELECT status, COUNT(*) AS c FROM subscribers GROUP BY status') as $r) {
            $out[$r['status']] = (int) $r['c'];
        }
        return $out;
    }

    /** @return list<array<string,mixed>> */
    public function export(string $status = 'active'): array
    {
        [$where, $params] = $this->filters('', $status);
        return $this->app->db()->all("SELECT email, status, created_at FROM subscribers WHERE $where ORDER BY id", $params);
    }

    /** @return array{0:string,1:array<string,mixed>} */
    private function filters(string $q, string $status): array
    {
        $where = ['1 = 1'];
        $params = [];
        if (in_array($status, ['active', 'unsubscribed'], true)) {
            $where[] = 'status = :status';
            $params['status'] = $status;
        }
        if ($q !== '') {
            $where[] = 'email LIKE :q';
            $params['q'] = '%' . addcslashes($q, '%_\\') . '%';
        }
        return [implode(' AND ', $where), $params];
    }
}
