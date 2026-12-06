<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;

/**
 * Shrinks uploaded images: fixes camera rotation, scales down anything wider
 * than `media.max_width`, strips metadata (including GPS location) and
 * converts JPEG/PNG to WebP when that is smaller.
 *
 * Works with GD or Imagick, whichever the server has. Without either, or if
 * anything goes wrong, the original file is kept untouched: optimisation must
 * never make an upload fail. GIFs (often animated) and AVIF are left alone.
 */
final class ImageOptimizer
{
    public function __construct(private readonly Application $app)
    {
    }

    /** "gd", "imagick" or null when neither is available. */
    public static function engine(): ?string
    {
        if (extension_loaded('gd') && function_exists('imagecreatefromjpeg')) {
            return 'gd';
        }
        if (extension_loaded('imagick') && class_exists(\Imagick::class)) {
            return 'imagick';
        }
        return null;
    }

    public static function canWebp(): bool
    {
        return match (self::engine()) {
            'gd' => function_exists('imagewebp') && (bool) (imagetypes() & IMG_WEBP),
            'imagick' => in_array('WEBP', \Imagick::queryFormats('WEBP'), true),
            default => false,
        };
    }

    /**
     * Optimise $path in place (the extension may change to .webp).
     *
     * @return array{path:string,mime:string,width:int,height:int,size:int,before:int}|null null when nothing changed
     */
    public function optimize(string $path, string $mime): ?array
    {
        if (!$this->app->setting('media.optimize', true) || !in_array($mime, ['image/jpeg', 'image/png', 'image/webp'], true)) {
            return null;
        }
        $engine = self::engine();
        if ($engine === null) {
            return null;
        }
        $info = @getimagesize($path);
        if ($info === false) {
            return null;
        }
        [$w, $h] = [(int) $info[0], (int) $info[1]];
        // Decoding needs roughly 5 bytes per pixel; skip images that would exhaust memory.
        if ($w * $h * 5 > $this->memoryAvailable()) {
            return null;
        }

        $maxWidth = max(320, (int) $this->app->setting('media.max_width', 2400));
        $quality = max(40, min(100, (int) $this->app->setting('media.quality', 82)));
        $toWebp = $mime !== 'image/webp' && $this->app->setting('media.webp', true) && self::canWebp();
        $before = (int) filesize($path);

        try {
            $result = $engine === 'gd'
                ? $this->withGd($path, $mime, $w, $h, $maxWidth, $quality, $toWebp)
                : $this->withImagick($path, $mime, $maxWidth, $quality, $toWebp);
        } catch (\Throwable $e) {
            $this->app->report($e);
            return null;
        }
        if ($result === null) {
            return null;
        }
        [$data, $outMime, $nw, $nh] = $result;

        // Keep the original unless the new file is smaller or was resized/rotated.
        $changedShape = $nw !== $w || $nh !== $h;
        if (strlen($data) >= $before && !$changedShape) {
            return null;
        }
        $newPath = $path;
        if ($outMime === 'image/webp' && $mime !== 'image/webp') {
            $newPath = preg_replace('/\.[a-z0-9]+$/i', '.webp', $path) ?? $path . '.webp';
        }
        if (file_put_contents($newPath, $data) === false) {
            return null;
        }
        if ($newPath !== $path) {
            @unlink($path);
        }
        @chmod($newPath, 0644);
        return ['path' => $newPath, 'mime' => $outMime, 'width' => $nw, 'height' => $nh, 'size' => strlen($data), 'before' => $before];
    }

    /** @return array{0:string,1:string,2:int,3:int}|null [bytes, mime, width, height] */
    private function withGd(string $path, string $mime, int $w, int $h, int $maxWidth, int $quality, bool $toWebp): ?array
    {
        $img = match ($mime) {
            'image/jpeg' => @imagecreatefromjpeg($path),
            'image/png' => @imagecreatefrompng($path),
            'image/webp' => function_exists('imagecreatefromwebp') ? @imagecreatefromwebp($path) : false,
            default => false,
        };
        if (!$img) {
            return null;
        }
        if ($mime === 'image/jpeg') {
            $img = $this->gdOrient($img, $path);
            [$w, $h] = [imagesx($img), imagesy($img)];
        }
        if ($w > $maxWidth) {
            $nh = (int) round($h * $maxWidth / $w);
            $scaled = imagecreatetruecolor($maxWidth, $nh);
            imagealphablending($scaled, false);
            imagesavealpha($scaled, true);
            imagecopyresampled($scaled, $img, 0, 0, 0, 0, $maxWidth, $nh, $w, $h);
            imagedestroy($img);
            $img = $scaled;
            [$w, $h] = [$maxWidth, $nh];
        } elseif ($mime !== 'image/jpeg') {
            imagealphablending($img, false);
            imagesavealpha($img, true);
        }

        ob_start();
        if ($toWebp || $mime === 'image/webp') {
            imagewebp($img, null, $quality);
            $outMime = 'image/webp';
        } elseif ($mime === 'image/png') {
            imagepng($img, null, 9);
            $outMime = 'image/png';
        } else {
            imageinterlace($img, true); // progressive JPEG
            imagejpeg($img, null, $quality);
            $outMime = 'image/jpeg';
        }
        $data = (string) ob_get_clean();
        imagedestroy($img);
        return $data === '' ? null : [$data, $outMime, $w, $h];
    }

    /** Apply the EXIF orientation of a JPEG (phones store rotation there). */
    private function gdOrient(\GdImage $img, string $path): \GdImage
    {
        if (!function_exists('exif_read_data')) {
            return $img;
        }
        $exif = @exif_read_data($path);
        $o = (int) ($exif['Orientation'] ?? 1);
        $rotated = match ($o) {
            3 => imagerotate($img, 180, 0),
            6 => imagerotate($img, -90, 0),
            8 => imagerotate($img, 90, 0),
            default => null,
        };
        if ($rotated) {
            imagedestroy($img);
            return $rotated;
        }
        return $img;
    }

    /** @return array{0:string,1:string,2:int,3:int}|null */
    private function withImagick(string $path, string $mime, int $maxWidth, int $quality, bool $toWebp): ?array
    {
        $im = new \Imagick($path);
        if (method_exists($im, 'autoOrient')) {
            $im->autoOrient();
        }
        if ($im->getImageWidth() > $maxWidth) {
            $im->resizeImage($maxWidth, 0, \Imagick::FILTER_LANCZOS, 1);
        }
        $im->stripImage();
        $outMime = $toWebp || $mime === 'image/webp' ? 'image/webp' : $mime;
        $im->setImageFormat(match ($outMime) { 'image/webp' => 'webp', 'image/png' => 'png', default => 'jpeg' });
        if ($outMime === 'image/jpeg') {
            $im->setInterlaceScheme(\Imagick::INTERLACE_PLANE);
        }
        $im->setImageCompressionQuality($quality);
        $data = $im->getImagesBlob();
        $result = [$data, $outMime, $im->getImageWidth(), $im->getImageHeight()];
        $im->clear();
        return $data === '' ? null : $result;
    }

    private function memoryAvailable(): int
    {
        $limit = trim((string) ini_get('memory_limit'));
        if ($limit === '' || $limit === '-1') {
            return PHP_INT_MAX;
        }
        $n = (int) $limit;
        $n *= match (strtolower(substr($limit, -1))) { 'g' => 1024 ** 3, 'm' => 1024 ** 2, 'k' => 1024, default => 1 };
        return max(0, $n - memory_get_usage(true) - 16 * 1024 * 1024);
    }
}
