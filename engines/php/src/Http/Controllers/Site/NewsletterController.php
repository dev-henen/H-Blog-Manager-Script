<?php

declare(strict_types=1);

namespace App\Http\Controllers\Site;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\SubscriberRepository;
use App\Repositories\ThrottleRepository;
use App\Services\Newsletter;

final class NewsletterController extends SiteController
{
    public function subscribe(Request $request): Response
    {
        if (!$this->app->setting('newsletter.enabled', true)) {
            return $this->show('The newsletter is not open for sign-ups right now.', false);
        }
        if (!$request->isSameOrigin()) {
            throw new HttpException(419);
        }
        // Honeypot field that themes may include; bots fill it in.
        if ($request->string('website') !== '') {
            return $this->show('Thank you for subscribing!', true);
        }
        $email = strtolower(mb_substr($request->string('email'), 0, 191));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            return $this->show('That email address does not look right. Please try again.', false, 422);
        }
        $this->app->get(ThrottleRepository::class)->guard('subscribe:' . $request->ip(), 10, 3600);
        $result = $this->app->get(SubscriberRepository::class)->subscribe($email);
        if ($result['new']) {
            $this->app->get(Newsletter::class)->welcome($email, $result['token']);
            $this->app->hooks()->dispatch('subscriber.added', $email);
        }
        if ($request->wantsJson()) {
            return Response::json(['ok' => true, 'message' => 'Thank you for subscribing!']);
        }
        return $this->show('Thank you for subscribing! Check your inbox for a confirmation.', true);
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
