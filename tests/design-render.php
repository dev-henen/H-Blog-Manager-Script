<?php

/**
 * Helper for tests/design-parity-test.ts: validates a design with the PHP engine and renders it.
 *   php tests/design-render.php <design.json>
 * Prints JSON: {"design": <normalised>, "theme": "<html>", "canvas": "<html>"} or {"error": "..."}.
 */

declare(strict_types=1);

require dirname(__DIR__) . '/engines/php/vendor/autoload.php';

use App\Services\Design\DesignRenderer;
use App\Services\Design\DesignSchema;

try {
    $raw = json_decode((string) file_get_contents($argv[1]), true);
    $design = (new DesignSchema(true))->validate($raw);
    $r = new DesignRenderer();
    echo json_encode([
        'design' => $design,
        'theme' => $r->render($design, 'theme', 'example.com'),
        'canvas' => $r->render($design, 'canvas', 'example.com'),
    ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    echo json_encode(['error' => $e->getMessage()]);
}
