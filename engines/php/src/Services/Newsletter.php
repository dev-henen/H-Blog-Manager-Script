<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Repositories\SubscriberRepository;
use App\Support\Str;

final class Newsletter
{
    public function __construct(private readonly Application $app)
    {
    }

    /** Queue one personalised email (with its own unsubscribe link) per active subscriber. */
    public function broadcast(string $subject, string $html): int
    {
        $mailer = $this->app->get(Mailer::class);
        $count = 0;
        $this->app->db()->transaction(function () use ($mailer, $subject, $html, &$count) {
            foreach ($this->app->get(SubscriberRepository::class)->eachActive() as $sub) {
                $mailer->queue((string) $sub['email'], $subject, $html . $this->footer((string) $sub['token']));
                $count++;
            }
        });
        return $count;
    }

    /** @param array<string, mixed> $post */
    public function announcePost(array $post): int
    {
        $url = $this->app->url('/read/' . $post['slug']);
        $title = htmlspecialchars((string) $post['title'], ENT_QUOTES, 'UTF-8');
        $summary = htmlspecialchars(
            (string) ($post['excerpt'] ?: Str::excerpt((string) $post['content'], 400)),
            ENT_QUOTES,
            'UTF-8'
        );
        $image = !empty($post['image'])
            ? '<p><img src="' . htmlspecialchars($this->absolute((string) $post['image']), ENT_QUOTES) . '" alt="" style="max-width:100%;border-radius:8px"></p>'
            : '';
        $html = "<h2 style=\"margin:0 0 12px\"><a href=\"$url\">$title</a></h2>$image<p>$summary</p>"
            . "<p><a href=\"$url\" style=\"display:inline-block;padding:10px 18px;background:#111827;color:#fff;border-radius:6px;text-decoration:none\">Read the post</a></p>";
        return $this->broadcast('New post: ' . $post['title'], $html);
    }

    public function welcome(string $email, string $token): void
    {
        $name = htmlspecialchars((string) $this->app->setting('site.name'), ENT_QUOTES, 'UTF-8');
        $this->app->get(Mailer::class)->queue(
            $email,
            'Thanks for subscribing to ' . $this->app->setting('site.name'),
            "<p>You're subscribed to <strong>$name</strong>. We'll email you when new posts are published, and never send spam.</p>"
            . $this->footer($token)
        );
    }

    public function unsubscribeUrl(string $token): string
    {
        return $this->app->url('/subscribe?unsubscribe=' . $token);
    }

    private function footer(string $token): string
    {
        $url = htmlspecialchars($this->unsubscribeUrl($token), ENT_QUOTES);
        return "<hr style=\"border:0;border-top:1px solid #e5e7eb;margin:24px 0\"><p style=\"font-size:12px;color:#6b7280\">"
            . "Don't want these emails? <a href=\"$url\">Unsubscribe</a>.</p>";
    }

    private function absolute(string $url): string
    {
        return preg_match('#^https?://#i', $url) ? $url : $this->app->url($url);
    }
}
