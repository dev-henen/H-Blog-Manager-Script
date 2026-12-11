<?php

declare(strict_types=1);

namespace App\Http\Controllers\Admin;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\ActivityRepository;

/** Entries sent with forms made in the page designer (Design, Form entries). */
final class FormEntriesController extends AdminController
{
    /** GET /forms/entries: the newest entries first (up to 500), with the forms they came from and the unread count. */
    public function index(Request $request): Response
    {
        $this->authorize('manage_pages');
        $sql = 'SELECT f.id, f.page_id, f.form_id, f.form_name, f.data, f.read_at, f.created_at, p.title AS page_title, p.slug AS page_slug
            FROM form_submissions f LEFT JOIN pages p ON p.id = f.page_id';
        $params = [];
        $form = $request->string('form');
        if ($form !== '' && preg_match('/^[a-z0-9-]{1,120}$/', $form)) {
            $sql .= ' WHERE f.form_id = ?';
            $params[] = $form;
        }
        $rows = $this->app->db()->all($sql . ' ORDER BY f.id DESC LIMIT 500', $params);
        $forms = $this->app->db()->all('SELECT form_id, MAX(form_name) AS form_name, COUNT(*) AS entries FROM form_submissions GROUP BY form_id ORDER BY MAX(id) DESC');
        $unread = (int) $this->app->db()->value('SELECT COUNT(*) FROM form_submissions WHERE read_at IS NULL');
        return $this->ok([
            'entries' => array_map(static fn (array $r): array => [
                'id' => (int) $r['id'],
                'form_id' => (string) $r['form_id'],
                'form_name' => (string) $r['form_name'],
                'page' => $r['page_title'] !== null ? ['id' => (int) $r['page_id'], 'title' => (string) $r['page_title'], 'url' => '/p/' . $r['page_slug']] : null,
                'data' => json_decode((string) $r['data'], true) ?: [],
                'read' => $r['read_at'] !== null,
                'created_at' => gmdate('Y-m-d\TH:i:s\Z', (int) strtotime($r['created_at'] . ' UTC')),
            ], $rows),
            'forms' => array_map(static fn (array $f): array => ['id' => (string) $f['form_id'], 'name' => (string) $f['form_name'], 'entries' => (int) $f['entries']], $forms),
            'unread' => $unread,
        ]);
    }

    /** POST /forms/entries/read {ids, read}: mark entries read (or unread again). */
    public function read(Request $request): Response
    {
        $this->authorize('manage_pages');
        $ids = array_values(array_filter(array_map('intval', (array) $request->input('ids', [])), static fn (int $id): bool => $id > 0));
        if ($ids !== []) {
            $marks = implode(',', array_fill(0, count($ids), '?'));
            $read = $request->input('read', true) !== false;
            $this->app->db()->run("UPDATE form_submissions SET read_at = ? WHERE id IN ($marks)", [$read ? gmdate('Y-m-d H:i:s') : null, ...$ids]);
        }
        return $this->ok(['message' => 'Saved']);
    }

    /** DELETE /forms/entries/{id} */
    public function destroy(Request $request): Response
    {
        $this->authorize('manage_pages');
        $id = (int) $request->param('id');
        $row = $this->app->db()->one('SELECT form_name FROM form_submissions WHERE id = ?', [$id]) ?? throw HttpException::notFound('Entry not found');
        $this->app->db()->run('DELETE FROM form_submissions WHERE id = ?', [$id]);
        $this->app->get(ActivityRepository::class)->log('form.entry.delete', (string) $row['form_name']);
        return $this->ok(['message' => 'Entry deleted']);
    }
}
