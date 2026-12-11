<?php

/**
 * Router for PHP's built-in web server (local development only):
 *
 *     php engines/php/bin/penrook serve
 *     (or: php -S localhost:8000 -t . engines/php/server.php from the site root)
 *
 * Mirrors .htaccess: blocks private folders, serves static files directly,
 * and sends everything else to index.php.
 */

$root = dirname(__DIR__, 2);
$path = rawurldecode(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');

if (preg_match('#^/(config|engines|shared|storage|docs|desktop|node_modules)(/|$)#', $path)
    || preg_match('#\.(twig|tpl|lock|sql|ini|env|md|penrook)$#i', $path)
    || preg_match('#^/(themes|plugins)/.*\.(json|php\d?|phtml|phar)$#i', $path)
    || preg_match('#^/plugins/#', $path)
    || preg_match('#^/uploads/.*\.(php\d?|phtml|phar)$#i', $path)) {
    http_response_code(404);
    echo 'Not found';
    return true;
}

$file = $root . $path;
if ($path !== '/' && is_file($file) && basename($file) !== 'index.php') {
    return false; // let the built-in server send the static file
}

require $root . '/index.php';
