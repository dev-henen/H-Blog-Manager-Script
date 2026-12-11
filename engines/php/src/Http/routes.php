<?php

declare(strict_types=1);

use App\Core\Application;
use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Core\Router;
use App\Http\Controllers\Admin\AccountController;
use App\Http\Controllers\Admin\AppearanceController;
use App\Http\Controllers\Admin\AssetController;
use App\Http\Controllers\Admin\DashboardController;
use App\Http\Controllers\Admin\DesignController;
use App\Http\Controllers\Admin\FormEntriesController;
use App\Http\Controllers\Admin\FeaturesController;
use App\Http\Controllers\Admin\MediaController;
use App\Http\Controllers\Admin\PagesController;
use App\Http\Controllers\Admin\PostsController;
use App\Http\Controllers\Admin\SettingsController;
use App\Http\Controllers\Admin\SubscribersController;
use App\Http\Controllers\Admin\SystemController;
use App\Http\Controllers\Admin\UsersController;
use App\Http\Controllers\Api\PublicApiController;
use App\Http\Controllers\Site\AuthController;
use App\Http\Controllers\Site\BlogController;
use App\Http\Controllers\Site\ClientController;
use App\Http\Controllers\Site\FormController;
use App\Http\Controllers\Site\FeedController;
use App\Http\Controllers\Site\NewsletterController;
use App\Services\Features\FeatureManager;

/*
 * Every URL the application answers. Plugins can add more through the
 * "routes.register" hook. URLs from 1.x (/read/, /p/, /trends,
 * /view-more-posts, /subscribe, /login, /reset-password) are unchanged.
 */
