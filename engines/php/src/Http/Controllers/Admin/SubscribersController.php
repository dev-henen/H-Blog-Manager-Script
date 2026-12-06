<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\ActivityRepository;
use App\Repositories\SubscriberRepository;
use App\Services\Mailer;
use App\Services\Newsletter;

final class SubscribersController extends AdminController
{
    public function index(Request $request): Response
    {
        $this->authorize('manage_subscribers');
        $repo = $this->app->get(SubscriberRepository::class);
        $result = $repo->paginate(mb_substr($request->string('q'), 0, 100), $request->string('status'), $this->page($request), $this->perPage($request, 50));
        $result['counts'] = $repo->counts();
        $result['queue'] = $this->app->get(Mailer::class)->queueCounts();
        return $this->ok($result);
    }

    public function store(Request $request): Response
    {
        $this->authorize('manage_subscribers');
        $added = 0;
        $invalid = [];
        $raw = (string) $request->input('emails', $request->string('email'));
        foreach (preg_split('/[\s,;]+/', $raw) ?: [] as $email) {
            $email = strtolower(trim($email));
            if ($email === '') {
                continue;
            }
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                $invalid[] = $email;
                continue;
            }
            if ($this->app->get(SubscriberRepository::class)->subscribe($email)['new']) {
                $added++;
            }
        }
        $this->app->get(ActivityRepository::class)->log('subscribers.import', "$added added");
        return $this->ok(['added' => $added, 'invalid' => $invalid, 'message' => "$added subscriber(s) added" . ($invalid ? ', ' . count($invalid) . ' invalid skipped' : '')]);
    }

    public function destroy(Request $request): Response
    {
        $this->authorize('manage_subscribers');
        $this->app->get(SubscriberRepository::class)->delete($this->id($request));
        return $this->ok(['message' => 'Subscriber removed']);
    }

    public function export(Request $request): Response
    {
        $this->authorize('manage_subscribers');
        $rows = $this->app->get(SubscriberRepository::class)->export($request->string('status', 'active'));
        $out = fopen('php://temp', 'r+');
        fputcsv($out, ['email', 'status', 'subscribed_at']);
        foreach ($rows as $r) {
            fputcsv($out, [$r['email'], $r['status'], $r['created_at']]);
        }
        rewind($out);
        $csv = (string) stream_get_contents($out);
        fclose($out);
        return Response::download($csv, 'subscribers-' . gmdate('Y-m-d') . '.csv', 'text/csv; charset=UTF-8');
    }

    public function broadcast(Request $request): Response
    {
        $this->authorize('send_newsletter');
        $subject = mb_substr($request->string('subject'), 0, 200);
        $body = (string) $request->input('body', '');
        if ($subject === '' || trim(strip_tags($body)) === '') {
            throw HttpException::badRequest('Add a subject and a message.', [
                'subject' => $subject === '' ? 'Required' : null,
                'body' => trim(strip_tags($body)) === '' ? 'Required' : null,
            ]);
        }
        if ($request->bool('test')) {
            $this->app->get(Mailer::class)->send((string) $this->user()['email'], '[Test] ' . $subject, $body);
            return $this->ok(['message' => 'Test email sent to ' . $this->user()['email']]);
        }
        $count = $this->app->get(Newsletter::class)->broadcast($subject, $body);
        $this->app->get(ActivityRepository::class)->log('newsletter.send', "$subject ($count)");
        return $this->ok(['queued' => $count, 'message' => "Newsletter queued for $count subscriber(s). It is delivered in batches in the background."]);
    }

    public function processQueue(): Response
    {
        $this->authorize('send_newsletter');
        $result = $this->app->get(Mailer::class)->processQueue((int) $this->app->setting('newsletter.batch_size', 25));
        return $this->ok($result + ['queue' => $this->app->get(Mailer::class)->queueCounts(), 'message' => "Sent {$result['sent']}, failed {$result['failed']}"]);
    }

    public function retryQueue(): Response
    {
        $this->authorize('send_newsletter');
        $n = $this->app->get(Mailer::class)->retryFailed();
        return $this->ok(['message' => "$n failed email(s) will be retried"]);
    }
}
