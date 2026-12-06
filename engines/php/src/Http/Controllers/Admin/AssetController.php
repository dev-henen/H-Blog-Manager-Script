<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\Application;
use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;

/**
 * Serves the dashboard front end from shared/dashboard at /dashboard/assets/*.
 * The files are shared by every engine; URLs carry ?v=<version> so they can
 * be cached for a year, and ETags make revalidation cheap.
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
    ];

    public function __construct(private readonly Application $app)
    {
    }

    public function dashboard(Request $request): Response
    {
        $base = realpath($this->app->path('shared/dashboard'));
        $file = realpath($this->app->path('shared/dashboard/' . $request->param('path')));
        if ($base === false || $file === false || !is_file($file) || !str_starts_with($file, $base . DIRECTORY_SEPARATOR)) {
            throw HttpException::notFound();
        }
        $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
        // Only built files: TypeScript sources and the compiler config stay private.
        $rel = str_replace('\\', '/', substr($file, strlen($base) + 1));
        if (!isset(self::TYPES[$ext]) || str_starts_with($rel, 'src/') || $rel === 'tsconfig.json') {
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
