<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Repositories\ActivityRepository;
use App\Repositories\PostRepository;
use App\Repositories\ThrottleRepository;

/**
 * Background jobs: publish scheduled posts, deliver queued email, check for
 * updates and prune old data.
 *
 * Runs from (in order of preference) a real cron job (`php bin/penrook cron`
 * or the /cron/{key} URL), or automatically at the end of requests on
 * PHP-FPM, or when an admin uses the dashboard. A lock file keeps it to one
 * run per minute.
 */
final class Scheduler
{
    public function __construct(private readonly Application $app)
    {
    }

    /** @return array<string, mixed>|null summary, or null when skipped */
    public function tick(bool $force = false): ?array
    {
        $lockFile = $this->app->path('storage/cache/scheduler.lock');
        if (!$force && is_file($lockFile) && filemtime($lockFile) > time() - 60) {
            return null;
        }
        $fp = @fopen($lockFile, 'c');
        if ($fp === false || !flock($fp, LOCK_EX | LOCK_NB)) {
            return null;
        }
        touch($lockFile);
        $summary = [];
        try {
            $summary['published'] = $this->publishDue();
            $summary['mail'] = $this->app->get(Mailer::class)->processQueue(
                (int) $this->app->setting('newsletter.batch_size', 25)
            );
            $summary['update'] = $this->app->get(Updater::class)->scheduledCheck();
            $this->dailyMaintenance();
            $summary['warmed'] = $this->app->get(CacheWarmer::class)->runIfPending()['warmed'] ?? 0;
            $this->app->hooks()->dispatch('scheduler.tick', $this->app);
        } catch (\Throwable $e) {
            $this->app->report($e);
            $summary['error'] = $e->getMessage();
        } finally {
            flock($fp, LOCK_UN);
            fclose($fp);
        }
        return $summary;
    }

    private function publishDue(): int
    {
        $db = $this->app->db();
        $due = $db->all("SELECT * FROM posts WHERE status = 'scheduled' AND published_at <= CURRENT_TIMESTAMP");
        $service = $this->app->get(PostService::class);
        foreach ($due as $post) {
            $db->run("UPDATE posts SET status = 'published' WHERE id = ?", [(int) $post['id']]);
            $post['status'] = 'published';
            $service->published($post);
        }
        // Posts published directly with "notify" whose announcement has not gone out yet.
        foreach ($this->app->get(PostRepository::class)->dueForNotification() as $post) {
            $service->published($post);
        }
        return count($due);
    }

    private function dailyMaintenance(): void
    {
        $marker = $this->app->path('storage/cache/maintenance.day');
        $today = gmdate('Y-m-d');
        if (@file_get_contents($marker) === $today) {
            return;
        }
        @file_put_contents($marker, $today);
        $db = $this->app->db();
        $db->run('DELETE FROM user_sessions WHERE expires_at < ? OR revoked_at < ?', [\App\Core\Database::ago(7 * 86400), \App\Core\Database::ago(30 * 86400)]);
        $db->run('DELETE FROM password_resets WHERE expires_at < CURRENT_TIMESTAMP');
        $this->app->get(ThrottleRepository::class)->prune();
        $this->app->get(ActivityRepository::class)->prune(365);
        $this->app->get(Mailer::class)->purgeSent(30);
        $this->app->cache()->clear();
    }
}
