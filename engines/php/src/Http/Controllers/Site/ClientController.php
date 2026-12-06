<?php

declare(strict_types=1);

namespace App\Http\Controllers\Site;

use App\Core\Application;
use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;

/**
 * The active theme's Twig templates for the client renderer (site.render_mode = client).
 * Only available in client mode. With ?v=<current version> the answer is cached for
 * a year (the version changes whenever a template does); otherwise it revalidates.
 */
final class ClientController
{
    public function __construct(private readonly Application $app)
    {
    }

    public function templates(Request $request): Response
    {
        $view = $this->app->view();
        if (!$view->clientMode()) {
            throw HttpException::notFound();
        }
        $version = $view->themeVersion();
        $etag = '"' . $version . '"';
        $cache = ($request->query['v'] ?? '') === $version ? 'public, max-age=31536000, immutable' : 'public, no-cache';
        if (trim((string) $request->header('If-None-Match')) === $etag) {
            return (new Response('', 304))->header('ETag', $etag)->header('Cache-Control', $cache);
        }
        return Response::json([
            'theme' => $view->activeTheme(),
            'version' => $version,
            'templates' => (object) $view->themeSources(),
        ])->header('ETag', $etag)->header('Cache-Control', $cache);
    }
}
