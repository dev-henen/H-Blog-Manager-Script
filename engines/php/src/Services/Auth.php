<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\HttpException;
use App\Repositories\ActivityRepository;
use App\Repositories\ThrottleRepository;
use App\Repositories\UserRepository;
use App\Support\Str;

/**
 * Authentication and authorisation.
 *
 * Each login creates a row in user_sessions (one per device). The browser
 * gets a random token in an HttpOnly cookie; only its SHA-256 hash is stored,
 * so a database leak does not leak usable logins. Revoking a row logs that
 * device out immediately.
 */
final class Auth
{
    public const REMEMBER_COOKIE = 'penrook_remember';
    private const LIFETIME_DAYS = 30;

    /** ability => roles allowed */
    private const ABILITIES = [
        'access_dashboard' => ['admin', 'editor', 'author'],
        'publish_posts' => ['admin', 'editor', 'author'],
        'upload_media' => ['admin', 'editor', 'author'],
        'edit_others_posts' => ['admin', 'editor'],
        'manage_pages' => ['admin', 'editor'],
        'manage_media' => ['admin', 'editor'],
        'manage_tags' => ['admin', 'editor'],
        'manage_subscribers' => ['admin', 'editor'],
        'send_newsletter' => ['admin', 'editor'],
        'manage_settings' => ['admin'],
        'manage_users' => ['admin'],
        'manage_themes' => ['admin'],
        'manage_plugins' => ['admin'],
        'manage_features' => ['admin'],
        'edit_feature_items' => ['admin', 'editor'],
        'manage_updates' => ['admin'],
        'use_tools' => ['admin'],
        'view_activity' => ['admin'],
        'unfiltered_html' => ['admin'],
    ];

    private ?array $user = null;
    private bool $resolved = false;

    public function __construct(private readonly Application $app)
    {
    }

    public function check(): bool
    {
        return $this->user() !== null;
    }

    /** @return array<string, mixed>|null */
    public function user(): ?array
    {
        if (!$this->resolved) {
            $this->resolved = true;
            $this->user = $this->resolve();
        }
        return $this->user;
    }

    public function id(): ?int
    {
        $user = $this->user();
        return $user ? (int) $user['id'] : null;
    }

    public function sessionId(): ?int
    {
        $sid = $this->app->session()->get('sid');
        return $sid ? (int) $sid : null;
    }

    public function can(string $ability, ?array $post = null): bool
    {
        $user = $this->user();
        if ($user === null) {
            return false;
        }
        $role = (string) $user['role'];
        if ($post !== null && $ability === 'edit_post') {
            return in_array($role, self::ABILITIES['edit_others_posts'], true)
                || (int) ($post['author_id'] ?? 0) === (int) $user['id'];
        }
        return in_array($role, self::ABILITIES[$ability] ?? ['admin'], true);
    }

    public function authorize(string $ability, ?array $post = null): void
    {
        if (!$this->check()) {
            throw new HttpException(401);
        }
        if (!$this->can($ability, $post)) {
            throw HttpException::forbidden();
        }
    }

    /** @return list<string> abilities of the current user, for the dashboard UI */
    public function abilities(): array
    {
        return array_values(array_filter(array_keys(self::ABILITIES), fn ($a) => $this->can($a)));
    }

    /**
     * @return array<string, mixed> the user on success
     * @throws HttpException 422 on bad credentials, 429 when throttled
     */
    public function attempt(string $email, string $password): array
    {
        $request = $this->app->request();
        $email = strtolower(trim($email));
        $throttle = $this->app->get(ThrottleRepository::class);
        $ipKey = 'login-ip:' . $request->ip();
        $emailKey = 'login-email:' . $email;
        if ($throttle->tooMany($ipKey, 20) || $throttle->tooMany($emailKey, 6)) {
            throw new HttpException(429, 'Too many login attempts. Please wait 15 minutes and try again.');
        }

        $user = $this->app->get(UserRepository::class)->findByEmail($email);
        // Verify against a dummy hash when the user is unknown so timing doesn't reveal accounts.
        $hash = $user['password_hash'] ?? '$2y$10$usesomesillystringfore7hnbRJHxXVLeakoG8K30oukPsA.ztMG';
        $valid = password_verify($password, (string) $hash);

        if (!$user || !$valid) {
            $throttle->hit($ipKey, 900);
            $throttle->hit($emailKey, 900);
            throw HttpException::badRequest('The email or password is incorrect.');
        }
        if ($user['status'] !== 'active') {
            throw HttpException::badRequest('This account has been disabled.');
        }
        $throttle->clear($emailKey);

        if (password_needs_rehash((string) $user['password_hash'], PASSWORD_BCRYPT)) {
            $this->app->get(UserRepository::class)->update((int) $user['id'], [
                'password_hash' => password_hash($password, PASSWORD_BCRYPT),
            ]);
        }
        $this->login($user);
        return $user;
    }

