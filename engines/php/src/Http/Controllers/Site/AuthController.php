<?php

declare(strict_types=1);

namespace App\Http\Controllers\Site;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\ActivityRepository;
use App\Repositories\ThrottleRepository;
use App\Repositories\UserRepository;
use App\Services\Auth;
use App\Services\Mailer;
use App\Support\Str;

final class AuthController extends SiteController
{
    private const RESET_TTL = 900; // 15 minutes

    public function login(Request $request): Response
    {
        $auth = $this->app->auth();
        if ($auth->check()) {
            return Response::redirect('/dashboard');
        }
        $session = $this->app->session();
        $error = (string) ($session->flash('login_notice') ?? '');
        $email = '';

        if ($request->method === 'POST') {
            $email = mb_substr($request->string('email'), 0, 191);
            $password = (string) $request->input('password', '');
            if (!$request->isSameOrigin()) {
                $error = 'Your session expired. Please try again.';
            } elseif ($email === '' || $password === '') {
                $error = 'Enter your email and password.';
            } else {
                try {
                    $auth->attempt($email, $password);
                    $target = (string) $session->get('intended', '/dashboard');
                    $session->forget('intended');
                    return Response::redirect(str_starts_with($target, '/dashboard') ? $target : '/dashboard');
                } catch (HttpException $e) {
                    $error = $e->getMessage();
                }
            }
        }

        return $this->render('login', [
            'page_title' => 'Log in – ' . $this->app->setting('site.name'),
            'error' => $error,
            'email' => $email,
        ])->header('X-Robots-Tag', 'noindex')->header('Cache-Control', 'no-store');
    }

    public function logout(Request $request): Response
    {
        $session = $this->app->session();
        $token = $request->header('X-CSRF-Token') ?? $request->string('_token');
        if (!$session->validCsrf($token)) {
            throw new HttpException(419);
        }
        $this->app->get(ActivityRepository::class)->log('auth.logout');
        $this->app->auth()->logout();
        return Response::redirect('/login');
    }

    /** Step 1 & 2: request a code by email, then enter it. Uses the theme's login-reset-password template. */
    public function reset(Request $request): Response
    {
        if ($this->app->auth()->check()) {
            return Response::redirect('/dashboard');
        }
        $session = $this->app->session();
        $error = '';
        $email = (string) $session->get('reset_email', '');
        $otpSent = $email !== '';

        if ($request->method === 'POST') {
            if (!$request->isSameOrigin()) {
                throw new HttpException(419);
            }
            $code = preg_replace('/\D/', '', $request->string('otp')) ?? '';
            $throttle = $this->app->get(ThrottleRepository::class);

            if ($otpSent && $code !== '' && !$request->has('reset')) {
                $throttle->guard('reset-verify:' . $request->ip(), 20, 900);
                $verified = $this->verifyCode($email, $code);
                if ($verified !== null) {
                    $session->regenerate();
                    $session->set('reset_verified', $verified);
                    $session->forget('reset_email');
                    return Response::redirect('/reset-password/new');
                }
                $error = 'That code is wrong or has expired.';
            } else {
                $email = strtolower(mb_substr($request->string('email'), 0, 191));
                if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                    $error = 'Enter a valid email address.';
                    $otpSent = false;
                } else {
                    $throttle->guard('reset-request:' . $request->ip(), 5, 3600);
                    $this->sendCode($email);
                    $session->set('reset_email', $email);
                    $otpSent = true;
                    // Same message whether or not the account exists (no account enumeration).
                    $error = 'If an account exists for ' . $email . ', we emailed it a 6-digit code. Enter it below.';
                }
            }
        }

        return $this->render('login-reset-password', [
            'page_title' => 'Reset your password – ' . $this->app->setting('site.name'),
            'error' => $error,
            'email' => $email,
            'otp_sent' => $otpSent,
        ])->header('X-Robots-Tag', 'noindex')->header('Cache-Control', 'no-store');
    }

    /** Step 3: choose a new password (core template, works with every theme). */
    public function newPassword(Request $request): Response
    {
        $session = $this->app->session();
        $verified = $session->get('reset_verified');
        if (!is_array($verified) || ($verified['expires'] ?? 0) < time()) {
            $session->forget('reset_verified');
            return Response::redirect('/reset-password');
        }
        $error = '';
        if ($request->method === 'POST') {
            if (!$session->validCsrf($request->string('_token'))) {
                throw new HttpException(419);
            }
            $password = (string) $request->input('password', '');
            if ($password !== (string) $request->input('password_confirmation', '')) {
                $error = 'The two passwords do not match.';
            } elseif (($msg = Auth::validatePassword($password)) !== null) {
                $error = $msg;
            } else {
                $userId = (int) $verified['user_id'];
                $this->app->get(UserRepository::class)->update($userId, ['password_hash' => password_hash($password, PASSWORD_BCRYPT)]);
                $this->app->db()->delete('password_resets', ['user_id' => $userId]);
                $this->app->auth()->revokeAllSessions($userId);
                $this->app->get(ActivityRepository::class)->log('auth.password_reset', '', $userId);
                $session->forget('reset_verified');
                $session->flash('login_notice', 'Your password was changed. Log in with the new password.');
                return Response::redirect('/login');
            }
        }
        return $this->app->view()->renderCore('reset-new-password.twig', [
            'error' => $error,
            'csrf' => $session->csrfToken(),
        ])->header('Cache-Control', 'no-store');
    }

    private function sendCode(string $email): void
    {
        $user = $this->app->get(UserRepository::class)->findByEmail($email);
        if ($user === null || $user['status'] !== 'active') {
            return;
        }
        $code = Str::code(6);
        $db = $this->app->db();
        $db->run("DELETE FROM password_resets WHERE user_id = ? AND purpose = 'reset'", [(int) $user['id']]);
        $db->insert('password_resets', [
            'user_id' => (int) $user['id'],
            'purpose' => 'reset',
            'code_hash' => hash('sha256', $code),
            'expires_at' => gmdate('Y-m-d H:i:s', time() + self::RESET_TTL),
        ]);
        try {
            $this->app->get(Mailer::class)->send(
                $email,
                'Your password reset code – ' . $this->app->setting('site.name'),
                '<p>Someone (hopefully you) asked to reset the password for this account.</p>'
                . '<p style="font-size:28px;letter-spacing:6px;font-weight:bold">' . $code . '</p>'
                . '<p>The code expires in 15 minutes. If you did not ask for this, you can ignore this email.</p>'
            );
        } catch (\Throwable $e) {
            $this->app->report($e);
        }
    }

    /** @return array{user_id:int,expires:int}|null */
    private function verifyCode(string $email, string $code): ?array
    {
        $user = $this->app->get(UserRepository::class)->findByEmail($email);
        if ($user === null) {
            return null;
        }
        $db = $this->app->db();
        $row = $db->one(
            "SELECT * FROM password_resets WHERE user_id = ? AND purpose = 'reset' AND expires_at > CURRENT_TIMESTAMP ORDER BY id DESC LIMIT 1",
            [(int) $user['id']]
        );
        if ($row === null || (int) $row['attempts'] >= 5) {
            return null;
        }
        if (!hash_equals((string) $row['code_hash'], hash('sha256', $code))) {
            $db->run('UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?', [(int) $row['id']]);
            return null;
        }
        $db->delete('password_resets', ['id' => (int) $row['id']]);
        return ['user_id' => (int) $user['id'], 'expires' => time() + self::RESET_TTL];
    }
}
