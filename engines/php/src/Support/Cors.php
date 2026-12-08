<?php

declare(strict_types=1);

namespace App\Support;

use App\Core\Application;
use App\Core\Request;

/** The "api.cors_origins" setting: sites allowed to call Penrook from a browser. */
final class Cors
{
    /** @return list<string> normalised origins (lowercase, no trailing slash); empty = not restricted */
    public static function origins(Application $app): array
    {
        $out = [];
        foreach (explode(',', (string) $app->setting('api.cors_origins', '')) as $origin) {
            $origin = strtolower(rtrim(trim($origin), '/'));
            if ($origin !== '') {
                $out[] = $origin;
            }
        }
        return $out;
    }

    /** The request's Origin when the setting lists it explicitly, otherwise null. */
    public static function listedOrigin(Application $app, Request $request): ?string
    {
        $origin = strtolower(rtrim((string) $request->header('Origin'), '/'));
        return $origin !== '' && in_array($origin, self::origins($app), true) ? $origin : null;
    }
}