return function (Router $r, Application $app): void {
    // Signed-in dashboard users only. HTML requests go to /login, API calls get 401.
    $auth = function (Request $req, callable $next) use ($app): Response {
        if (!$app->auth()->check()) {
            if ($req->wantsJson()) {
                throw new HttpException(401);
            }
            $app->session()->set('intended', $req->path);
            return Response::redirect('/login');
        }
        $app->auth()->authorize('access_dashboard');
        return $next($req);
    };

    // CSRF: state-changing dashboard calls need the session token header and same origin.
    $csrf = function (Request $req, callable $next) use ($app): Response {
        if (!in_array($req->method, ['GET', 'HEAD'], true)) {
            $token = $req->header('X-CSRF-Token');
            if (!$app->session()->validCsrf($token) || !$req->isSameOrigin()) {
                throw new HttpException(419);
            }
        }
        return $next($req);
    };

    $apiEnabled = function (Request $req, callable $next) use ($app): Response {
        if (!$app->setting('api.enabled', true)) {
            throw HttpException::notFound('The API is disabled');
        }
        return $next($req);
    };

    // ---- Public site (rendered by the active theme) ----------------------
    $r->get('/', [BlogController::class, 'home']);
    // Posts exist only while the Blog feature is on.
    $blog = $app->installed() && $app->get(FeatureManager::class)->blogEnabled();
    if ($blog) {
        $r->get('/read/{slug}', [BlogController::class, 'post']);
        $r->get('/view-more-posts', [BlogController::class, 'feed']);
        $r->get('/trends', [BlogController::class, 'featured']);
        $r->get('/tag/{slug}', [BlogController::class, 'tag']);
    }
    $r->get('/search', [BlogController::class, 'search']);
    $r->get('/p/{slug}', [BlogController::class, 'page']);
    $r->get('/404', [BlogController::class, 'notFound']);

    // Enabled features' public pages (e.g. /downloads, /downloads/{slug}).
    $app->get(FeatureManager::class)->routes($r);
    $r->get('/error', [BlogController::class, 'error']);

    $r->post('/subscribe', [NewsletterController::class, 'subscribe']);
    $r->add(['OPTIONS'], '/subscribe', [NewsletterController::class, 'preflight']);
    $r->get('/subscribe', [NewsletterController::class, 'manage']);

    // Entries sent with forms made in the page designer.
    $r->post('/forms/{id:[a-z0-9-]+}', [FormController::class, 'submit']);

    $r->get('/login', [AuthController::class, 'login']);
    $r->post('/login', [AuthController::class, 'login']);
    $r->post('/logout', [AuthController::class, 'logout']);
    $r->get('/reset-password', [AuthController::class, 'reset']);
    $r->post('/reset-password', [AuthController::class, 'reset']);
    $r->get('/reset-password/new', [AuthController::class, 'newPassword']);
    $r->post('/reset-password/new', [AuthController::class, 'newPassword']);

    if ($blog) {
        $r->get('/rss.xml', [FeedController::class, 'rss']);
        $r->get('/feed', [FeedController::class, 'rss']);
    }
    $r->get('/sitemap.xml', [FeedController::class, 'sitemap']);
    $r->get('/sitemap.posts.txt', [FeedController::class, 'legacySitemap']);
    $r->get('/sitemap.pages.txt', [FeedController::class, 'legacySitemap']);
    $r->get('/robots.txt', [FeedController::class, 'robots']);
    $r->get('/cron/{key}', [FeedController::class, 'cron']);

    // Client renderer (site.render_mode = client): theme templates + the Twig.js runtime.
    $r->get('/_penrook/templates', [ClientController::class, 'templates']);
    $r->get('/_penrook/client/{path:.+}', [AssetController::class, 'client']);

    // ---- Public JSON API (read-only, published content) -----------------
    $r->group('/api/v1', [$apiEnabled], function (Router $r) {
        $r->get('/site', [PublicApiController::class, 'site']);
        $r->get('/posts', [PublicApiController::class, 'posts']);
        $r->get('/posts/{slug}', [PublicApiController::class, 'post']);
        $r->get('/pages', [PublicApiController::class, 'pages']);
        $r->get('/pages/{slug}', [PublicApiController::class, 'page']);
        $r->get('/tags', [PublicApiController::class, 'tags']);
        // Items of enabled features, e.g. /api/v1/items/downloads.apps
        $r->get('/items/{collection}', [PublicApiController::class, 'items']);
        $r->get('/items/{collection}/{slug}', [PublicApiController::class, 'item']);
    });

    // ---- Dashboard ----------------------------------------------------------
    // Static front-end files (shared/dashboard). Public: they contain no data.
    $r->get('/dashboard/assets/{path:.+}', [AssetController::class, 'dashboard']);

    $r->group('', [$auth], function (Router $r) {
        $r->get('/preview/{id:\d+}', [BlogController::class, 'preview']);
        $r->get('/preview/page/{id:\d+}', [BlogController::class, 'previewPage']);
    });

    $r->group('/dashboard/api', [$auth, $csrf], function (Router $r) {
        $r->get('/me', [DashboardController::class, 'me']);
        $r->get('/stats', [DashboardController::class, 'stats']);

        $r->get('/posts', [PostsController::class, 'index']);
        $r->post('/posts', [PostsController::class, 'store']);
        $r->post('/posts/bulk', [PostsController::class, 'bulk']);
        $r->get('/posts/{id:\d+}', [PostsController::class, 'show']);
        $r->put('/posts/{id:\d+}', [PostsController::class, 'update']);
        $r->delete('/posts/{id:\d+}', [PostsController::class, 'destroy']);
        $r->post('/posts/{id:\d+}/feature', [PostsController::class, 'feature']);

        $r->post('/markdown/preview', [PostsController::class, 'preview']);
        $r->get('/tags', [PostsController::class, 'tags']);
        $r->put('/tags/{id:\d+}', [PostsController::class, 'renameTag']);
        $r->delete('/tags/{id:\d+}', [PostsController::class, 'deleteTag']);
        $r->post('/tags/clean', [PostsController::class, 'cleanTags']);

        $r->get('/pages', [PagesController::class, 'index']);
        $r->post('/pages', [PagesController::class, 'store']);
        $r->post('/pages/reorder', [PagesController::class, 'reorder']);
        $r->post('/pages/design/render', [PagesController::class, 'renderDesign']);
        $r->get('/design/library', [DesignController::class, 'index']);
        $r->get('/design/theme-look', [DesignController::class, 'themeLook']);
        $r->post('/design/library', [DesignController::class, 'store']);
        $r->get('/design/library/{id:\d+}', [DesignController::class, 'show']);
        $r->put('/design/library/{id:\d+}', [DesignController::class, 'update']);
        $r->delete('/design/library/{id:\d+}', [DesignController::class, 'destroy']);
        $r->get('/forms/entries', [FormEntriesController::class, 'index']);
        $r->post('/forms/entries/read', [FormEntriesController::class, 'read']);
        $r->delete('/forms/entries/{id:\d+}', [FormEntriesController::class, 'destroy']);
        $r->get('/pages/{id:\d+}', [PagesController::class, 'show']);
        $r->put('/pages/{id:\d+}', [PagesController::class, 'update']);
        $r->delete('/pages/{id:\d+}', [PagesController::class, 'destroy']);

        $r->get('/media', [MediaController::class, 'index']);
        $r->post('/media', [MediaController::class, 'store']);
        $r->put('/media/{id:\d+}', [MediaController::class, 'update']);
        $r->delete('/media/{id:\d+}', [MediaController::class, 'destroy']);

        $r->get('/subscribers', [SubscribersController::class, 'index']);
        $r->post('/subscribers', [SubscribersController::class, 'store']);
        $r->get('/subscribers/export', [SubscribersController::class, 'export']);
        $r->delete('/subscribers/{id:\d+}', [SubscribersController::class, 'destroy']);
        $r->post('/newsletter/send', [SubscribersController::class, 'broadcast']);
        $r->post('/newsletter/queue/process', [SubscribersController::class, 'processQueue']);
        $r->post('/newsletter/queue/retry', [SubscribersController::class, 'retryQueue']);

        $r->get('/users', [UsersController::class, 'index']);
        $r->post('/users', [UsersController::class, 'store']);
        $r->put('/users/{id:\d+}', [UsersController::class, 'update']);
        $r->delete('/users/{id:\d+}', [UsersController::class, 'destroy']);

        $r->get('/settings', [SettingsController::class, 'show']);
        $r->put('/settings', [SettingsController::class, 'update']);
        $r->post('/settings/test-email', [SettingsController::class, 'testEmail']);
        $r->post('/settings/storage/test', [SettingsController::class, 'testStorage']);

        $r->get('/themes', [AppearanceController::class, 'themes']);
        $r->post('/themes', [AppearanceController::class, 'install']);
        $r->get('/themes/ai-kit', [AppearanceController::class, 'aiKit']);
        $r->post('/themes/{slug}/activate', [AppearanceController::class, 'activate']);
        $r->get('/themes/{slug}/export', [AppearanceController::class, 'export']);
        $r->delete('/themes/{slug}', [AppearanceController::class, 'destroy']);
        $r->get('/features', [FeaturesController::class, 'index']);
        $r->post('/features/{id}', [FeaturesController::class, 'toggle']);
        $r->get('/features/{id}/export', [FeaturesController::class, 'export']);
        $r->delete('/features/{id}', [FeaturesController::class, 'uninstall']);
        $r->get('/items/{collection}', [FeaturesController::class, 'items']);
        $r->get('/items/{collection}/options', [FeaturesController::class, 'options']);
        $r->post('/items/{collection}', [FeaturesController::class, 'store']);
        $r->get('/items/{collection}/{id:\d+}', [FeaturesController::class, 'show']);
        $r->put('/items/{collection}/{id:\d+}', [FeaturesController::class, 'update']);
        $r->delete('/items/{collection}/{id:\d+}', [FeaturesController::class, 'destroy']);

        $r->get('/menus', [AppearanceController::class, 'menus']);
        $r->put('/menus', [AppearanceController::class, 'saveMenus']);
        $r->get('/plugins', [AppearanceController::class, 'plugins']);
        $r->post('/plugins/{slug}', [AppearanceController::class, 'togglePlugin']);
        $r->post('/plugins/{slug}/settings', [AppearanceController::class, 'savePluginSettings']);

        $r->put('/account/profile', [AccountController::class, 'profile']);
        $r->post('/account/password', [AccountController::class, 'password']);
        $r->post('/account/email', [AccountController::class, 'requestEmailChange']);
        $r->post('/account/email/confirm', [AccountController::class, 'confirmEmailChange']);
        $r->get('/account/sessions', [AccountController::class, 'sessions']);
        $r->delete('/account/sessions/{id:\d+}', [AccountController::class, 'revokeSession']);
        $r->post('/account/sessions/revoke-others', [AccountController::class, 'revokeOthers']);

        $r->get('/system', [SystemController::class, 'info']);
        $r->post('/system/cache/clear', [SystemController::class, 'clearCache']);
        $r->get('/system/cache', [SystemController::class, 'cache']);
        $r->put('/system/cache', [SystemController::class, 'configureCache']);
        $r->post('/system/cache/warm', [SystemController::class, 'warmCache']);
        $r->post('/system/database/optimize', [SystemController::class, 'optimizeDatabase']);
        $r->post('/system/scheduler', [SystemController::class, 'runScheduler']);
        $r->post('/system/migrate', [SystemController::class, 'migrate']);
        $r->get('/system/backup', [SystemController::class, 'exportBackup']);
        $r->post('/system/backup', [SystemController::class, 'importBackup']);
        $r->get('/system/uploads.zip', [SystemController::class, 'downloadUploads']);
        $r->get('/activity', [SystemController::class, 'activity']);
        $r->get('/updates', [SystemController::class, 'updates']);
        $r->post('/updates/check', [SystemController::class, 'checkUpdates']);
        $r->post('/updates/install', [SystemController::class, 'installUpdate']);
        $r->post('/updates/rollback', [SystemController::class, 'rollback']);
    });

    // The dashboard is a single-page app: every other /dashboard URL serves the shell.
    $r->group('', [$auth], function (Router $r) {
        $r->get('/dashboard', [DashboardController::class, 'shell']);
        $r->get('/dashboard/{path:.*}', [DashboardController::class, 'shell']);
    });
};
