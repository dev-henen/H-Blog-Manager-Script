<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\ActivityRepository;
use App\Repositories\SettingsRepository;
use App\Services\Mailer;
use App\Services\Media\MediaStorage;
use App\Services\SiteTypes;

final class SettingsController extends AdminController
{
    /** Settings editable from the dashboard, with their validation type. */
    private const EDITABLE = [
        'site.name' => 'string:120', 'site.description' => 'string:300', 'site.url' => 'url',
        'site.language' => 'string:10', 'site.timezone' => 'timezone', 'site.date_format' => 'string:30',
        'site.logo' => 'string:500', 'site.posts_per_page' => 'int:1:100', 'site.cookie_notice' => 'bool',
        'site.maintenance' => 'bool', 'site.maintenance_message' => 'string:500',
        'social.links' => 'social',
        'seo.head_code' => 'code', 'seo.footer_code' => 'code', 'seo.noindex' => 'bool',
        'cache.page_ttl' => 'int:0:86400', 'api.enabled' => 'bool',
        'site.render_mode' => 'enum:server,client,headless', 'site.frontend_url' => 'url', 'api.cors_origins' => 'origins',
        'newsletter.enabled' => 'bool', 'newsletter.batch_size' => 'int:1:500',
        'mail.transport' => 'enum:mail,smtp', 'mail.from_address' => 'email', 'mail.from_name' => 'string:120',
        'mail.smtp_host' => 'string:190', 'mail.smtp_port' => 'int:1:65535', 'mail.smtp_user' => 'string:190',
        'mail.smtp_pass' => 'secret', 'mail.smtp_encryption' => 'enum:tls,ssl,none',
        'media.max_image_mb' => 'int:1:200', 'media.max_video_mb' => 'int:1:5000',
        'media.optimize' => 'bool', 'media.max_width' => 'int:320:10000', 'media.quality' => 'int:40:100', 'media.webp' => 'bool',
        'storage.driver' => 'enum:local,s3,cloudinary,bunny,azure', 'storage.keep_local' => 'bool',
        'storage.s3_provider' => 'enum:aws,r2,b2,spaces,wasabi,gcs,linode,scaleway,oracle,other',
        'storage.bunny_zone' => 'string:120', 'storage.bunny_key' => 'secret', 'storage.bunny_region' => 'enum:,de,ny,la,sg,syd,uk,se,br,jh',
        'storage.bunny_public_url' => 'url', 'storage.bunny_prefix' => 'string:120',
        'storage.azure_account' => 'string:64', 'storage.azure_key' => 'secret', 'storage.azure_container' => 'string:63',
        'storage.azure_endpoint' => 'url', 'storage.azure_public_url' => 'url', 'storage.azure_prefix' => 'string:120',
        'storage.s3_endpoint' => 'url', 'storage.s3_region' => 'string:40', 'storage.s3_bucket' => 'string:120',
        'storage.s3_key' => 'string:200', 'storage.s3_secret' => 'secret', 'storage.s3_path_style' => 'bool',
        'storage.s3_prefix' => 'string:120', 'storage.s3_public_url' => 'url', 'storage.s3_acl_public' => 'bool',
        'storage.cloudinary_cloud' => 'string:120', 'storage.cloudinary_key' => 'string:120',
        'storage.cloudinary_secret' => 'secret', 'storage.cloudinary_folder' => 'string:120',
        'delivery.provider' => 'enum:none,cdn,cloudinary,imgix,imagekit,cloudflare', 'delivery.base_url' => 'url',
        'delivery.cloudinary_cloud' => 'string:120',
        'updates.mode' => 'enum:manual,auto,paused', 'updates.repo' => 'repo', 'updates.prerelease' => 'bool',
    ];

