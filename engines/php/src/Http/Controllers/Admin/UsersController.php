<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\ActivityRepository;
use App\Repositories\UserRepository;
use App\Services\Auth;

final class UsersController extends AdminController
{
    public function index(): Response
    {
        $this->authorize('manage_users');
        return $this->ok(['items' => $this->repo()->all()]);
    }

    public function store(Request $request): Response
    {
        $this->authorize('manage_users');
        $data = $this->validated($request, null);
        $id = $this->repo()->create($data);
        $this->app->get(ActivityRepository::class)->log('user.create', $data['email']);
        return $this->ok(['user' => $this->repo()->find($id), 'message' => 'User created'], 201);
    }

    public function update(Request $request): Response
    {
        $this->authorize('manage_users');
        $id = $this->id($request);
        $existing = $this->repo()->find($id) ?? throw HttpException::notFound('User not found');
        $data = $this->validated($request, $existing);
        $demotesLastAdmin = $existing['role'] === 'admin' && $existing['status'] === 'active'
            && (($data['role'] ?? 'admin') !== 'admin' || ($data['status'] ?? 'active') !== 'active')
            && $this->repo()->activeAdmins() <= 1;
        if ($demotesLastAdmin) {
            throw HttpException::badRequest('You cannot demote or disable the last active admin.');
        }
        $this->repo()->update($id, $data);
        if (($data['status'] ?? '') === 'disabled' || isset($data['password_hash'])) {
            $this->auth()->revokeAllSessions($id);
        }
        $this->app->get(ActivityRepository::class)->log('user.update', (string) $existing['email']);
        return $this->ok(['user' => $this->repo()->find($id), 'message' => 'User saved']);
    }

    public function destroy(Request $request): Response
    {
        $this->authorize('manage_users');
        $id = $this->id($request);
        if ($id === $this->auth()->id()) {
            throw HttpException::badRequest('You cannot delete your own account.');
        }
        $user = $this->repo()->find($id) ?? throw HttpException::notFound('User not found');
        if ($user['role'] === 'admin' && $this->repo()->activeAdmins() <= 1) {
            throw HttpException::badRequest('You cannot delete the last admin.');
        }
        $this->repo()->delete($id);
        $this->app->get(ActivityRepository::class)->log('user.delete', (string) $user['email']);
        return $this->ok(['message' => 'User deleted. Their posts were kept.']);
    }

    /** @return array<string, mixed> */
    private function validated(Request $request, ?array $existing): array
    {
        $errors = [];
        $name = mb_substr($request->string('name'), 0, 100);
        $email = strtolower(mb_substr($request->string('email'), 0, 191));
        $role = $request->string('role', 'author');
        $status = $request->string('status', 'active');
        $password = (string) $request->input('password', '');

        if ($name === '') {
            $errors['name'] = 'Required';
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $errors['email'] = 'Enter a valid email';
        } elseif ($this->repo()->emailTaken($email, (int) ($existing['id'] ?? 0))) {
            $errors['email'] = 'Another user has this email';
        }
        if (!in_array($role, ['admin', 'editor', 'author'], true)) {
            $errors['role'] = 'Unknown role';
        }
        if (!in_array($status, ['active', 'disabled'], true)) {
            $errors['status'] = 'Unknown status';
        }
        if ($existing === null || $password !== '') {
            if (($msg = Auth::validatePassword($password)) !== null) {
                $errors['password'] = $msg;
            }
        }
        if ($errors !== []) {
            throw HttpException::badRequest('Please fix the highlighted fields.', $errors);
        }
        $data = ['name' => $name, 'email' => $email, 'role' => $role, 'status' => $status];
        if ($password !== '') {
            $data['password_hash'] = password_hash($password, PASSWORD_BCRYPT);
        }
        return $data;
    }

    private function repo(): UserRepository
    {
        return $this->app->get(UserRepository::class);
    }
}
