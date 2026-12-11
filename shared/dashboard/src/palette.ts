/*
 * Command palette (Ctrl+K): go to any section, create things, switch between open tabs and windows,
 * find posts by title. Enter opens in place, Ctrl+Enter in a new tab, Shift+Enter in a window.
 */
import { boot, can, esc, api, debounce } from './ui.js';
import { icon } from './icons.js';
import { SECTIONS, openUrl, openHosts } from './workspace.js';
import type { OpenMode } from './workspace.js';

export interface Command {
    label: string;
    icon: string;
    group: string;
    keywords?: string;
    hint?: string;
    /** A dashboard URL (opened with the chosen mode) or an action. */
    url?: string;
    /** Where a plain Enter opens the URL. */
    mode?: OpenMode;
    run?: () => void;
}

let extra: () => Command[] = () => [];
/** app.ts adds its own commands (theme, sidebar…). */
export function setExtraCommands(fn: () => Command[]): void { extra = fn; }

function baseCommands(): Command[] {
    const out: Command[] = [];
    for (const h of openHosts()) {
        out.push({ label: h.host.title, icon: h.host.section.icon, group: `Open · ${h.where}`, keywords: 'switch open', run: h.focus });
    }
    for (const s of SECTIONS) {
        if (!can(s.ability)) continue;
        out.push({ label: s.label, icon: s.icon, group: 'Go to', keywords: 'go open section', url: '/dashboard' + (s.path ? '/' + s.path : '') });
    }
    if (can('publish_posts') && SECTIONS.some((s) => s.path === 'posts')) out.push({ label: 'New post', icon: 'plus', group: 'Create', keywords: 'add write', url: '/dashboard/posts/new', mode: 'tab' });
    if (can('manage_pages')) out.push({ label: 'New page', icon: 'plus', group: 'Create', keywords: 'add', run: () => { void import('./views/design.js').then((m) => m.newPage()); } });
    if (can('edit_feature_items')) {
        for (const f of boot.features || []) {
            if (f.kind === 'posts') continue;
            for (const c of f.collections) {
                out.push({ label: `New ${c.labels.item.toLowerCase()}`, icon: f.icon, group: `Create · ${f.name}`, keywords: `add ${f.name}`, url: `/dashboard/f/${f.id}/${c.id}/new`, mode: 'tab' });
            }
        }
    }
    return [...out, ...extra()];
}

const matches = (c: Command, q: string): boolean => {
    const hay = `${c.label} ${c.group} ${c.keywords || ''}`.toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
};

let dlg: HTMLDialogElement | null = null;

export function openPalette(): void {
    if (dlg) { dlg.querySelector('input')?.focus(); return; }
    const all = baseCommands();
    let shown: Command[] = all;
    let found: Command[] = [];
    let sel = 0;
    dlg = document.createElement('dialog');
    dlg.className = 'palette';
    dlg.innerHTML = `<div class="palette-box">
        <label class="palette-search">${icon('search', 18)}<input type="text" placeholder="Search commands, sections and posts…" aria-label="Command" autocomplete="off" spellcheck="false"></label>
        <div class="palette-list" role="listbox"></div>
        <div class="palette-foot"><span><kbd>Enter</kbd> open</span><span><kbd>Ctrl</kbd>+<kbd>Enter</kbd> new tab</span><span><kbd>Shift</kbd>+<kbd>Enter</kbd> window</span><span><kbd>Esc</kbd> close</span></div>
    </div>`;
    document.body.appendChild(dlg);
    const input = dlg.querySelector('input') as HTMLInputElement;
    const list = dlg.querySelector('.palette-list') as HTMLElement;

    const draw = (): void => {
        const items = [...shown, ...found];
        sel = Math.min(sel, Math.max(0, items.length - 1));
        let group = '';
        list.innerHTML = items.length ? items.map((c, i) => {
            const head = c.group !== group ? `<div class="palette-group">${esc((group = c.group))}</div>` : '';
            return `${head}<button type="button" role="option" class="palette-item${i === sel ? ' on' : ''}" data-i="${i}" aria-selected="${i === sel}">`
                + `${icon(c.icon, 16)}<span>${esc(c.label)}</span>${c.hint ? `<small>${esc(c.hint)}</small>` : ''}</button>`;
        }).join('') : '<div class="empty">Nothing matches.</div>';
        list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    };
    const run = (i: number, mode?: OpenMode): void => {
        const c = [...shown, ...found][i];
        if (!c) return;
        close();
        if (c.run) c.run();
        else if (c.url) openUrl(c.url, mode || c.mode || 'here');
    };
    const close = (): void => { dlg?.close(); };
    const searchPosts = debounce(async (q: string) => {
        found = [];
        if (q.length >= 2 && can('publish_posts') && SECTIONS.some((s) => s.path === 'posts')) {
            try {
                const res = await api<{ items: { id: number; title: string }[] }>('/posts', { query: { q, per_page: 6 } });
                if (input.value.trim() !== q) return;
                found = res.items.map((p) => ({ label: p.title || 'Untitled', icon: 'posts', group: 'Writing', url: `/dashboard/posts/${p.id}`, mode: 'tab' as OpenMode }));
            } catch { /* offline: commands only */ }
        }
        draw();
    }, 250);

    input.addEventListener('input', () => {
        const q = input.value.trim();
        shown = q ? all.filter((c) => matches(c, q)) : all;
        sel = 0;
        found = [];
        draw();
        searchPosts(q);
    });
    input.addEventListener('keydown', (e) => {
        const n = shown.length + found.length;
        if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % Math.max(1, n); draw(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + n) % Math.max(1, n); draw(); }
        else if (e.key === 'Enter') { e.preventDefault(); run(sel, e.ctrlKey || e.metaKey ? 'tab' : e.shiftKey ? 'window' : undefined); }
    });
    list.addEventListener('click', (e) => {
        const b = (e.target as Element).closest<HTMLElement>('[data-i]');
        if (b) run(Number(b.dataset.i), e.ctrlKey || e.metaKey ? 'tab' : e.shiftKey ? 'window' : undefined);
    });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
    dlg.addEventListener('close', () => { const d = dlg; dlg = null; setTimeout(() => d?.remove(), 260); }); // after its closing transition
    draw();
    dlg.showModal();
    input.focus();
}

document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); openPalette(); }
});
