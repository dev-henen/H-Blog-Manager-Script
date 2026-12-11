<?php

declare(strict_types=1);

namespace App\Core;

use App\Repositories\SettingsRepository;
use App\Services\Auth;
use App\Services\Installer;
use App\Services\Scheduler;

/**
 * Application kernel and service locator.
 *
 * Services and repositories are created lazily on first use with
 * `$app->get(SomeClass::class)`; each receives the Application in its
 * constructor. That keeps the boot path for a cached page tiny.
 */
final class Application
{
    public const VERSION = '2.0.0';

    /** @var array<string, mixed> */
    public array $config = [];

    /** @var array<class-string, object> */
    private array $instances = [];

    /** @var array<string, string>|null class => replacement class (config "bindings" + bind()) */
    private ?array $bindings = null;

    private ?Request $request = null;

    private bool $pluginsLoaded = false;

    public function __construct(public readonly string $root)
    {
        $this->config = self::readConfig($this->path('config/config.php'));
        date_default_timezone_set('UTC');
        $debug = (bool) ($this->config['app']['debug'] ?? false);
        error_reporting(E_ALL);
        ini_set('display_errors', $debug ? '1' : '0');
        ini_set('log_errors', '1');
        ini_set('error_log', $this->path('storage/logs/php-error.log'));
    }

    /**
     * config/config.php is engine-neutral: a PHP guard line (so the web server
     * never reveals it) followed by JSON that any engine can parse.
     *
     * @return array<string, mixed>
     */
    public static function readConfig(string $file): array
    {
        if (!is_file($file)) {
            return [];
        }
        $raw = (string) file_get_contents($file);
        $json = preg_replace('/^<\?php.*?\?>\s*/s', '', $raw, 1) ?? $raw;
        $config = json_decode($json, true);
        return is_array($config) ? $config : [];
    }

