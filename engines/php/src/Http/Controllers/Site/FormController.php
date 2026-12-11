<?php

declare(strict_types=1);

namespace App\Http\Controllers\Site;

use App\Core\HttpException;
use App\Core\Request;
use App\Core\Response;
use App\Repositories\ThrottleRepository;
use App\Services\Design\Components;
use App\Services\Design\DesignRenderer;
use App\Services\Mailer;

/**
 * POST /forms/{id}: an entry sent with a form layer of a designed page (shared/contract/DESIGN.md, "Forms").
 * The form is looked up in the published page that holds it, so only its own fields are accepted. Without
 * JavaScript the visitor is sent back to the page at #pdf-<id>-ok (or -err), which shows the form's message;
 * a request that wants JSON gets {ok, message} or {error, errors}.
 */
final class FormController extends SiteController
{
    public function submit(Request $request): Response
    {
        $formId = (string) $request->param('id');
        if (strlen($formId) > 120) {
            throw HttpException::notFound('This form is no longer available.');
        }
        [$page, $form] = $this->find($formId);
        $back = '/p/' . $page['slug'];
        $json = $request->wantsJson();
        if (!$request->isSameOrigin()) {
            throw new HttpException(419);
        }
        // Bots fill in the hidden field: pretend it worked.
        if ($request->string('_hp') !== '') {
            return $this->done($json, $back, $formId, (string) $form['success']);
        }
        $this->app->get(ThrottleRepository::class)->guard('form:' . $request->ip(), 10, 3600);

        $values = [];
        $errors = [];
        foreach ($form['fields'] ?? [] as $f) {
            $raw = $request->input($f['id']);
            $v = is_string($raw) ? trim(str_replace("\r\n", "\n", $raw)) : '';
            $v = mb_substr($v, 0, $f['kind'] === 'textarea' ? 5000 : 300);
            if ($f['kind'] === 'checkbox') {
                $v = $v !== '' ? 'yes' : '';
            }
            $label = $f['label'] !== '' ? $f['label'] : $f['id'];
            if ($v === '') {
                if (!empty($f['required'])) {
                    $errors[$f['id']] = $f['kind'] === 'checkbox' ? "Please tick \"$label\"." : "Please fill in \"$label\".";
                }
            } elseif ($f['kind'] === 'email' && !filter_var($v, FILTER_VALIDATE_EMAIL)) {
                $errors[$f['id']] = 'That email address does not look right.';
            } elseif ($f['kind'] === 'select' && !in_array($v, $f['options'] ?? [], true)) {
                $errors[$f['id']] = "Please choose one of the options for \"$label\".";
            }
            $values[] = ['label' => $label, 'value' => $f['kind'] === 'checkbox' ? ($v === 'yes' ? 'Yes' : 'No') : $v];
        }
        if ($errors !== []) {
            return $json
                ? Response::json(['error' => 'Please check the form and try again.', 'errors' => $errors], 422)
                : Response::redirect($back . '#pdf-' . $formId . '-err');
        }

        $name = (string) ($form['name'] ?? '') !== '' ? (string) $form['name'] : 'Form on ' . $page['title'];
        $this->app->db()->insert('form_submissions', [
            'page_id' => (int) $page['id'],
            'form_id' => $formId,
            'form_name' => mb_substr($name, 0, 160),
            'data' => json_encode($values, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            'created_at' => gmdate('Y-m-d H:i:s'),
        ]);
        if (!empty($form['notify'])) {
            $this->notify($name, (string) $page['title'], $values);
        }
        $this->app->hooks()->dispatch('form.submitted', ['form' => $formId, 'page' => (int) $page['id'], 'values' => $values]);
        return $this->done($json, $back, $formId, (string) $form['success']);
    }

    /**
     * The published page holding the form, and the form layer.
     *
     * @return array{0: array<string, mixed>, 1: array<string, mixed>}
     */
    private function find(string $formId): array
    {
        // A form inside a linked section has the link's id in front ("<component>-<form>"), as it is shown.
        $first = explode('-', $formId)[0];
        $rows = $this->app->db()->all(
            "SELECT id, title, slug, design FROM pages WHERE status = 'published' AND design LIKE ?",
            ['%"id":"' . $first . '","type":"' . ($first === $formId ? 'form' : 'component') . '"%']
        );
        foreach ($rows as $row) {
            $design = json_decode((string) $row['design'], true);
            if (!is_array($design)) {
                continue;
            }
            $root = $first === $formId ? $design['root'] : DesignRenderer::expand($design['root'], $this->app->get(Components::class)->load($design));
            $form = self::findNode($root, $formId);
            if ($form !== null && ($form['type'] ?? '') === 'form') {
                return [$row, $form];
            }
        }
        throw HttpException::notFound('This form is no longer available.');
    }

    /** @param array<string, mixed> $node */
    private static function findNode(array $node, string $id): ?array
    {
        if (($node['id'] ?? null) === $id) {
            return $node;
        }
        foreach ($node['children'] ?? [] as $child) {
            $found = is_array($child) ? self::findNode($child, $id) : null;
            if ($found !== null) {
                return $found;
            }
        }
        return null;
    }

    private function done(bool $json, string $back, string $formId, string $message): Response
    {
        return $json ? Response::json(['ok' => true, 'message' => $message]) : Response::redirect($back . '#pdf-' . $formId . '-ok');
    }

    /** @param list<array{label: string, value: string}> $values */
    private function notify(string $form, string $page, array $values): void
    {
        $site = (string) $this->app->setting('site.name');
        $rows = '';
        foreach ($values as $v) {
            $rows .= '<tr><th align="left" valign="top" style="padding:4px 12px 4px 0">' . DesignRenderer::esc($v['label'])
                . '</th><td style="padding:4px 0">' . nl2br(DesignRenderer::esc($v['value'])) . '</td></tr>';
        }
        $html = '<p>A new entry was sent with <strong>' . DesignRenderer::esc($form) . '</strong> on the page "' . DesignRenderer::esc($page) . '".</p>'
            . '<table>' . $rows . '</table><p>All entries are in the dashboard under Design, Form entries.</p>';
        $admins = $this->app->db()->all("SELECT email FROM users WHERE role = 'admin'");
        foreach ($admins as $a) {
            $this->app->get(Mailer::class)->queue((string) $a['email'], "New form entry: $form ($site)", $html);
        }
    }
}
