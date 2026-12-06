<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\MediaRepository;
use App\Services\MediaUploader;

final class MediaController extends AdminController
{
    public function index(Request $request): Response
    {
        $this->authorize('upload_media');
        return $this->ok($this->app->get(MediaRepository::class)->paginate(
            $request->string('type'),
            mb_substr($request->string('q'), 0, 100),
            $this->page($request),
            $this->perPage($request, 40)
        ));
    }

    /** Multiple files per request: field name "files[]" (or "file"). */
    public function store(Request $request): Response
    {
        $this->authorize('upload_media');
        $files = $request->fileList('files') ?: $request->fileList('file');
        if ($files === []) {
            throw HttpException::badRequest('Choose at least one file. (If you did, it may exceed post_max_size = ' . ini_get('post_max_size') . '.)');
        }
        $uploader = $this->app->get(MediaUploader::class);
        $uploaded = [];
        $errors = [];
        foreach ($files as $file) {
            try {
                $uploaded[] = $uploader->store($file, $this->auth()->id());
            } catch (HttpException $e) {
                $errors[] = $e->getMessage();
            }
        }
        if ($uploaded === []) {
            throw HttpException::badRequest(implode(' ', $errors));
        }
        return $this->ok([
            'items' => $uploaded,
            'errors' => $errors,
            'message' => count($uploaded) . ' file(s) uploaded' . ($errors ? ', ' . count($errors) . ' failed' : ''),
        ], 201);
    }

    public function update(Request $request): Response
    {
        $this->authorize('upload_media');
        $repo = $this->app->get(MediaRepository::class);
        $media = $repo->find($this->id($request)) ?? throw HttpException::notFound('Media not found');
        $repo->update((int) $media['id'], ['alt' => mb_substr($request->string('alt'), 0, 255)]);
        return $this->ok(['media' => $repo->find((int) $media['id']), 'message' => 'Saved']);
    }

    public function destroy(Request $request): Response
    {
        $media = $this->app->get(MediaRepository::class)->find($this->id($request)) ?? throw HttpException::notFound('Media not found');
        if (!$this->auth()->can('manage_media') && (int) $media['uploaded_by'] !== $this->auth()->id()) {
            throw HttpException::forbidden('You can only delete files you uploaded.');
        }
        $this->app->get(MediaUploader::class)->delete((int) $media['id']);
        return $this->ok(['message' => 'File deleted']);
    }
}