    /** @param array<string, mixed> $user */
    public function login(array $user): void
    {
        $request = $this->app->request();
        $token = Str::token(32);
        $expires = time() + self::LIFETIME_DAYS * 86400;
        $sid = $this->app->db()->insert('user_sessions', [
            'user_id' => (int) $user['id'],
            'token_hash' => hash('sha256', $token),
            'device' => Str::device($request->userAgent()),
            'user_agent' => $request->userAgent(),
            'ip' => $request->ip(),
            'expires_at' => gmdate('Y-m-d H:i:s', $expires),
        ]);
        $session = $this->app->session();
        $session->regenerate();
        $session->set('uid', (int) $user['id']);
        $session->set('sid', $sid);
        $this->setRememberCookie($token, $expires);
        $this->app->db()->run('UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?', [(int) $user['id']]);
        unset($user['password_hash']);
        $this->user = $user;
        $this->resolved = true;
        $this->app->get(ActivityRepository::class)->log('auth.login', Str::device($request->userAgent()), (int) $user['id']);
    }

    public function logout(): void
    {
        $sid = $this->sessionId();
        if ($sid !== null) {
            $this->app->db()->run('UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = ?', [$sid]);
        }
        $this->app->session()->destroy();
        $this->setRememberCookie('', time() - 3600);
        $this->user = null;
    }

    /** @return list<array<string,mixed>> */
    public function sessions(int $userId): array
    {
        $current = $this->sessionId();
        $rows = $this->app->db()->all(
            'SELECT id, device, ip, created_at, last_seen_at, expires_at FROM user_sessions
             WHERE user_id = ? AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP
             ORDER BY last_seen_at DESC',
            [$userId]
        );
        foreach ($rows as &$row) {
            $row['current'] = (int) $row['id'] === $current;
        }
        return $rows;
    }

    public function revokeSession(int $sessionId, int $userId): void
    {
        $this->app->db()->run(
            'UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?',
            [$sessionId, $userId]
        );
    }

    public function revokeOtherSessions(int $userId): int
    {
        return $this->app->db()->run(
            'UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND id <> ? AND revoked_at IS NULL',
            [$userId, $this->sessionId() ?? 0]
        )->rowCount();
    }

    public function revokeAllSessions(int $userId): void
    {
        $this->app->db()->run(
            'UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL',
            [$userId]
        );
    }

    public static function validatePassword(string $password): ?string
    {
        if (strlen($password) < 8) {
            return 'Use at least 8 characters.';
        }
        if (strlen($password) > 200) {
            return 'Password is too long.';
        }
        if (!preg_match('/[A-Za-z]/', $password) || !preg_match('/[0-9\W_]/', $password)) {
            return 'Mix letters with numbers or symbols.';
        }
        return null;
    }

    /** @return array<string, mixed>|null */
    private function resolve(): ?array
    {
        $cookies = $this->app->request()->cookies;
        $hasSession = isset($cookies['penrook_session']);
        $token = $cookies[self::REMEMBER_COOKIE] ?? null;
        if (!$hasSession && !is_string($token)) {
            return null; // anonymous visitor: never start a session
        }

        $session = $this->app->session();
        $uid = $session->get('uid');
        $sid = $session->get('sid');
        if ($uid && $sid) {
            $user = $this->loadValid((int) $sid, (int) $uid);
            if ($user !== null) {
                return $user;
            }
            $session->forget('uid', 'sid');
        }

        if (is_string($token) && preg_match('/^[a-f0-9]{64}$/', $token)) {
            $row = $this->app->db()->one(
                'SELECT id, user_id FROM user_sessions WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP',
                [hash('sha256', $token)]
            );
            if ($row !== null) {
                $user = $this->loadValid((int) $row['id'], (int) $row['user_id']);
                if ($user !== null) {
                    $session->regenerate();
                    $session->set('uid', (int) $user['id']);
                    $session->set('sid', (int) $row['id']);
                    return $user;
                }
            }
            $this->setRememberCookie('', time() - 3600);
        }
        return null;
    }

    /** @return array<string, mixed>|null */
    private function loadValid(int $sessionId, int $userId): ?array
    {
        $row = $this->app->db()->one(
            "SELECT u.id, u.name, u.email, u.role, u.status, u.avatar, u.bio, s.last_seen_at
             FROM user_sessions s JOIN users u ON u.id = s.user_id
             WHERE s.id = ? AND s.user_id = ? AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP
               AND u.status = 'active'",
            [$sessionId, $userId]
        );
        if ($row === null) {
            return null;
        }
        if (strtotime((string) $row['last_seen_at'] . ' UTC') < time() - 300) {
            $this->app->db()->run(
                'UPDATE user_sessions SET last_seen_at = CURRENT_TIMESTAMP, ip = ? WHERE id = ?',
                [$this->app->request()->ip(), $sessionId]
            );
        }
        unset($row['last_seen_at']);
        return $row;
    }

    private function setRememberCookie(string $value, int $expires): void
    {
        if (headers_sent()) {
            return;
        }
        setcookie(self::REMEMBER_COOKIE, $value, [
            'expires' => $expires,
            'path' => '/',
            'secure' => $this->app->request()->isSecure(),
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }
}
