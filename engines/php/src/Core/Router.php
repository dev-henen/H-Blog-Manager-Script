<?php

declare(strict_types=1);

namespace App\Core;

/**
 * Small regex router with route parameters, groups and middleware.
 *
 *   $router->get('/read/{slug}', [PostController::class, 'show']);
 *   $router->group('/dashboard/api', [$auth], function (Router $r) { ... });
 *
 * Parameters match one path segment by default; use {name:.*} for "rest of path".
 */
final class Router
{
    /** @var list<array{method:string,path:string,regex:string,handler:mixed,middleware:list<callable>}> */
    private array $routes = [];

    private string $prefix = '';

    /** @var list<callable> */
    private array $middleware = [];

    public function get(string $path, mixed $handler): self
    {
        return $this->add(['GET', 'HEAD'], $path, $handler);
    }

    public function post(string $path, mixed $handler): self
    {
        return $this->add(['POST'], $path, $handler);
    }

    public function put(string $path, mixed $handler): self
    {
        return $this->add(['PUT', 'PATCH'], $path, $handler);
    }

    public function delete(string $path, mixed $handler): self
    {
        return $this->add(['DELETE'], $path, $handler);
    }

    public function any(string $path, mixed $handler): self
    {
        return $this->add(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'], $path, $handler);
    }

    /** @param list<string> $methods */
    public function add(array $methods, string $path, mixed $handler): self
    {
        $full = '/' . trim($this->prefix . '/' . trim($path, '/'), '/');
        foreach ($methods as $method) {
            $this->routes[] = [
                'method' => $method,
                'path' => $full,
                'regex' => $this->compile($full),
                'handler' => $handler,
                'middleware' => $this->middleware,
            ];
        }
        return $this;
    }

    /** @param list<callable> $middleware */
    public function group(string $prefix, array $middleware, callable $define): void
    {
        $previousPrefix = $this->prefix;
        $previousMiddleware = $this->middleware;
        $this->prefix = rtrim($previousPrefix . '/' . trim($prefix, '/'), '/');
        $this->middleware = [...$previousMiddleware, ...$middleware];
        $define($this);
        $this->prefix = $previousPrefix;
        $this->middleware = $previousMiddleware;
    }

    /**
     * @return array{handler:mixed,params:array<string,string>,middleware:list<callable>}|null
     * @throws HttpException 405 when the path exists for another method
     */
    public function match(string $method, string $path): ?array
    {
        $allowed = false;
        foreach ($this->routes as $route) {
            if (!preg_match($route['regex'], $path, $m)) {
                continue;
            }
            if ($route['method'] !== $method) {
                $allowed = true;
                continue;
            }
            $params = array_filter($m, 'is_string', ARRAY_FILTER_USE_KEY);
            return ['handler' => $route['handler'], 'params' => $params, 'middleware' => $route['middleware']];
        }
        if ($allowed) {
            throw new HttpException(405);
        }
        return null;
    }

    /**
     * Every registered route in order (for the route contract, shared/contract/routes.json).
     *
     * @return list<array{method:string,path:string,handler:mixed,middleware:list<callable>}>
     */
    public function routes(): array
    {
        return array_map(fn (array $r) => array_diff_key($r, ['regex' => 1]), $this->routes);
    }

    private function compile(string $path): string
    {
        $regex = preg_replace_callback(
            '/\{([a-zA-Z_][a-zA-Z0-9_]*)(?::([^}]+))?\}/',
            fn (array $m) => '(?P<' . $m[1] . '>' . ($m[2] ?? '[^/]+') . ')',
            $path
        );
        return '#^' . $regex . '$#u';
    }
}
