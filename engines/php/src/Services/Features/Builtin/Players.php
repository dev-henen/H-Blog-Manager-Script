<?php

declare(strict_types=1);

namespace App\Services\Features\Builtin;

use App\Core\Application;
use App\Support\Embed;
use App\Support\Fields;

/** Shared by Video and Streaming: turn video links into iframe player addresses. */
final class Players
{
    /** @param array<string, string> $map link field => field that receives the player address */
    public static function store(Application $app, array $row, array $map): void
    {
        $fields = Fields::decode($row['fields'] ?? null);
        $host = (string) parse_url($app->url('/'), PHP_URL_HOST);
        $changed = false;
        foreach ($map as $from => $to) {
            $src = isset($fields[$from]) ? Embed::src((string) $fields[$from], $host) : null;
            if (($fields[$to] ?? null) !== $src) {
                if ($src === null) {
                    unset($fields[$to]);
                } else {
                    $fields[$to] = $src;
                }
                $changed = true;
            }
        }
        if ($changed) {
            $app->db()->update('feature_items', [
                'fields' => $fields === [] ? null : json_encode($fields, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            ], ['id' => (int) $row['id']]);
        }
    }
}
