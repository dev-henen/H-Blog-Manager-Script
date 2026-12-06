<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\ActivityRepository;
use App\Repositories\ThrottleRepository;
use App\Repositories\UserRepository;
use App\Services\Auth;
use App\Services\Mailer;
use App\Support\Str;

/** The signed-in user's own profile, password, email and devices. */
final class AccountController extends AdminController
{
    public function profile(Request $request): Response
    {
        $user = $this->user();
        $name = mb_substr($request->string('name'), 0, 100);
        if ($name === '') {
            throw HttpException::badRequest('Name is required.', ['name' => 'Required']);
        }
        $this->users()->update((int) $user['id'], [
            'name' => $name,
            'bio' => mb_substr($request->string('bio'), 0, 1000) ?: null,
            'avatar' => mb_substr($request->string('avatar'), 0, 500) ?: null,
        ]);
        return $this->ok(['user' => $this->users()->find((int) $user['id']), 'message' => 'Profile saved']);
    }

    public function password(Request $request): Response
    {
        $user = $this->users()->findWithSecret((int) $this->user()['id']);
        $current = (string) $request->input('current_password', '');
        $new = (string) $request->input('new_password', '');
        $this->app->get(ThrottleRepository::class)->guard('pw-change:' . $user['id'], 10, 900);
        if (!password_verify($current, (string) $user['password_hash'])) {
            throw HttpException::badRequest('Your current password is wrong.', ['current_password' => 'Wrong password']);
        }
        if (($msg = Auth::validatePassword($new)) !== null) {
            throw HttpException::badRequest($msg, ['new_password' => $msg]);
        }
        if (password_verify($new, (string) $user['password_hash'])) {
            throw HttpException::badRequest('Choose a password you have not used here before.', ['new_password' => 'Same as current']);
        }
        $this->users()->update((int) $user['id'], ['password_hash' => password_hash($new, PASSWORD_BCRYPT)]);
        $others = $this->auth()->revokeOtherSessions((int) $user['id']);
        $this->app->get(ActivityRepository::class)->log('account.password');
        return $this->ok(['message' => 'Password changed' . ($others ? " and $others other device(s) signed out" : '')]);
    }

    /** Step 1: confirm password, send a code to the new address. */
    public function requestEmailChange(Request $request): Response
    {
        $user = $this->users()->findWithSecret((int) $this->user()['id']);
        $email = strtolower(mb_substr($request->string('email'), 0, 191));
        $this->app->get(ThrottleRepository::class)->guard('email-change:' . $user['id'], 5, 3600);
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw HttpException::badRequest('Enter a valid email address.', ['email' => 'Invalid']);
        }
        if ($email === $user['email']) {
            throw HttpException::badRequest('That is already your email address.', ['email' => 'Unchanged']);
        }
        if ($this->users()->emailTaken($email, (int) $user['id'])) {
            throw HttpException::badRequest('Another account uses that email.', ['email' => 'Taken']);
        }
        if (!password_verify((string) $request->input('password', ''), (string) $user['password_hash'])) {
            throw HttpException::badRequest('Your password is wrong.', ['password' => 'Wrong password']);
        }
        $code = Str::code(6);
        $db = $this->app->db();
        $db->run("DELETE FROM password_resets WHERE user_id = ? AND purpose = 'email'", [(int) $user['id']]);
        $db->insert('password_resets', [
            'user_id' => (int) $user['id'],
            'purpose' => 'email',
            'code_hash' => hash('sha256', $code),
            'payload' => $email,
            'expires_at' => gmdate('Y-m-d H:i:s', time() + 900),
        ]);
        try {
            $this->app->get(Mailer::class)->send($email, 'Confirm your new email address',
                '<p>Enter this code in the dashboard to confirm your new email address:</p>'
                . '<p style="font-size:28px;letter-spacing:6px;font-weight:bold">' . $code . '</p><p>It expires in 15 minutes.</p>');
        } catch (\RuntimeException $e) {
            throw HttpException::badRequest($e->getMessage());
        }
        return $this->ok(['message' => "We sent a 6-digit code to $email."]);
    }

    /** Step 2: enter the code. */
    public function confirmEmailChange(Request $request): Response
    {
        $userId = (int) $this->user()['id'];
        $code = preg_replace('/\D/', '', $request->string('code')) ?? '';
        $db = $this->app->db();
        $row = $db->one(
            "SELECT * FROM password_resets WHERE user_id = ? AND purpose = 'email' AND expires_at > CURRENT_TIMESTAMP ORDER BY id DESC LIMIT 1",
            [$userId]
        );
        if ($row === null || (int) $row['attempts'] >= 5) {
            throw HttpException::badRequest('The code expired. Start again.');
        }
        if (!hash_equals((string) $row['code_hash'], hash('sha256', $code))) {
            $db->run('UPDATE password_resets SET attempts = attempts + 1 WHERE id = ?', [(int) $row['id']]);
            throw HttpException::badRequest('That code is not right.', ['code' => 'Wrong code']);
        }
        if ($this->users()->emailTaken((string) $row['payload'], $userId)) {
            throw HttpException::badRequest('Another account now uses that email.');
        }
        $this->users()->update($userId, ['email' => (string) $row['payload']]);
        $db->delete('password_resets', ['id' => (int) $row['id']]);
        $this->app->get(ActivityRepository::class)->log('account.email', (string) $row['payload']);
        return $this->ok(['user' => $this->users()->find($userId), 'message' => 'Email address changed']);
    }

    public function sessions(): Response
    {
        return $this->ok(['items' => $this->auth()->sessions((int) $this->user()['id'])]);
    }

    public function revokeSession(Request $request): Response
    {
        $id = $this->id($request);
        if ($id === $this->auth()->sessionId()) {
            throw HttpException::badRequest('Use "Log out" to end this session.');
        }
        $this->auth()->revokeSession($id, (int) $this->user()['id']);
        return $this->ok(['message' => 'Device signed out']);
    }

    public function revokeOthers(): Response
    {
        $n = $this->auth()->revokeOtherSessions((int) $this->user()['id']);
        $this->app->get(ActivityRepository::class)->log('account.signout_others', "$n devices");
        return $this->ok(['message' => "$n other device(s) signed out"]);
    }

    private function users(): UserRepository
    {
        return $this->app->get(UserRepository::class);
    }
}