    public function show(): Response
    {
        $this->authorize('manage_settings');
        $all = $this->app->settings()->all();
        $out = [];
        foreach (array_keys(self::EDITABLE) as $key) {
            $out[$key] = in_array($key, SettingsRepository::SECRET, true)
                ? (empty($all[$key]) ? '' : '********')
                : ($all[$key] ?? null);
        }
        $key = (string) ($this->app->config['app']['key'] ?? '');
        return $this->ok([
            'settings' => $out,
            'timezones' => \DateTimeZone::listIdentifiers(),
            'cron_url' => $this->app->url('/cron/' . substr(hash_hmac('sha256', 'cron', $key), 0, 32)),
            'php' => ['upload_max_filesize' => ini_get('upload_max_filesize'), 'post_max_size' => ini_get('post_max_size')],
            'image_engine' => \App\Services\ImageOptimizer::engine(),
            'webp' => \App\Services\ImageOptimizer::canWebp(),
        ]);
    }

    public function update(Request $request): Response
    {
        $this->authorize('manage_settings');
        $input = $request->json();
        $clean = [];
        $errors = [];
        foreach ($input as $key => $value) {
            if (!isset(self::EDITABLE[$key])) {
                continue;
            }
            try {
                $result = $this->clean(self::EDITABLE[$key], $value);
                if ($result === '__keep__') {
                    continue;
                }
                $clean[$key] = $result;
            } catch (\InvalidArgumentException $e) {
                $errors[$key] = $e->getMessage();
            }
        }
        if ($errors !== []) {
            throw HttpException::badRequest('Please fix the highlighted settings.', $errors);
        }
        // Moving uploads to cloud storage: prove the settings work before saving them.
        $driver = (string) ($clean['storage.driver'] ?? '');
        if ($driver !== '' && $driver !== 'local' && $this->storageChanged($clean)) {
            try {
                $this->app->get(MediaStorage::class)->test($driver, $clean + $this->app->settings()->all());
            } catch (\Throwable $e) {
                throw HttpException::badRequest('Storage test failed, nothing was saved: ' . $e->getMessage());
            }
        }
        $this->app->settings()->setMany($clean);
        $this->app->cache()->flush();
        $this->app->get(ActivityRepository::class)->log('settings.update', implode(', ', array_keys($clean)));
        return $this->ok(['message' => 'Settings saved']);
    }

    /** Upload, read back and delete a test file with the (unsaved) storage settings in the request. */
    public function testStorage(Request $request): Response
    {
        $this->authorize('manage_settings');
        $input = $request->json();
        $values = [];
        foreach ($input as $key => $value) {
            if (str_starts_with((string) $key, 'storage.') && isset(self::EDITABLE[$key])) {
                try {
                    $v = $this->clean(self::EDITABLE[$key], $value);
                } catch (\InvalidArgumentException $e) {
                    throw HttpException::badRequest($e->getMessage(), [$key => $e->getMessage()]);
                }
                if ($v !== '__keep__') {
                    $values[$key] = $v;
                }
            }
        }
        $driver = (string) ($values['storage.driver'] ?? 'local');
        try {
            $url = $this->app->get(MediaStorage::class)->test($driver, $values + $this->app->settings()->all());
        } catch (\Throwable $e) {
            throw HttpException::badRequest('Storage test failed: ' . $e->getMessage());
        }
        return $this->ok(['message' => 'It works: a test file was uploaded, read back and deleted.', 'url' => $url]);
    }

    /** @param array<string, mixed> $clean */
    private function storageChanged(array $clean): bool
    {
        $current = $this->app->settings()->all();
        foreach ($clean as $k => $v) {
            if (str_starts_with($k, 'storage.') && ($current[$k] ?? null) !== $v) {
                return true;
            }
        }
        return false;
    }

    public function siteTypes(): Response
    {
        $this->authorize('manage_settings');
        $types = $this->app->get(SiteTypes::class);
        return $this->ok(['items' => $types->summaries(), 'current' => $types->current()['slug']]);
    }

    /** Switch the site type; optionally create its starter pages. */
    public function applySiteType(Request $request): Response
    {
        $this->authorize('manage_settings');
        $result = $this->app->get(SiteTypes::class)->apply($request->string('type'), $request->bool('create_pages', true));
        $message = 'Site type set to ' . $result['type']['name'];
        if ($result['created'] !== []) {
            $message .= '; added pages: ' . implode(', ', $result['created']);
        }
        return $this->ok(['message' => $message, 'type' => $result['type']['slug'], 'created' => $result['created']]);
    }

