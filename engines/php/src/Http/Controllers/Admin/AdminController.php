<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\Application;
use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Services\Auth;

abstract class AdminController
{
    public function __construct(protected readonly Application $app)
    {
    }

    protected function auth(): Auth
    {
        return $this->app->auth();
    }

    protected function authorize(string $ability, ?array $post = null): void
    {
        $this->app->auth()->authorize($ability, $post);
    }

    /** @return array<string, mixed> */
    protected function user(): array
    {
        return $this->app->auth()->user() ?? throw new HttpException(401);
    }

    protected function ok(array $data = [], int $status = 200): Response
    {
        return Response::json($data + ['ok' => true], $status)->header('Cache-Control', 'no-store');
    }

    protected function page(Request $request): int
    {
        return max(1, $request->int('page', 1));
    }

    protected function perPage(Request $request, int $default = 20): int
    {
        return max(1, min(100, $request->int('per_page', $default)));
    }

    protected function id(Request $request): int
    {
        return (int) $request->param('id');
    }
}
