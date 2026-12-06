<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\Application;
use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;

/**
 * Serves built front-end files shared by every engine:
 *  - the dashboard (shared/dashboard) at /dashboard/assets/*
 *  - the client renderer (shared/client: js/ and vendor/) at /_penrook/client/*
 * URLs carry ?v=<version> so they can be cached for a year, and ETags make
 * revalidation cheap. TypeScript sources and compiler configs stay private.
 */
final class AssetController
{
    private const TYPES = [
        'css' => 'text/css; charset=UTF-8',
        'js' => 'text/javascript; charset=UTF-8',
        'mjs' => 'text/javascript; charset=UTF-8',
        'svg' => 'image/svg+xml',
        'png' => 'image/png',
        'woff2' => 'font/woff2',
        'json' => 'application/json',
        'txt' => 'text/plain; charset=UTF-8',
        'jpg' => 'image/jpeg',
        'webp' => 'image/webp',
    ];

    public function __construct(private readonly Application $app)
    {
    }

    public function dashboard(Request $request): Response
    {
        return $this->serve($request, 'shared/dashboard', null);
    }

    public function client(Request $request): Response
    {
        return $this->serve($request, 'shared/client', ['js/', 'vendor/']);
    }

    /** @param list<string>|null $only allowed folder prefixes (null = any built file) */
    private function serve(Request $request, string $folder, ?array $only): Response
    {
        $base = realpath($this->app->path($folder));
        $file = realpath($this->app->path($folder . '/' . $request->param('path')));
        if ($base === false || $file === false || !is_file($file) || !str_starts_with($file, $base . DIRECTORY_SEPARATOR)) {
            throw HttpException::notFound();
        }
        $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
        $rel = str_replace('\\', '/', substr($file, strlen($base) + 1));
        $allowed = $only === null || array_filter($only, fn ($p) => str_starts_with($rel, $p)) !== [];
        if (!$allowed || !isset(self::TYPES[$ext]) || str_starts_with($rel, 'src/') || $rel === 'tsconfig.json') {
            throw HttpException::notFound();
        }
        $etag = '"' . dechex((int) filemtime($file)) . '-' . dechex((int) filesize($file)) . '"';
        $maxAge = isset($request->query['v']) ? 31536000 : 300;
        if (trim((string) $request->header('If-None-Match')) === $etag) {
            return (new Response('', 304))->header('ETag', $etag)->header('Cache-Control', "public, max-age=$maxAge");
        }
        return Response::file($file, self::TYPES[$ext], $maxAge)
            ->header('ETag', $etag)
            ->header('Cache-Control', "public, max-age=$maxAge" . ($maxAge > 300 ? ', immutable' : ''));
    }
}