    /** @param array<string, mixed> $config */
    public static function writeConfig(string $file, array $config): bool
    {
        @mkdir(dirname($file), 0775, true);
        $body = "<?php http_response_code(404); exit; /* Penrook config: JSON below. Keep this file private. */ ?>\n"
            . json_encode($config, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n";
        $ok = @file_put_contents($file, $body, LOCK_EX) !== false;
        if ($ok) {
            @chmod($file, 0640);
            if (function_exists('opcache_invalidate')) {
                @opcache_invalidate($file, true);
            }
        }
        return $ok;
    }

    public function installed(): bool
    {
        return isset($this->config['db']['name'], $this->config['app']['key']);
    }

    public function debug(): bool
    {
        return (bool) ($this->config['app']['debug'] ?? false);
    }

    public function path(string $relative = ''): string
    {
        return rtrim($this->root . '/' . ltrim($relative, '/'), '/');
    }

    /**
     * @template T of object
     * @param class-string<T> $class
     * @return T
     */
    public function get(string $class): object
    {
        if (isset($this->instances[$class])) {
            return $this->instances[$class];
        }
        $concrete = $this->bindings()[$class] ?? $class;
        if ($concrete !== $class && (!class_exists($concrete) || !is_a($concrete, $class, true))) {
            throw new \RuntimeException("Binding for $class must name a class that extends it; got $concrete.");
        }
        return $this->instances[$class] = new $concrete($this);
    }

    /** Register a pre-built instance (tests, plugins replacing a service). */
    public function set(string $class, object $instance): void
    {
        $this->instances[$class] = $instance;
    }

    /**
     * Use another class wherever $class is asked for, e.g. a MongoDB version of
     * PostRepository. The replacement must extend $class (so every type hint
     * still holds) and take the Application in its constructor. Bind before the
     * service is first used; config.json "bindings" does the same from config.
     *
     * @param class-string $class
     * @param class-string $concrete
     */
    public function bind(string $class, string $concrete): void
    {
        $this->bindings(); // load config bindings first so they are not skipped later
        $this->bindings[ltrim($class, '\\')] = ltrim($concrete, '\\');
        unset($this->instances[$class]);
    }

    /** @return array<string, string> */
    private function bindings(): array
    {
        if ($this->bindings === null) {
            $this->bindings = [];
            foreach ((array) ($this->config['bindings'] ?? []) as $from => $to) {
                if (is_string($from) && is_string($to) && $to !== '') {
                    $this->bindings[ltrim($from, '\\')] = ltrim($to, '\\');
                }
            }
        }
        return $this->bindings;
    }

    public function db(): Database
    {
        return $this->instances[Database::class] ??= new Database($this->config['db'] ?? []);
    }

    public function cache(): Cache
    {
        return $this->instances[Cache::class] ??= new Cache(
            $this->path('storage/cache'),
            (array) ($this->config['cache'] ?? []),
            fn (\Throwable $e) => $this->report(new \RuntimeException('Redis cache unavailable, using files: ' . $e->getMessage(), 0, $e))
        );
    }

    public function session(): Session
    {
        return $this->instances[Session::class] ??= new Session(
            $this->request?->isSecure() ?? false,
            $this->path('storage/sessions')
        );
    }

    public function hooks(): Hooks
    {
        return $this->instances[Hooks::class] ??= new Hooks();
    }

    public function settings(): SettingsRepository
    {
        return $this->get(SettingsRepository::class);
    }

    public function setting(string $key, mixed $default = null): mixed
    {
        return $this->settings()->get($key, $default);
    }

    public function view(): View
    {
        return $this->get(View::class);
    }

    public function auth(): Auth
    {
        return $this->get(Auth::class);
    }

    public function request(): Request
    {
        return $this->request ??= Request::fromGlobals();
    }

    /** Absolute site URL (setting wins over the request host). */
    public function url(string $path = '/'): string
    {
        $base = rtrim((string) $this->setting('site.url', ''), '/');
        if ($base === '') {
            $base = $this->request()->baseUrl();
        }
        return $base . '/' . ltrim($path, '/');
    }

    public function run(): void
    {
        $request = $this->request = Request::fromGlobals();
        $response = $this->handle($request);
        $response->send();

        // Poor man's cron: when PHP-FPM can release the client first, use the
        // tail of the request to publish scheduled posts and send queued mail.
        if ($this->installed() && function_exists('fastcgi_finish_request')) {
            fastcgi_finish_request();
            $this->get(Scheduler::class)->tick();
            $this->get(\App\Services\CacheWarmer::class)->runIfPending();
        }
    }

    public function handle(Request $request): Response
    {
        $this->request = $request;
        try {
            if (!$this->installed()) {
                $response = $this->get(Installer::class)->handle($request);
            } else {
                $response = $this->dispatch($request);
            }
        } catch (HttpException $e) {
            $response = $this->errorResponse($request, $e);
        } catch (\Throwable $e) {
            $this->report($e);
            $response = $this->errorResponse($request, new HttpException(500), $e);
        }
        return $this->secureHeaders($response);
    }

    private function dispatch(Request $request): Response
    {
        $pending = $this->path('storage/cache/migrate.pending');
        if (is_file($pending)) {
            // Set by the updater: run the new release's migrations with the new code loaded.
            @unlink($pending);
            $this->get(Migrator::class)->migrate();
            $this->settings()->rebuild();
            // Themes carry their own copy of the shared runtime: bring every copy up to date.
            $this->get(\App\Services\ThemeManager::class)->refreshRuntimes();
        }
        $this->loadPlugins();
        $this->get(\App\Services\Features\FeatureManager::class)->boot();
        $router = new Router();
        (require $this->path('engines/php/src/Http/routes.php'))($router, $this);
        $this->hooks()->dispatch('routes.register', $router, $this);

        if ($this->setting('site.maintenance') && $this->blockedByMaintenance($request)) {
            return $this->view()->renderCore('maintenance.twig', [
                'message' => $this->setting('site.maintenance_message'),
            ], 503)->header('Retry-After', '3600');
        }

        $match = $router->match($request->method, $request->path);
        if ($match === null) {
            throw HttpException::notFound('Page not found');
        }
        $request->params = $match['params'];

        $core = fn (Request $r): Response => $this->callHandler($match['handler'], $r);
        $pipeline = array_reduce(
            array_reverse($match['middleware']),
            fn (callable $next, callable $middleware) => fn (Request $r) => $middleware($r, $next),
            $core
        );
        $response = $pipeline($request);
        return $response instanceof Response ? $response : Response::html((string) $response);
    }

    private function callHandler(mixed $handler, Request $request): Response
    {
        if (is_array($handler) && is_string($handler[0])) {
            $handler = [$this->get($handler[0]), $handler[1]];
        }
        $result = $handler($request, $this);
        return $result instanceof Response ? $result : Response::html((string) $result);
    }

    public function loadPlugins(): void
    {
        if ($this->pluginsLoaded) {
            return;
        }
        $this->pluginsLoaded = true;
        foreach ((array) $this->setting('plugins.enabled', []) as $name) {
            $name = preg_replace('/[^a-z0-9_-]/i', '', (string) $name);
            $file = $this->path("plugins/$name/plugin.php");
            if ($name === '' || !is_file($file)) {
                continue;
            }
            try {
                // Require each plugin once per process (it may declare functions or
                // classes); later Application instances, e.g. the cache warmer's,
                // reuse its boot closure.
                static $boots = [];
                $boot = array_key_exists($file, $boots) ? $boots[$file] : ($boots[$file] = require $file);
                if (is_callable($boot)) {
                    $boot($this);
                }
            } catch (\Throwable $e) {
                $this->report($e);
            }
        }
    }

    private function blockedByMaintenance(Request $request): bool
    {
        foreach (['/login', '/logout', '/dashboard', '/reset-password', '/cron'] as $open) {
            if ($request->path === $open || str_starts_with($request->path, $open . '/')) {
                return false;
            }
        }
        return !$this->auth()->check();
    }

    public function errorResponse(Request $request, HttpException $e, ?\Throwable $original = null): Response
    {
        $message = $e->getMessage();
        if ($original !== null && $this->debug()) {
            $message = get_class($original) . ': ' . $original->getMessage()
                . ' in ' . $original->getFile() . ':' . $original->getLine();
        }
        // The client renderer asks for JSON too, but wants the themed error page's context.
        $themedContext = $request->header('X-Penrook-Render') === 'context' && !str_starts_with($request->path, '/api/')
            && !str_starts_with($request->path, '/dashboard');
        if ($request->wantsJson() && !$themedContext) {
            $payload = ['error' => $message];
            if ($e->errors !== []) {
                $payload['errors'] = $e->errors;
            }
            return Response::json($payload, $e->status);
        }
        try {
            if (!$this->installed()) {
                throw new \RuntimeException('not installed');
            }
            $template = $e->status === 404 ? '404' : 'error';
            return $this->view()->render($template, [
                'page_title' => $e->status === 404 ? 'Page not found' : 'Something went wrong',
                'status' => $e->status,
                'message' => $message,
            ], $e->status);
        } catch (\Throwable) {
            $safe = htmlspecialchars($message, ENT_QUOTES);
            return Response::html(
                "<!doctype html><meta charset=utf-8><title>Error {$e->status}</title>"
                . "<div style='font:16px system-ui;max-width:640px;margin:15vh auto;padding:0 20px'>"
                . "<h1>Error {$e->status}</h1><p>$safe</p><p><a href='/'>Go home</a></p></div>",
                $e->status
            );
        }
    }

    public function report(\Throwable $e): void
    {
        $line = sprintf(
            "[%s] %s: %s in %s:%d\n%s\n",
            gmdate('c'),
            get_class($e),
            $e->getMessage(),
            $e->getFile(),
            $e->getLine(),
            $e->getTraceAsString()
        );
        $dir = $this->path('storage/logs');
        if (!is_dir($dir)) {
            @mkdir($dir, 0775, true);
        }
        @file_put_contents($dir . '/app-' . gmdate('Y-m-d') . '.log', $line, FILE_APPEND | LOCK_EX);
    }

    private function secureHeaders(Response $response): Response
    {
        // Not framed anywhere, unless the response says otherwise (page previews in the dashboard).
        if ($response->getHeader('Content-Security-Policy') === null) {
            $response->header('X-Frame-Options', 'DENY')->header('Content-Security-Policy', "frame-ancestors 'none'");
        }
        $response->header('X-Content-Type-Options', 'nosniff')
            ->header('Referrer-Policy', 'strict-origin-when-cross-origin');
        if ($this->request?->isSecure()) {
            $response->header('Strict-Transport-Security', 'max-age=15552000');
        }
        return $response;
    }
}
