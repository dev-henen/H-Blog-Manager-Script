<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\Application;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\StatsRepository;
use App\Services\Scheduler;
use App\Services\Updater;

final class DashboardController extends AdminController
{
    /** The single-page dashboard shell; every /dashboard/* URL loads it. */
    public function shell(Request $request): Response
    {
        $user = $this->user();
        $auth = $this->auth();
        $this->app->get(\App\Services\CacheWarmer::class)->rememberOrigin($request);
        // Admin traffic doubles as a cron trigger on hosts without real cron.
        if (!function_exists('fastcgi_finish_request')) {
            $this->app->get(Scheduler::class)->tick();
        }
        return $this->app->view()->renderCore('dashboard.twig', [
            'csrf' => $this->app->session()->csrfToken(),
            // Files of this build live under one path, so a browser never mixes two builds.
            'assets' => '/dashboard/assets/b' . AssetController::buildId($this->app->path('shared/dashboard')),
            'boot' => [
                'user' => $user,
                'abilities' => $auth->abilities(),
                'site' => [
                    'name' => $this->app->setting('site.name'),
                    'url' => rtrim($this->app->url('/'), '/'),
                    'timezone' => $this->app->setting('site.timezone'),
                ],
                // Enabled features: each gets a dashboard section with its collections.
                'features' => array_values(array_map(fn ($f) => [
                    'id' => $f['id'],
                    'name' => $f['name'],
                    'icon' => $f['icon'],
                    'kind' => $f['kind'],
                    'collections' => $f['collections'],
                ], $this->app->get(\App\Services\Features\FeatureManager::class)->enabled())),
                'version' => Application::VERSION,
                'update_available' => $auth->can('manage_updates') ? $this->app->get(Updater::class)->status()['available'] : false,
            ],
        ])->header('Cache-Control', 'no-store')->header('X-Robots-Tag', 'noindex');
    }

    public function me(): Response
    {
        return $this->ok(['user' => $this->user(), 'abilities' => $this->auth()->abilities()]);
    }

    public function stats(Request $request): Response
    {
        $this->authorize('access_dashboard');
        $stats = $this->app->get(StatsRepository::class);
        $days = max(7, min(365, $request->int('days', 30)));
        $authorOnly = !$this->auth()->can('edit_others_posts') ? (int) $this->user()['id'] : null;
        return $this->ok([
            'totals' => $stats->totals($authorOnly),
            'views' => $stats->viewsByDay($days),
            'subscribers' => $stats->subscribersByDay($days),
            'top_posts' => $stats->topPosts($days, 6),
        ]);
    }
}
