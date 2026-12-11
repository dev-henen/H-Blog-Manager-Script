<?php

declare(strict_types=1);

namespace App\Http\Controllers\Site;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\PageRepository;
use App\Repositories\TagRepository;
use App\Support\Presenter;
use App\Support\Str;

/** Public pages: home, posts, feed, featured, tags, search, custom pages, preview. */
final class BlogController extends SiteController
{
    public function home(Request $request): Response
    {
        return $this->cached($request, function () use ($request) {
            $page = $this->pageNumber($request);
            $site = (string) $this->app->setting('site.name');
            $features = $this->app->get(\App\Services\Features\FeatureItems::class);
            $context = [
                'page_title' => $page > 1 ? "$site – Page $page" : $site,
                // Newest items of each enabled feature, e.g. recipes and events, for the home page.
                'feature_sections' => $page === 1 ? $features->sections(6) : [],
                'og' => $this->og($site, (string) $this->app->setting('site.description')),
            ];
            if (!$this->app->get(\App\Services\Features\FeatureManager::class)->blogEnabled()) {
                if ($page > 1) {
                    throw HttpException::notFound();
                }
                // No blog: the home page shows the features only.
                return $this->render('home', $context + [
                    'posts' => [], 'featured_posts' => [], 'recent_posts' => [], 'popular_post' => null,
                    'pagination' => Presenter::pagination(1, 1, 0, '/'),
                ]);
            }
            $result = $this->posts()->paginate(['visible' => true], $page, $this->perPage());
            if ($page > 1 && $result['items'] === []) {
                throw HttpException::notFound();
            }
            $popular = $this->posts()->list(['visible' => true, 'order' => 'views'], 1);
            return $this->render('home', $this->common() + $context + [
                'posts' => Presenter::posts($result['items']),
                'popular_post' => isset($popular[0]) && (int) $popular[0]['views'] > 0 ? Presenter::post($popular[0]) : null,
                'pagination' => Presenter::pagination($page, $result['pages'], $result['total'], '/'),
            ]);
        }, ['page']);
    }

    public function post(Request $request): Response
    {
        $slug = $request->param('slug');
        $id = $this->posts()->visibleIdBySlug($slug);
        if ($id === null) {
            throw HttpException::notFound('Post not found');
        }
        if (!Str::isBot($request->userAgent()) && !$this->app->auth()->check()) {
            $this->posts()->recordView($id);
        }
        return $this->cached($request, fn () => $this->renderPost((array) $this->posts()->findBySlug($slug)));
    }

    /** Draft preview for logged-in editors: /preview/{id} */
    public function preview(Request $request): Response
    {
        $post = $this->posts()->find((int) $request->param('id'));
        if ($post === null) {
            throw HttpException::notFound('Post not found');
        }
        $this->app->auth()->authorize('edit_post', $post);
        return $this->renderPost($post, true)->header('X-Robots-Tag', 'noindex');
    }

    private function renderPost(array $row, bool $preview = false): Response
    {
        $post = Presenter::post($row, true);
        $adjacent = $this->posts()->adjacent($row);
        return $this->render('post', $this->common() + [
            'page_title' => $post['title'] . ' – ' . $this->app->setting('site.name'),
            'post' => $post,
            'related' => Presenter::posts($this->posts()->related($row, 4)),
            'previous_post' => $adjacent['previous'] ? ['title' => $adjacent['previous']['title'], 'url' => '/read/' . $adjacent['previous']['slug']] : null,
            'next_post' => $adjacent['next'] ? ['title' => $adjacent['next']['title'], 'url' => '/read/' . $adjacent['next']['slug']] : null,
            'is_preview' => $preview,
            'og' => $this->og($post['title'], $post['meta_description'], $post['has_image'] ? $post['image'] : null, $post['url'], 'article'),
        ]);
    }

    /** /view-more-posts: full feed page, or an HTML fragment when ?offset= is given (infinite scroll). */
    public function feed(Request $request): Response
    {
        if (isset($request->query['offset'])) {
            $offset = max(0, $request->int('offset'));
            return $this->cached($request, function () use ($offset) {
                $posts = $this->posts()->list(['visible' => true], $this->perPage(), $offset);
                if ($posts === []) {
                    return Response::noContent();
                }
                return $this->render('home-recent-posts-container', ['posts' => Presenter::posts($posts)]);
            }, ['offset']);
        }
        return $this->cached($request, function () use ($request) {
            $page = $this->pageNumber($request);
            $result = $this->posts()->paginate(['visible' => true], $page, $this->perPage());
            return $this->render('view-more-posts', $this->common() + [
                'page_title' => 'Feed – ' . $this->app->setting('site.name'),
                'posts' => Presenter::posts($result['items']),
                'pagination' => Presenter::pagination($page, $result['pages'], $result['total'], '/view-more-posts'),
                'og' => $this->og('Feed', (string) $this->app->setting('site.description')),
            ]);
        }, ['page']);
    }

