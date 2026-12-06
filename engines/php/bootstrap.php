<?php

/**
 * Boots the PHP engine for the site rooted two folders up.
 */

declare(strict_types=1);

if (PHP_VERSION_ID < 80100) {
    http_response_code(500);
    exit('Penrook needs PHP 8.1 or newer. This server runs PHP ' . PHP_VERSION . '.');
}

if (!is_file(__DIR__ . '/vendor/autoload.php')) {
    http_response_code(500);
    exit('Penrook is missing engines/php/vendor/. Upload the full release zip from GitHub, or run "composer install" in engines/php.');
}

require __DIR__ . '/vendor/autoload.php';

(new App\Core\Application(dirname(__DIR__, 2)))->run();