    public function testEmail(Request $request): Response
    {
        $this->authorize('manage_settings');
        $to = $request->string('to') ?: (string) $this->user()['email'];
        if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
            throw HttpException::badRequest('Enter a valid email address.');
        }
        try {
            $this->app->get(Mailer::class)->send($to, 'Test email from ' . $this->app->setting('site.name'), '<p>Email is working. 🎉</p>');
        } catch (\RuntimeException $e) {
            throw HttpException::badRequest($e->getMessage());
        }
        return $this->ok(['message' => "Test email sent to $to"]);
    }

    private function clean(string $rule, mixed $value): mixed
    {
        [$type, $a, $b] = array_pad(explode(':', $rule), 3, null);
        switch ($type) {
            case 'bool':
                return (bool) $value;
            case 'int':
                if (!is_numeric($value)) {
                    throw new \InvalidArgumentException('Must be a number');
                }
                $n = (int) $value;
                if ($n < (int) $a || $n > (int) $b) {
                    throw new \InvalidArgumentException("Must be between $a and $b");
                }
                return $n;
            case 'string':
                return mb_substr(trim((string) $value), 0, (int) $a);
            case 'code':
                return mb_substr((string) $value, 0, 20000);
            case 'secret':
                $value = (string) $value;
                return $value === '********' ? '__keep__' : mb_substr($value, 0, 500);
            case 'email':
                $value = trim((string) $value);
                if ($value !== '' && !filter_var($value, FILTER_VALIDATE_EMAIL)) {
                    throw new \InvalidArgumentException('Enter a valid email');
                }
                return $value;
            case 'url':
                $value = rtrim(trim((string) $value), '/');
                if ($value !== '' && !preg_match('#^https?://[^\s/]+#i', $value)) {
                    throw new \InvalidArgumentException('Start with http:// or https://');
                }
                return $value;
            case 'timezone':
                if (!in_array((string) $value, \DateTimeZone::listIdentifiers(), true)) {
                    throw new \InvalidArgumentException('Unknown timezone');
                }
                return (string) $value;
            case 'enum':
                $options = explode(',', (string) $a);
                if (!in_array((string) $value, $options, true)) {
                    throw new \InvalidArgumentException('Choose one of: ' . implode(', ', $options));
                }
                return (string) $value;
            case 'origins':
                // Comma/space separated list of https://host[:port] origins; empty = any origin.
                $out = [];
                foreach (preg_split('/[\s,]+/', trim((string) $value)) ?: [] as $origin) {
                    if ($origin === '') {
                        continue;
                    }
                    $origin = rtrim($origin, '/');
                    if (!preg_match('#^https?://[a-z0-9.-]+(:\d+)?$#i', $origin)) {
                        throw new \InvalidArgumentException("\"$origin\" is not an origin like https://app.example.com");
                    }
                    $out[] = strtolower($origin);
                }
                return implode(', ', array_unique($out));
            case 'repo':
                $value = trim((string) $value);
                if (!preg_match('#^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$#', $value)) {
                    throw new \InvalidArgumentException('Use the form owner/repository');
                }
                return $value;
            case 'social':
                $links = [];
                foreach ((array) $value as $link) {
                    if (!is_array($link)) {
                        continue;
                    }
                    $name = strtolower(preg_replace('/[^a-z0-9-]/i', '', (string) ($link['name'] ?? '')) ?? '');
                    $url = trim((string) ($link['url'] ?? ''));
                    if ($name === '' || $url === '') {
                        continue;
                    }
                    if (!preg_match('#^(https?://|mailto:)#i', $url)) {
                        throw new \InvalidArgumentException("The $name link must start with https://");
                    }
                    $links[] = ['name' => $name, 'url' => mb_substr($url, 0, 500)];
                }
                return $links;
        }
        throw new \InvalidArgumentException('Unsupported setting');
    }
}
