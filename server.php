<?php

/**
 * Router for PHP's built-in web server (local development only):
 *
 *     php -S localhost:8000 server.php
 *
 * Mirrors .htaccess: blocks private folders, serves static files directly,
 * and sends everything else to index.php.
 */

$path = rawurldecode(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');

if (preg_match('#^/(config|engines|shared|storage|docs|node_modules)(/|$)#', $path)
    || preg_match('#\.(twig|tpl|lock|sql|ini|env|md|penrook)$#i', $path)
    || preg_match('#^/(composer\.json|package\.json)$#', $path)
    || preg_match('#^/uploads/.*\.(php\d?|phtml|phar)$#i', $path)) {
    http_response_code(404);
    echo 'Not found';
    return true;
}

$file = __DIR__ . $path;
if ($path !== '/' && is_file($file) && basename($file) !== 'index.php' && basename($file) !== 'server.php') {
    return false; // let the built-in server send the static file
}

require __DIR__ . '/index.php';
