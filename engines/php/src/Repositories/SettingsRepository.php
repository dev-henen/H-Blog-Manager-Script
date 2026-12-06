<?php

declare(strict_types=1);

namespace App\Repositories;

use App\Core\Application;

/**
 * Key/value site settings stored in the `settings` table (JSON values).
 * The merged result is compiled to storage/cache/settings.php so normal
 * requests read settings through OPcache without a database round-trip.
 */
final class SettingsRepository
{
    public const DEFAULTS = [
        'site.name' => 'My Blog',
        'site.description' => 'Thoughts, stories and ideas.',
        'site.url' => '',
        'site.language' => 'en',
        'site.timezone' => 'UTC',
        'site.date_format' => 'M d, Y',
        'site.logo' => '',
        'features.enabled' => ['blog'],
        'menu.items' => [],
        'site.posts_per_page' => 20,
        'site.cookie_notice' => true,
        'site.maintenance' => false,
        'site.maintenance_message' => 'We are doing some maintenance. Please check back soon.',
        'social.links' => [],
        'theme.active' => 'default',
        'seo.head_code' => '',
        'seo.footer_code' => '',
        'seo.noindex' => false,
        'cache.page_ttl' => 300,
        'site.render_mode' => 'server',
        'site.frontend_url' => '',
        'api.cors_origins' => '',
        'api.enabled' => true,
        'newsletter.enabled' => true,
        'newsletter.batch_size' => 25,
        'mail.transport' => 'mail',
        'mail.from_address' => '',
        'mail.from_name' => '',
        'mail.smtp_host' => '',
        'mail.smtp_port' => 587,
        'mail.smtp_user' => '',
        'mail.smtp_pass' => '',
        'mail.smtp_encryption' => 'tls',
        'media.max_image_mb' => 10,
        'media.max_video_mb' => 500,
        'media.optimize' => true,
        'media.max_width' => 2400,
        'media.quality' => 82,
        'media.webp' => true,
        'storage.driver' => 'local',
        'storage.keep_local' => false,
        'storage.s3_endpoint' => '',
        'storage.s3_region' => '',
        'storage.s3_bucket' => '',
        'storage.s3_key' => '',
        'storage.s3_secret' => '',
        'storage.s3_path_style' => false,
        'storage.s3_prefix' => '',
        'storage.s3_public_url' => '',
        'storage.s3_acl_public' => false,
        'storage.cloudinary_cloud' => '',
        'storage.cloudinary_key' => '',
        'storage.cloudinary_secret' => '',
        'storage.cloudinary_folder' => '',
        'storage.s3_provider' => 'aws',
        'storage.bunny_zone' => '',
        'storage.bunny_key' => '',
        'storage.bunny_region' => '',
        'storage.bunny_public_url' => '',
        'storage.bunny_prefix' => '',
        'storage.azure_account' => '',
        'storage.azure_key' => '',
        'storage.azure_container' => '',
        'storage.azure_endpoint' => '',
        'storage.azure_public_url' => '',
        'storage.azure_prefix' => '',
        'delivery.provider' => 'none',
        'delivery.base_url' => '',
        'delivery.cloudinary_cloud' => '',
        'plugins.enabled' => [],
        'cron.last_run' => 0,
    ];

    /** Settings never sent to the dashboard in clear text. */
    public const SECRET = ['mail.smtp_pass', 'storage.s3_secret', 'storage.cloudinary_secret', 'storage.bunny_key', 'storage.azure_key'];

    private ?array $values = null;

    public function __construct(private readonly Application $app)
    {
    }

    public function get(string $key, mixed $default = null): mixed
    {
        $all = $this->all();
        return array_key_exists($key, $all) ? $all[$key] : $default;
    }

    /** @return array<string, mixed> */
    public function all(): array
    {
        if ($this->values !== null) {
            return $this->values;
        }
        $file = $this->cacheFile();
        if (is_file($file)) {
            $cached = include $file;
            if (is_array($cached)) {
                return $this->values = $cached;
            }
        }
        return $this->values = $this->rebuild();
    }

    /** @param array<string, mixed> $values */
    public function setMany(array $values): void
    {
        $db = $this->app->db();
        $d = $db->dialect();
        $sql = $d->upsert('settings', ['name', 'value'], ['name'], ['value' => $d->excluded('value')]);
        $db->transaction(function () use ($db, $values, $sql) {
            foreach ($values as $key => $value) {
                $db->run($sql, ['name' => $key, 'value' => json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)]);
            }
        });
        $this->rebuild();
    }

    public function set(string $key, mixed $value): void
    {
        $this->setMany([$key => $value]);
    }

    /** @return array<string, mixed> */
    public function rebuild(): array
    {
        $values = self::DEFAULTS;
        try {
            foreach ($this->app->db()->all('SELECT name, value FROM settings') as $row) {
                $decoded = json_decode((string) $row['value'], true);
                $values[$row['name']] = $decoded ?? $row['value'];
            }
        } catch (\PDOException) {
            // Table missing during installation: defaults only.
            return $this->values = $values;
        }
        $this->values = $values;
        $file = $this->cacheFile();
        $tmp = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
        @file_put_contents($tmp, "<?php\nreturn " . var_export($values, true) . ";\n", LOCK_EX);
        @rename($tmp, $file);
        if (function_exists('opcache_invalidate')) {
            @opcache_invalidate($file, true);
        }
        return $values;
    }

    private function cacheFile(): string
    {
        return $this->app->path('storage/cache/settings.php');
    }
}