    /** /trends: featured posts. */
    public function featured(Request $request): Response
    {
        return $this->cached($request, function () {
            $featured = Presenter::posts($this->posts()->list(['visible' => true, 'featured' => true, 'order' => 'featured'], 200));
            return $this->render('featured-posts', [
                'page_title' => 'Featured posts – ' . $this->app->setting('site.name'),
                'featured_posts' => $featured,
                'recent_posts' => Presenter::posts($this->posts()->list(['visible' => true], 10)),
                'og' => $this->og('Featured posts', (string) $this->app->setting('site.description')),
            ]);
        });
    }

    public function tag(Request $request): Response
    {
        return $this->cached($request, function () use ($request) {
            $tag = $this->app->get(TagRepository::class)->findBySlug($request->param('slug'));
            if ($tag === null) {
                throw HttpException::notFound('Tag not found');
            }
            $page = $this->pageNumber($request);
            $result = $this->posts()->paginate(['visible' => true, 'tag' => $tag['slug']], $page, $this->perPage());
            $posts = Presenter::posts($result['items']);
            $context = $this->common() + [
                'page_title' => $tag['name'] . ' – ' . $this->app->setting('site.name'),
                'tag' => ['name' => $tag['name'], 'slug' => $tag['slug'], 'url' => '/tag/' . $tag['slug']],
                'posts' => $posts,
                // Themes without tag.twig fall back to search.twig:
                'query' => $tag['name'],
                'results' => $posts,
                'pagination' => Presenter::pagination($page, $result['pages'], $result['total'], '/tag/' . $tag['slug']),
                'og' => $this->og($tag['name'], 'Posts tagged ' . $tag['name']),
            ];
            return $this->render($this->app->view()->exists('tag') ? 'tag' : 'search', $context);
        }, ['page']);
    }

    public function search(Request $request): Response
    {
        $query = mb_substr($request->string('q'), 0, 100);
        if ($query === '') {
            return Response::redirect('/');
        }
        $page = $this->pageNumber($request);
        $perPage = $this->perPage();
        $blog = $this->app->get(\App\Services\Features\FeatureManager::class)->blogEnabled();
        $results = $blog ? $this->posts()->search($query, $perPage + 1, ($page - 1) * $perPage) : [];
        $hasMore = count($results) > $perPage;
        $results = Presenter::posts(array_slice($results, 0, $perPage));
        $base = '/search?q=' . rawurlencode($query);
        return $this->render('search', $this->common() + [
            'page_title' => 'Search: ' . $query,
            'query' => $query,
            'results' => $results,
            // Matching items of enabled features (first page only), each with `collection` labels.
            'item_results' => $page === 1 ? $this->app->get(\App\Services\Features\FeatureItems::class)->search($query, 30) : [],
            'pagination' => [
                'page' => $page,
                'previous' => $page > 1 ? $base . '&page=' . ($page - 1) : null,
                'next' => $hasMore ? $base . '&page=' . ($page + 1) : null,
            ],
            'og' => $this->og('Search', (string) $this->app->setting('site.description')),
        ])->header('X-Robots-Tag', 'noindex');
    }

    public function page(Request $request): Response
    {
        return $this->cached($request, function () use ($request) {
            $row = $this->app->get(PageRepository::class)->findBySlug($request->param('slug'));
            if ($row === null) {
                throw HttpException::notFound('Page not found');
            }
            return $this->renderPage($row);
        });
    }

    /** /preview/page/{id}: a page as it is saved, drafts included (signed-in editors). */
    public function previewPage(Request $request): Response
    {
        $this->app->auth()->authorize('manage_pages');
        $row = $this->app->get(PageRepository::class)->find((int) $request->param('id'));
        if ($row === null) {
            throw HttpException::notFound('Page not found');
        }
        // The dashboard shows previews in its page cards, so the site itself may frame them.
        return $this->renderPage($row)->header('X-Robots-Tag', 'noindex')->header('Cache-Control', 'no-store')
            ->header('X-Frame-Options', 'SAMEORIGIN')->header('Content-Security-Policy', "frame-ancestors 'self'");
    }

    private function renderPage(array $row): Response
    {
        $page = Presenter::page($row);
        $context = [
            'page_title' => $page['title'] . ' – ' . $this->app->setting('site.name'),
            'page' => $page,
            'og' => $this->og($page['title'], $page['meta_description'], null, $page['url']),
        ];
        // A full-canvas design is the whole page: no theme around it. App-style requests get the HTML too, which
        // tells the client to load the page normally.
        if ($page['design'] && $page['layout'] === 'canvas') {
            return Response::html($this->app->view()->renderCanvas($context));
        }
        return $this->render('page', $context);
    }

    /** Legacy ErrorDocument targets from the 1.x .htaccess. */
    public function notFound(): Response
    {
        throw HttpException::notFound('Page not found');
    }

    public function error(): Response
    {
        throw new HttpException(500);
    }
}
