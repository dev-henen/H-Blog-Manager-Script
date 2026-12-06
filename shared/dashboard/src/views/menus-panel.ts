/*
 * Menus panel (Appearance): choose which links appear in the site's header and footer, and their order.
 * The header shows up to six links and puts the rest under "More" (all of them in the phone menu);
 * the footer shows every link ticked for it.
 */
import { api, esc, toast, showError, $, target } from '../ui.js';
import { icon } from '../icons.js';

interface MenuItem { key: string; title: string; url: string; kind: string; header: boolean; footer: boolean }

const KIND: Record<string, string> = { site: 'Site', blog: 'Blog', feature: 'Feature', page: 'Page', custom: 'Custom link' };
const HEADER_VISIBLE = 6;

export async function mountMenus(box: HTMLElement): Promise<void> {
    box.innerHTML = '<div class="loading">Loading…</div>';
    let items: MenuItem[] = [];
    try { items = (await api<{ items: MenuItem[] }>('/menus')).items; } catch (err) { showError(err); box.innerHTML = '<div class="empty">Could not load the menus.</div>'; return; }
    let dirty = false;

    function draw(): void {
        const inHeader = items.filter((i) => i.header).length;
        box.innerHTML = `
            <p class="muted small">Tick where each link appears and drag to change the order. The header shows the first
                ${HEADER_VISIBLE} ticked links and puts the rest under <strong>More</strong>; on phones every header link is in the menu.
                The footer shows all of its links. (Some themes may show fewer.)</p>
            <table class="table menu-table">
                <thead><tr><th class="check"></th><th>Link</th><th class="num">Header (${inHeader})</th><th class="num">Footer</th><th class="check"></th></tr></thead>
                <tbody data-rows>${items.map((it, i) => `
                    <tr draggable="true" data-i="${i}" class="${it.header && items.filter((x) => x.header).indexOf(it) >= HEADER_VISIBLE ? 'in-more' : ''}">
                        <td class="check handle" title="Drag to reorder">${icon('grip', 16)}</td>
                        <td>${it.kind === 'custom'
                            ? `<input class="inline-input" data-title value="${esc(it.title)}" placeholder="Name" aria-label="Link name">
                               <input class="inline-input" data-url value="${esc(it.url)}" placeholder="https://… or /path" aria-label="Link address">`
                            : `<strong>${esc(it.title)}</strong> <small class="muted">${esc(it.url)}</small>`}
                            <small class="badge">${esc(KIND[it.kind] || it.kind)}</small>
                            ${it.header && items.filter((x) => x.header).indexOf(it) >= HEADER_VISIBLE ? '<small class="muted">under More</small>' : ''}</td>
                        <td class="num"><input type="checkbox" data-place="header" ${it.header ? 'checked' : ''} aria-label="${esc(it.title)} in the header"></td>
                        <td class="num"><input type="checkbox" data-place="footer" ${it.footer ? 'checked' : ''} aria-label="${esc(it.title)} in the footer"></td>
                        <td class="check">${it.kind === 'custom' ? `<button type="button" class="icon-btn" data-remove aria-label="Remove link">${icon('trash', 16)}</button>` : ''}</td>
                    </tr>`).join('')}</tbody>
            </table>
            <div class="row-actions">
                <button type="button" class="btn ghost small" data-add>${icon('plus', 16)} Add a custom link</button>
                <button type="button" class="btn small" data-save ${dirty ? '' : 'disabled'}>Save menus</button>
            </div>`;
    }
    const change = (): void => { dirty = true; draw(); };

    box.addEventListener('change', (e) => {
        const el = target(e);
        const row = el.closest<HTMLElement>('tr[data-i]');
        if (!row || !(el instanceof HTMLInputElement) || !el.dataset.place) return;
        const it = items[Number(row.dataset.i)];
        if (el.dataset.place === 'header') it.header = el.checked; else it.footer = el.checked;
        change();
    });
    box.addEventListener('input', (e) => {
        const el = target(e);
        const row = el.closest<HTMLElement>('tr[data-i]');
        if (!row || !(el instanceof HTMLInputElement)) return;
        const it = items[Number(row.dataset.i)];
        if ('title' in el.dataset) it.title = el.value;
        if ('url' in el.dataset) it.url = el.value;
        dirty = true;
        $<HTMLButtonElement>(box, '[data-save]').disabled = false;
    });
    box.addEventListener('click', async (e) => {
        const t = target(e);
        if (t.closest('[data-add]')) {
            items.push({ key: 'custom', title: '', url: '', kind: 'custom', header: false, footer: true });
            change();
            box.querySelector<HTMLInputElement>('tbody tr:last-child [data-title]')?.focus();
            return;
        }
        const rm = t.closest<HTMLElement>('[data-remove]');
        if (rm) { items.splice(Number(rm.closest<HTMLElement>('tr')?.dataset.i), 1); change(); return; }
        if (t.closest('[data-save]')) {
            try {
                const res = await api<{ message: string; items: MenuItem[] }>('/menus', { method: 'PUT', body: { items } });
                items = res.items;
                dirty = false;
                draw();
                toast(res.message);
            } catch (err) { showError(err); }
        }
    });

    // Drag rows to reorder.
    let from = -1;
    box.addEventListener('dragstart', (e) => { from = Number(target(e).closest<HTMLElement>('tr[data-i]')?.dataset.i ?? -1); });
    box.addEventListener('dragover', (e) => { if (from >= 0) e.preventDefault(); });
    box.addEventListener('drop', (e) => {
        const to = Number(target(e).closest<HTMLElement>('tr[data-i]')?.dataset.i ?? -1);
        if (from < 0 || to < 0 || from === to) return;
        e.preventDefault();
        const [moved] = items.splice(from, 1);
        items.splice(to, 0, moved);
        from = -1;
        change();
    });
    draw();
}
