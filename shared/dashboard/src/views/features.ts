/*
 * Features: what the site can be used for besides posts and pages (Downloads, Video, Music,
 * Images, Streaming). Turn each on or off; turning one off keeps its content. Content of a
 * feature that is off can be downloaded (JSON) and then deleted.
 */
import { api, html, raw, toast, showError, confirmDialog, download, $, target, skeleton } from '../ui.js';
import type { ViewContext } from '../ui.js';
import { icon } from '../icons.js';

interface FeatureRow {
    id: string;
    name: string;
    description: string;
    icon: string;
    enabled: boolean;
    suggested: boolean;
    items: number;
    collections: { id: string; labels: { item: string; items: string }; route: string | null }[];
}

export async function render(root: HTMLElement, { host }: ViewContext): Promise<void> {
    host.setHeader('Features');
    root.innerHTML = `
        <p class="muted lead">Choose what this site is for. Each feature adds its own section to the dashboard and its pages to the site.
            Turning a feature off hides it and keeps everything you added.</p>
        <div class="feature-list" data-list>${skeleton('rows', 4)}</div>`;
    const box = $(root, '[data-list]');

    async function load(): Promise<void> {
        try {
            const { items } = await api<{ items: FeatureRow[] }>('/features');
            const on = items.filter((f) => f.enabled);
            const off = items.filter((f) => !f.enabled);
            const card = (f: FeatureRow): string => html`<article class="feature-card ${f.enabled ? 'on' : ''}">
                <span class="feature-icon">${raw(icon(f.icon, 22))}</span>
                <div class="grow">
                    <h3>${f.name} ${raw(f.suggested && !f.enabled ? '<span class="badge">Suggested for your site</span>' : '')}</h3>
                    <p class="muted">${f.description}</p>
                    <p class="small muted">${f.collections.map((c) => c.labels.items).join(' · ')}${f.items ? ` · ${f.items} item${f.items === 1 ? '' : 's'}` : ''}
                        ${raw(f.enabled ? f.collections.filter((c) => c.route).map((c) => html` · <a href="${c.route}" target="_blank" rel="noopener">${c.route}</a>`.value).join('') : '')}</p>
                    ${raw(!f.enabled && f.items ? html`<p class="row-actions">
                        <button type="button" class="btn ghost small" data-export="${f.id}">${raw(icon('download', 16))} Download content</button>
                        <button type="button" class="btn ghost small danger" data-delete="${f.id}" data-name="${f.name}" data-count="${f.items}">${raw(icon('trash', 16))} Delete content</button></p>`.value : '')}
                </div>
                <label class="switch"><input type="checkbox" data-toggle="${f.id}" ${f.enabled ? 'checked' : ''}><span></span><span class="sr">${f.enabled ? 'Turn off' : 'Turn on'} ${f.name}</span></label>
            </article>`.value;
            box.innerHTML = (on.length ? `<h2 class="section-title">In use</h2>${on.map(card).join('')}` : '')
                + (off.length ? `<h2 class="section-title">Available</h2>${off.map(card).join('')}` : '');
        } catch (err) { showError(err); box.innerHTML = '<div class="empty">Could not load features.</div>'; }
    }

    box.addEventListener('change', async (e) => {
        const input = target(e).closest<HTMLInputElement>('[data-toggle]');
        if (!input) return;
        input.disabled = true;
        try {
            const r = await api<{ message: string }>(`/features/${input.dataset.toggle}`, { method: 'POST', body: { enabled: input.checked } });
            toast(r.message);
            // The navigation and sections come from the page's boot data: reload to show them.
            setTimeout(() => location.reload(), 400);
        } catch (err) { input.checked = !input.checked; input.disabled = false; showError(err); }
    });
    box.addEventListener('click', async (e) => {
        const exp = target(e).closest<HTMLElement>('[data-export]');
        if (exp) { download(`/features/${exp.dataset.export}/export`, `penrook-${exp.dataset.export}.json`); return; }
        const del = target(e).closest<HTMLElement>('[data-delete]');
        if (!del) return;
        const msg = `Delete all ${del.dataset.count} item(s) of ${del.dataset.name}? This cannot be undone. Download the content first if you may want it back.`;
        if (!(await confirmDialog(msg, { title: 'Delete content?', confirm: 'Delete', danger: true }))) return;
        try { await api(`/features/${del.dataset.delete}`, { method: 'DELETE' }); toast('Content deleted'); load(); } catch (err) { showError(err); }
    });
    load();
}
