/* Subscribers: list, add/import, export CSV, compose newsletter, mail queue. */
import { api, html, raw, esc, toast, showError, confirmDialog, modal, fmtDate, num, debounce, pager, download, statusBadge, can, $, target, skeleton, copyText } from '../ui.js';
import type { PageMeta, ViewContext } from '../ui.js';
import { icon } from '../icons.js';
import { contextMenu } from '../contextmenu.js';
import { createEditor } from '../editor.js';
import type { Editor } from '../editor.js';

interface Subscriber { id: number; email: string; status: string; created_at: string }
interface SubscribersResponse extends PageMeta {
    items: Subscriber[];
    counts: { active: number; unsubscribed: number };
    queue: { pending: number; sent: number; failed: number };
}
type Msg = { message: string };

export async function render(root: HTMLElement, { host }: ViewContext): Promise<void> {
    host.setHeader('Subscribers', `${can('send_newsletter') ? `<button class="btn" data-compose>${icon('mail', 16)} Send newsletter</button>` : ''}`);
    const state = { q: '', status: 'active', page: 1 };
    root.innerHTML = `
        <div class="stats small" data-counts></div>
        <div class="panel">
            <div class="toolbar">
                <div class="seg" role="group" aria-label="Status"><button data-status="active" class="on">Active</button><button data-status="unsubscribed">Unsubscribed</button><button data-status="">All</button></div>
                <input type="search" class="search" placeholder="Search emails…" aria-label="Search">
                <button class="btn ghost" data-add>${icon('plus', 16)} Add / import</button>
                <button class="btn ghost" data-export>${icon('download', 16)} Export CSV</button>
            </div>
            <table class="table"><thead><tr><th>Email</th><th>Status</th><th>Subscribed</th><th></th></tr></thead><tbody data-rows></tbody></table>
            <div data-pager></div>
        </div>`;

    const rows = $(root, '[data-rows]');
    async function load(): Promise<void> {
        rows.innerHTML = `<tr><td colspan="4">${skeleton('rows', 5)}</td></tr>`;
        try {
            const res = await api<SubscribersResponse>('/subscribers', { query: state });
            const q = res.queue;
            $(root, '[data-counts]').innerHTML = html`
                <div class="stat"><span class="stat-label">Active</span><strong class="stat-value">${num(res.counts.active)}</strong></div>
                <div class="stat"><span class="stat-label">Unsubscribed</span><strong class="stat-value">${num(res.counts.unsubscribed)}</strong></div>
                <div class="stat"><span class="stat-label">Emails waiting</span><strong class="stat-value">${num(q.pending)}</strong>
                    <span class="stat-sub">${num(q.sent)} sent · ${num(q.failed)} failed ${q.pending ? html`· <button class="link" data-process>send now</button>` : ''} ${q.failed ? html`· <button class="link" data-retry>retry failed</button>` : ''}</span></div>`.value;
            rows.innerHTML = res.items.length ? res.items.map((s) => html`<tr data-email="${s.email}" data-sid="${s.id}">
                <td>${s.email}</td><td>${statusBadge(s.status)}</td><td>${fmtDate(s.created_at)}</td>
                <td class="actions"><button class="icon-btn" data-del="${s.id}" data-email="${s.email}" title="Remove" aria-label="Remove">${raw(icon('trash', 16))}</button></td></tr>`.value).join('')
                : '<tr><td colspan="4"><div class="empty">No subscribers here yet. Visitors sign up through the newsletter form in your theme.</div></td></tr>';
            $(root, '[data-pager]').replaceChildren(pager(res, (p) => { state.page = p; load(); }));
        } catch (err) { showError(err); }
    }

    $(root, '.seg').addEventListener('click', (e) => {
        const b = target(e).closest<HTMLElement>('[data-status]');
        if (!b) return;
        state.status = b.dataset.status || ''; state.page = 1;
        root.querySelectorAll('[data-status]').forEach((x) => x.classList.toggle('on', x === b));
        load();
    });
    contextMenu(rows, 'tr[data-sid]', (tr) => [
        { label: 'Copy email', icon: 'copy', action: () => copyText(tr.dataset.email || '', 'Email') },
        'sep',
        { label: 'Remove subscriber', icon: 'trash', danger: true, action: () => { tr.querySelector<HTMLElement>('[data-del]')?.click(); } },
    ]);
    const search = $<HTMLInputElement>(root, '.search');
    search.addEventListener('input', debounce(() => { state.q = search.value; state.page = 1; load(); }));
    $(root, '[data-export]').addEventListener('click', () => download(`/subscribers/export?status=${state.status || 'all'}`, 'subscribers.csv').catch(showError));
    $(root, '[data-add]').addEventListener('click', async () => {
        let text = '';
        const v = await modal({
            title: 'Add subscribers',
            body: '<p class="muted">Paste one or more email addresses, separated by commas, spaces or new lines. Only add people who agreed to receive your emails.</p><textarea rows="8" style="width:100%" data-emails></textarea>',
            actions: [{ label: 'Cancel', value: 'cancel', class: 'ghost' }, { label: 'Add', value: 'add' }],
            onOpen: (dlg) => {
                const area = $<HTMLTextAreaElement>(dlg, '[data-emails]');
                area.addEventListener('input', () => { text = area.value; });
            },
        });
        if (v !== 'add' || !text.trim()) return;
        try { const r = await api<Msg>('/subscribers', { method: 'POST', body: { emails: text } }); toast(r.message); load(); } catch (err) { showError(err); }
    });
    root.addEventListener('click', async (e) => {
        const del = target(e).closest<HTMLElement>('[data-del]');
        if (del && await confirmDialog(`Remove ${del.dataset.email} from the list?`, { confirm: 'Remove', danger: true })) {
            try { await api(`/subscribers/${del.dataset.del}`, { method: 'DELETE' }); toast('Removed'); load(); } catch (err) { showError(err); }
        }
        if (target(e).closest('[data-process]')) {
            try { const r = await api<Msg>('/newsletter/queue/process', { method: 'POST' }); toast(r.message); load(); } catch (err) { showError(err); }
        }
        if (target(e).closest('[data-retry]')) {
            try { const r = await api<Msg>('/newsletter/queue/retry', { method: 'POST' }); toast(r.message); load(); } catch (err) { showError(err); }
        }
    });
    host.actions.querySelector('[data-compose]')?.addEventListener('click', compose);
    load();

    async function compose(): Promise<void> {
        let ed = null as Editor | null; // assigned in onOpen (TS cannot see callback assignments)
        let subject = '';
        const v = await modal({
            title: 'Send a newsletter',
            wide: true,
            body: '<div class="form"><div class="field"><label>Subject</label><input data-subject maxlength="200"></div><div class="field"><label>Message</label><div data-ed></div></div><p class="muted small">Each subscriber gets their own unsubscribe link. Emails go out in batches in the background.</p></div>',
            actions: [{ label: 'Cancel', value: 'cancel', class: 'ghost' }, { label: 'Send me a test', value: 'test', class: 'ghost' }, { label: 'Send to all active subscribers', value: 'send' }],
            onOpen: (dlg) => {
                ed = createEditor($(dlg, '[data-ed]'), { placeholder: 'Write your newsletter in Markdown…' });
                const subjectInput = $<HTMLInputElement>(dlg, '[data-subject]');
                subjectInput.addEventListener('input', () => { subject = subjectInput.value; });
            },
        });
        if ((v !== 'test' && v !== 'send') || !ed) return;
        try {
            const { html: body } = await api<{ html: string }>('/markdown/preview', { method: 'POST', body: { content: ed.value } });
            const r = await api<Msg>('/newsletter/send', { method: 'POST', body: { subject, body, test: v === 'test' } });
            toast(r.message);
            load();
        } catch (err) { showError(err); }
    }
}

export { esc };
