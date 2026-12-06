<?php

declare(strict_types=1);

namespace App\Repositories;

use App\Core\Application;

final class UserRepository
{
    private const PUBLIC_COLUMNS = 'id, name, email, role, status, avatar, bio, last_login_at, created_at';

    public function __construct(private readonly Application $app)
    {
    }

    /** @return array<string, mixed>|null includes password_hash */
    public function findWithSecret(int $id): ?array
    {
        return $this->app->db()->one('SELECT * FROM users WHERE id = ?', [$id]);
    }

    /** @return array<string, mixed>|null */
    public function find(int $id): ?array
    {
        return $this->app->db()->one('SELECT ' . self::PUBLIC_COLUMNS . ' FROM users WHERE id = ?', [$id]);
    }

    /** @return array<string, mixed>|null includes password_hash */
    public function findByEmail(string $email): ?array
    {
        return $this->app->db()->one('SELECT * FROM users WHERE email = ?', [strtolower(trim($email))]);
    }

    /** @return list<array<string, mixed>> */
    public function all(): array
    {
        return $this->app->db()->all(
            'SELECT u.id, u.name, u.email, u.role, u.status, u.avatar, u.last_login_at, u.created_at,
                    (SELECT COUNT(*) FROM posts p WHERE p.author_id = u.id) AS posts
             FROM users u ORDER BY u.id'
        );
    }

    public function create(array $data): int
    {
        $data['email'] = strtolower(trim((string) $data['email']));
        return $this->app->db()->insert('users', $data);
    }

    public function update(int $id, array $data): void
    {
        if (isset($data['email'])) {
            $data['email'] = strtolower(trim((string) $data['email']));
        }
        $this->app->db()->update('users', $data, ['id' => $id]);
    }

    public function delete(int $id): void
    {
        $this->app->db()->delete('users', ['id' => $id]);
    }

    public function emailTaken(string $email, int $ignoreId = 0): bool
    {
        return (bool) $this->app->db()->value(
            'SELECT COUNT(*) FROM users WHERE email = ? AND id <> ?',
            [strtolower(trim($email)), $ignoreId]
        );
    }

    public function activeAdmins(): int
    {
        return (int) $this->app->db()->value("SELECT COUNT(*) FROM users WHERE role = 'admin' AND status = 'active'");
    }
}
