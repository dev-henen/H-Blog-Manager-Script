<?php

declare(strict_types=1);

namespace App\Core;

/**
 * Wrapper around native PHP sessions with hardened cookie settings.
 * Sessions are started lazily so anonymous public pages stay cookie-free
 * (and therefore cacheable).
 */
final class Session
{
    private bool $started = false;

    public function __construct(private readonly bool $secure, private readonly string $savePath = '')
    {
    }

    public function start(): void
    {
        if ($this->started || session_status() === PHP_SESSION_ACTIVE) {
            $this->started = true;
            return;
        }
        if ($this->savePath !== '' && is_dir($this->savePath) && is_writable($this->savePath)) {
            session_save_path($this->savePath);
        }
        session_name('penrook_session');
        session_set_cookie_params([
            'lifetime' => 0,
            'path' => '/',
            'secure' => $this->secure,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        session_start();
        $this->started = true;
    }

    public function get(string $key, mixed $default = null): mixed
    {
        $this->start();
        return $_SESSION[$key] ?? $default;
    }

    public function set(string $key, mixed $value): void
    {
        $this->start();
        $_SESSION[$key] = $value;
    }

    public function has(string $key): bool
    {
        $this->start();
        return isset($_SESSION[$key]);
    }

    public function forget(string ...$keys): void
    {
        $this->start();
        foreach ($keys as $key) {
            unset($_SESSION[$key]);
        }
    }

    /** Read-once value (e.g. a status message after redirect). */
    public function flash(string $key, mixed $value = null): mixed
    {
        $this->start();
        if (func_num_args() === 2) {
            $_SESSION['_flash'][$key] = $value;
            return null;
        }
        $v = $_SESSION['_flash'][$key] ?? null;
        unset($_SESSION['_flash'][$key]);
        return $v;
    }

    public function regenerate(): void
    {
        $this->start();
        session_regenerate_id(true);
    }

    public function destroy(): void
    {
        $this->start();
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $p = session_get_cookie_params();
            setcookie(session_name(), '', [
                'expires' => time() - 42000,
                'path' => $p['path'],
                'secure' => $p['secure'],
                'httponly' => $p['httponly'],
                'samesite' => $p['samesite'] ?: 'Lax',
            ]);
        }
        session_destroy();
        $this->started = false;
    }

    /** Session-bound CSRF token used by the dashboard API. */
    public function csrfToken(): string
    {
        $token = $this->get('_csrf');
        if (!is_string($token) || strlen($token) !== 64) {
            $token = bin2hex(random_bytes(32));
            $this->set('_csrf', $token);
        }
        return $token;
    }

    public function validCsrf(?string $token): bool
    {
        $expected = $this->get('_csrf');
        return is_string($token) && is_string($expected) && hash_equals($expected, $token);
    }
}
