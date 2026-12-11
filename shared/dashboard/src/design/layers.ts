/*
 * Page designer: the layers panel. A tree of the design: click to select (Shift adds), double-click to
 * rename, eye and lock toggles, drag to reorder or to move into another frame. Keyboard: arrows move
 * the selection, Enter renames.
 */
import { esc } from '../ui.js';
import { icon } from '../icons.js';
import type { DNode } from './render.js';
import { Store, find, parentOf, contains, removeNode, insertNode, mergedStyle, setStyle, label, TYPE_ICONS } from './model.js';

export class Layers {
    readonly el: HTMLElement;
    private dragId: string | null = null;

    constructor(private readonly store: Store, private readonly onReveal: (id: string) => void) {
        this.el = document.createElement('div');
        this.el.className = 'dz-layers';
        this.el.setAttribute('role', 'tree');
        this.el.setAttribute('aria-label', 'Layers');
        this.el.addEventListener('click', (e) => this.click(e));
        this.el.addEventListener('dblclick', (e) => this.rename(e));
        this.el.addEventListener('keydown', (e) => this.key(e));
        this.el.addEventListener('dragstart', (e) => this.dragStart(e));
        this.el.addEventListener('dragover', (e) => this.dragOver(e));
        this.el.addEventListener('dragleave', () => this.clearDrop());
        this.el.addEventListener('drop', (e) => this.drop(e));
        this.el.addEventListener('dragend', () => { this.dragId = null; this.clearDrop(); });
    }

    /** Rows as last drawn (id and markup), so a render only touches what changed. */
    private drawn: { id: string; html: string }[] = [];

    /**
     * Draw the tree. Large designs have thousands of rows, so unchanged rows are kept: the whole list is
     * rebuilt only when rows were added, removed or moved, otherwise only changed rows are replaced, and the
     * selection is applied by switching classes. force redraws everything.
     */
    render(force = false): void {
        const bp = this.store.bp;
        const rows: { id: string; html: string }[] = [];
        const visit = (n: DNode, depth: number): void => {
            const isFrame = n.type === 'frame';
            const open = n.id === 'root' || n.open !== false;
            const hidden = mergedStyle(n, bp).show === false;
            rows.push({ id: n.id, html: `<div class="dz-layer${hidden ? ' off' : ''}" role="treeitem" tabindex="-1"
                data-id="${n.id}" draggable="${n.id !== 'root'}" style="--d:${depth}" aria-selected="false" ${isFrame ? `aria-expanded="${open}"` : ''}>
                ${isFrame && n.id !== 'root' ? `<button type="button" class="dz-tw${open ? ' open' : ''}" data-toggle tabindex="-1" aria-label="${open ? 'Collapse' : 'Expand'}">${icon('chevron-right', 12)}</button>` : '<span class="dz-tw"></span>'}
                <span class="dz-licon">${icon(n.id === 'root' ? 'pages' : TYPE_ICONS[n.type], 14)}</span>
                <span class="dz-lname">${esc(label(n))}</span>
                ${n.id !== 'root' ? `<button type="button" class="dz-lbtn${n.locked ? ' on' : ''}" data-lock tabindex="-1" title="${n.locked ? 'Unlock' : 'Lock'}" aria-label="${n.locked ? 'Unlock' : 'Lock'}">${icon(n.locked ? 'lock' : 'unlock', 13)}</button>
                <button type="button" class="dz-lbtn${hidden ? ' on' : ''}" data-eye tabindex="-1" title="${hidden ? 'Show' : 'Hide'} on this screen size" aria-label="${hidden ? 'Show' : 'Hide'}">${icon(hidden ? 'eye-off' : 'eye', 13)}</button>` : ''}
            </div>` });
            if (isFrame && open) (n.children || []).forEach((c) => visit(c, depth + 1));
        };
        visit(this.store.root, 0);
        const focused = this.el.contains(document.activeElement);
        const sameRows = !force && rows.length === this.drawn.length && rows.every((r, i) => r.id === this.drawn[i].id);
        if (!sameRows) {
            this.el.innerHTML = rows.map((r) => r.html).join('');
        } else {
            const els = this.el.children;
            rows.forEach((r, i) => {
                if (r.html === this.drawn[i].html) return;
                const old = els[i] as HTMLElement;
                old.insertAdjacentHTML('afterend', r.html);
                old.remove();
            });
        }
        this.drawn = rows;
        // Selection.
        const sel = new Set(this.store.selection);
        let first: HTMLElement | null = null;
        for (const row of this.el.children as HTMLCollectionOf<HTMLElement>) {
            const on = sel.has(row.dataset.id as string);
            if (on && !first) first = row;
            if (row.classList.contains('on') !== on) { row.classList.toggle('on', on); row.setAttribute('aria-selected', String(on)); }
            const tab = on || (!sel.size && row.dataset.id === 'root') ? '0' : '-1';
            if (row.getAttribute('tabindex') !== tab) row.setAttribute('tabindex', tab);
        }
        if (focused && first && document.activeElement !== first && !this.el.querySelector('.dz-lrename')) first.focus({ preventScroll: true });
        if (first) {
            const r = first.getBoundingClientRect(), box = this.el.getBoundingClientRect();
            if (r.top < box.top || r.bottom > box.bottom) first.scrollIntoView({ block: 'nearest' });
        }
    }

