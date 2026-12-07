<?php

declare(strict_types=1);

namespace App\Http\Controllers\Site;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\SubscriberRepository;
use App\Repositories\ThrottleRepository;
use App\Services\Newsletter;
use App\Support\Cors;

final class NewsletterController extends SiteController
{
    /**
     * POST /subscribe. From the site's own pages (Origin/Referer check), or from a
     * browser on a site listed in "api.cors_origins" (headless front ends), which
     * gets CORS headers and JSON answers.
     */
    public function subscribe(Request $request): Response
    {
        $cors = $request->isSameOrigin() ? null : Cors::listedOrigin($this->app, $request);
        try {
            $response = $this->handleSubscribe($request, $cors !== null);
        } catch (HttpException $e) {
            if ($cors === null) {
                throw $e;
            }
            $response = Response::json(['error' => $e->getMessage()], $e->status);
        }
        return $cors === null ? $response : $this->withCors($response, $cors);
    }

    /** OPTIONS /subscribe: CORS preflight for listed front ends (e.g. a JSON fetch). */
    public function preflight(Request $request): Response
    {
        $cors = Cors::listedOrigin($this->app, $request);
        if ($cors === null) {
            return (new Response('', 403))->header('Vary', 'Origin');
        }
        return $this->withCors(new Response('', 204), $cors)
            ->header('Access-Control-Allow-Methods', 'POST, OPTIONS')
            ->header('Access-Control-Allow-Headers', 'Content-Type, Accept')
            ->header('Access-Control-Max-Age', '86400');
    }

    private function handleSubscribe(Request $request, bool $crossSite): Response
    {
        $json = $crossSite || $request->wantsJson();
        if (!$this->app->setting('newsletter.enabled', true)) {
            $message = 'The newsletter is not open for sign-ups right now.';
            return $json ? Response::json(['error' => $message], 403) : $this->show($message, false);
        }
        if (!$crossSite && !$request->isSameOrigin()) {
            throw new HttpException(419);
        }
        // Honeypot field that themes may include; bots fill it in.
        if ($request->string('website') !== '') {
            return $json ? Response::json(['ok' => true, 'message' => 'Thank you for subscribing!']) : $this->show('Thank you for subscribing!', true);
        }
        $email = strtolower(mb_substr($request->string('email'), 0, 191));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $message = 'That email address does not look right. Please try again.';
            return $json ? Response::json(['error' => $message, 'errors' => ['email' => $message]], 422) : $this->show($message, false, 422);
        }
        $this->app->get(ThrottleRepository::class)->guard('subscribe:' . $request->ip(), 10, 3600);
        $result = $this->app->get(SubscriberRepository::class)->subscribe($email);
        if ($result['new']) {
            $this->app->get(Newsletter::class)->welcome($email, $result['token']);
            $this->app->hooks()->dispatch('subscriber.added', $email);
        }
        if ($json) {
            return Response::json(['ok' => true, 'message' => 'Thank you for subscribing!']);
        }
        return $this->show('Thank you for subscribing! Check your inbox for a confirmation.', true);
    }

    private function withCors(Response $response, string $origin): Response
    {
        return $response->header('Access-Control-Allow-Origin', $origin)->header('Vary', 'Origin');
    }

    /** GET /subscribe?unsubscribe=<token> (link in every newsletter email). */
    public function manage(Request $request): Response
    {
        $token = $request->string('unsubscribe');
        if ($token !== '') {
            $email = $this->app->get(SubscriberRepository::class)->unsubscribeByToken($token);
            return $email !== null
                ? $this->show("$email has been unsubscribed. If you change your mind, you can subscribe again any time.", true)
                : $this->show('This unsubscribe link is invalid or was already used.', false, 404);
        }
        if ($request->string('unsub') !== '') {
            // Old 1.x links carried the email address, which let anyone unsubscribe anyone.
            return $this->show('This unsubscribe link has expired. Please use the link in a recent email.', false, 410);
        }
        return Response::redirect('/');
    }

    private function show(string $message, bool $success, int $status = 200): Response
    {
        return $this->render('newsletters', [
            'page_title' => 'Newsletter – ' . $this->app->setting('site.name'),
            'message' => $message,
            'success' => $success,
        ], $status)->header('X-Robots-Tag', 'noindex');
    }
}