    private rowId(e: Event): string | null {
        return (e.target as Element).closest<HTMLElement>('.dz-layer')?.dataset.id ?? null;
    }

    private click(e: MouseEvent): void {
        const id = this.rowId(e);
        if (!id) return;
        const t = e.target as Element;
        if (t.closest('[data-toggle]')) {
            this.store.change((d) => { const n = find(d.root, id); if (n) { if (n.open === false) delete n.open; else n.open = false; } });
            return;
        }
        if (t.closest('[data-lock]')) {
            this.store.change((d) => { const n = find(d.root, id); if (n) { if (n.locked) delete n.locked; else n.locked = true; } });
            return;
        }
        if (t.closest('[data-eye]')) {
            const bp = this.store.bp;
            this.store.change((d) => { const n = find(d.root, id); if (n) setStyle(n, bp, { show: mergedStyle(n, bp).show === false }); });
            return;
        }
        if (e.shiftKey && id !== 'root') {
            const sel = this.store.selection.filter((x) => x !== 'root');
            this.store.select(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
        } else {
            this.store.select([id]);
            this.onReveal(id);
        }
    }

    private rename(e: MouseEvent): void {
        const row = (e.target as Element).closest<HTMLElement>('.dz-layer');
        if (!row || row.dataset.id === 'root' || (e.target as Element).closest('button')) return;
        this.startRename(row);
    }

    private startRename(row: HTMLElement): void {
        const id = row.dataset.id as string;
        const n = this.store.node(id);
        const nameEl = row.querySelector<HTMLElement>('.dz-lname');
        if (!n || !nameEl) return;
        const input = document.createElement('input');
        input.className = 'dz-lrename';
        input.value = n.name || '';
        input.placeholder = label({ ...n, name: undefined });
        nameEl.replaceWith(input);
        input.focus();
        input.select();
        let done = false;
        const finish = (save: boolean): void => {
            if (done) return;
            done = true;
            const v = input.value.trim().slice(0, 80);
            if (save && v !== (n.name || '')) this.store.change((d) => { const x = find(d.root, id); if (x) { if (v) x.name = v; else delete x.name; } });
            else this.render(true);
        };
        input.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') finish(true); if (ev.key === 'Escape') finish(false); });
        input.addEventListener('blur', () => finish(true));
    }

    private key(e: KeyboardEvent): void {
        if ((e.target as Element).closest('input')) return;
        const rows = [...this.el.querySelectorAll<HTMLElement>('.dz-layer')];
        const i = rows.findIndex((r) => r === document.activeElement);
        if (i < 0) return;
        const id = rows[i].dataset.id as string;
        const go = (j: number): void => { const r = rows[Math.max(0, Math.min(rows.length - 1, j))]; this.store.select([r.dataset.id as string]); this.onReveal(r.dataset.id as string); };
        if (e.key === 'ArrowDown') { e.preventDefault(); go(i + 1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); go(i - 1); }
        else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            const n = this.store.node(id);
            if (n?.type === 'frame' && id !== 'root') { e.preventDefault(); const open = e.key === 'ArrowRight'; this.store.change((d) => { const x = find(d.root, id); if (x) { if (open) delete x.open; else x.open = false; } }); }
        } else if (e.key === 'F2' || (e.key === 'Enter' && id !== 'root')) { e.preventDefault(); this.startRename(rows[i]); }
    }

    /* ---- drag and drop ---- */

    private dragStart(e: DragEvent): void {
        const id = this.rowId(e);
        if (!id || id === 'root') return;
        this.dragId = id;
        e.dataTransfer?.setData('text/plain', id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    }

    private where(e: DragEvent): { row: HTMLElement; id: string; pos: 'before' | 'after' | 'inside' } | null {
        const row = (e.target as Element).closest<HTMLElement>('.dz-layer');
        if (!row || !this.dragId) return null;
        const id = row.dataset.id as string;
        const dragged = this.store.node(this.dragId);
        if (!dragged || contains(dragged, id)) return null;
        const n = this.store.node(id);
        const r = row.getBoundingClientRect();
        const y = (e.clientY - r.top) / r.height;
        if (id === 'root') return { row, id, pos: 'inside' };
        if (n?.type === 'frame' && y > 0.3 && y < 0.7) return { row, id, pos: 'inside' };
        return { row, id, pos: y < 0.5 ? 'before' : 'after' };
    }

    private dragOver(e: DragEvent): void {
        const w = this.where(e);
        this.clearDrop();
        if (!w) return;
        e.preventDefault();
        w.row.classList.add('drop-' + w.pos);
    }

    private clearDrop(): void {
        this.el.querySelectorAll('.drop-before, .drop-after, .drop-inside').forEach((r) => r.classList.remove('drop-before', 'drop-after', 'drop-inside'));
    }

    private drop(e: DragEvent): void {
        const w = this.where(e);
        const dragId = this.dragId;
        this.clearDrop();
        if (!w || !dragId) return;
        e.preventDefault();
        this.store.change((d) => {
            const node = removeNode(d.root, dragId);
            if (!node) return;
            if (w.pos === 'inside') {
                const p = find(d.root, w.id);
                if (p) { delete p.open; insertNode(p, node, 0); }
                return;
            }
            const p = parentOf(d.root, w.id);
            if (!p?.children) return;
            const i = p.children.findIndex((c) => c.id === w.id);
            insertNode(p, node, w.pos === 'before' ? i : i + 1);
        });
        this.store.select([dragId]);
    }
}
