/*
 * Page designer: the editable state (design, selection, screen size), tree operations and undo history.
 * Every change goes through Store.change() (one undo step) or Store.preview() + commit() for drags.
 */
import type { Design, DNode, NodeType, Style, Breakpoint, Mark } from './render.js';
import { mergedStyle, effLayout } from './render.js';

export type { Design, DNode, NodeType, Style, Breakpoint, Mark };

/* ---- ids ------------------------------------------------------------------ */

export function newId(): string {
    return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
}

/** A copy of a node (and its children) with new ids. */
export function cloneNode(n: DNode): DNode {
    const copy: DNode = JSON.parse(JSON.stringify(n));
    const walk = (x: DNode): void => { x.id = newId(); x.children?.forEach(walk); };
    walk(copy);
    return copy;
}

export function emptyDesign(): Design {
    return { version: 1, root: { id: 'root', type: 'frame', style: { gap: 32, padding: [32, 24, 64, 24], maxW: 1200 }, children: [] } };
}

/* ---- tree ----------------------------------------------------------------- */

export function walk(n: DNode, fn: (node: DNode, parent: DNode | null) => void, parent: DNode | null = null): void {
    fn(n, parent);
    n.children?.forEach((c) => walk(c, fn, n));
}

export function find(root: DNode, id: string): DNode | null {
    let out: DNode | null = null;
    walk(root, (n) => { if (n.id === id) out = n; });
    return out;
}

export function parentOf(root: DNode, id: string): DNode | null {
    let out: DNode | null = null;
    walk(root, (n, p) => { if (n.id === id) out = p; });
    return out;
}

/** Ancestors from the root down to (not including) the node. */
export function pathTo(root: DNode, id: string): DNode[] {
    const path: DNode[] = [];
    const visit = (n: DNode): boolean => {
        if (n.id === id) return true;
        path.push(n);
        for (const c of n.children || []) if (visit(c)) return true;
        path.pop();
        return false;
    };
    return visit(root) ? path : [];
}

export function contains(n: DNode, id: string): boolean {
    let found = false;
    walk(n, (x) => { if (x.id === id) found = true; });
    return found;
}

export function removeNode(root: DNode, id: string): DNode | null {
    const p = parentOf(root, id);
    if (!p?.children) return null;
    const i = p.children.findIndex((c) => c.id === id);
    return i >= 0 ? p.children.splice(i, 1)[0] : null;
}

export function insertNode(parent: DNode, node: DNode, index = -1): void {
    parent.children = parent.children || [];
    if (index < 0 || index > parent.children.length) parent.children.push(node);
    else parent.children.splice(index, 0, node);
}

/** A short label for layers and the inspector. */
export function label(n: DNode): string {
    if (n.id === 'root') return 'Page';
    if (n.name) return n.name;
    const text = (n.text || '').replace(/\s+/g, ' ').trim();
    switch (n.type) {
        case 'text': return text ? text.slice(0, 40) : (n.tag && n.tag !== 'p' ? 'Heading' : 'Text');
        case 'button': return text ? `Button: ${text.slice(0, 30)}` : 'Button';
        case 'frame': return n.tag && n.tag !== 'div' ? n.tag[0].toUpperCase() + n.tag.slice(1) : 'Frame';
        case 'image': return n.alt ? `Image: ${n.alt.slice(0, 30)}` : 'Image';
        case 'icon': return `Icon: ${n.icon || ''}`;
        default: return TYPE_LABELS[n.type];
    }
}

export const TYPE_LABELS: Record<NodeType, string> = {
    frame: 'Frame', text: 'Text', image: 'Image', button: 'Button', video: 'Video', divider: 'Divider', spacer: 'Spacer', html: 'HTML code', icon: 'Icon', form: 'Form', component: 'Linked section',
};
export const TYPE_ICONS: Record<NodeType, string> = {
    frame: 'frame', text: 'type', image: 'image', button: 'button', video: 'video', divider: 'divider', spacer: 'spacer', html: 'code', icon: 'star', form: 'mail', component: 'section',
};

/* ---- new elements --------------------------------------------------------- */

export type InsertKind = NodeType | 'heading';

export function makeNode(kind: InsertKind): DNode {
    const id = newId();
    switch (kind) {
        case 'frame': return { id, type: 'frame', style: { padding: [24, 24, 24, 24], gap: 16, minH: 80 }, children: [] };
        case 'heading': return { id, type: 'text', tag: 'h2', text: 'Heading', style: { size: 40, weight: 700, lh: 1.15 } };
        case 'text': return { id, type: 'text', text: 'Write something here.', style: { size: 17, lh: 1.6 } };
        case 'image': return { id, type: 'image', src: '/images/placeholder.svg', alt: '', style: { h: 320, radius: 8 } };
        case 'button': return { id, type: 'button', text: 'Button', href: '#', style: {} };
        case 'video': return { id, type: 'video', url: '', style: {} };
        case 'divider': return { id, type: 'divider', style: {} };
        case 'spacer': return { id, type: 'spacer', style: {} };
        case 'html': return { id, type: 'html', html: '<p>HTML</p>', style: {} };
        case 'icon': return { id, type: 'icon', icon: 'star', style: {} };
        case 'component': return { id, type: 'component', ref: 0, style: {} };
        case 'form': return {
            id, type: 'form', style: { gap: 16 }, submit: 'Send message', success: 'Thank you. Your message has been sent.', notify: true,
            fields: [
                { id: 'name', kind: 'text', label: 'Name', required: true },
                { id: 'email', kind: 'email', label: 'Email', required: true },
                { id: 'message', kind: 'textarea', label: 'Message', required: true },
            ],
        };
    }
}

/* ---- editing styles at the current screen size ----------------------------- */

/** The style object edits go to: desktop style, or the tablet/phone overrides. */
export function styleFor(n: DNode, bp: Breakpoint): Style {
    if (bp === 'desktop') return n.style;
    n[bp] = n[bp] || {};
    return n[bp] as Style;
}

/** Set (or with undefined, remove) style keys at a size. */
export function setStyle(n: DNode, bp: Breakpoint, patch: Partial<Style>): void {
    const target = styleFor(n, bp) as Record<string, unknown>;
    for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || v === null || v === '') delete target[k];
        else target[k] = v;
    }
    if (bp !== 'desktop' && n[bp] && !Object.keys(n[bp] as object).length) delete n[bp];
}

/** Keys overridden at a size (empty for desktop). */
export function overrides(n: DNode, bp: Breakpoint): string[] {
    return bp === 'desktop' ? [] : Object.keys(n[bp] || {});
}

export { mergedStyle, effLayout };

/** The layout a node's parent uses at a size ('' for the root). */
export function parentLayout(root: DNode, id: string, bp: Breakpoint): string {
    const p = parentOf(root, id);
    return p ? effLayout(mergedStyle(p, bp), bp) : '';
}

/* ---- the store ------------------------------------------------------------ */

type Listener = (what: 'design' | 'selection' | 'bp' | 'history') => void;

export class Store {
    design: Design;
    selection: string[] = [];
    bp: Breakpoint = 'desktop';
    dirty = false;
    private past: string[] = [];
    private future: string[] = [];
    private listeners = new Set<Listener>();
    private pending: string | null = null;
    private mergeKey = '';
    private mergeAt = 0;

    constructor(design: Design) { this.design = design; }

    on(fn: Listener): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    private emit(what: 'design' | 'selection' | 'bp' | 'history'): void { this.listeners.forEach((fn) => fn(what)); }

    get root(): DNode { return this.design.root; }
    node(id: string): DNode | null { return find(this.design.root, id); }
    get selected(): DNode[] { return this.selection.map((id) => this.node(id)).filter((n): n is DNode => !!n); }
    get first(): DNode | null { return this.selected[0] ?? null; }

    /**
     * Change the design as one undo step. Changes with the same `merge` key within a second
     * (typing in a field) become one step.
     */
    change(fn: (d: Design) => void, merge = ''): void {
        const now = Date.now();
        const merging = merge !== '' && merge === this.mergeKey && now - this.mergeAt < 1000;
        if (!merging) this.snapshot();
        this.mergeKey = merge;
        this.mergeAt = now;
        fn(this.design);
        this.dirty = true;
        this.cleanSelection();
        this.emit('design');
    }

    /** Start a drag: remember the state for undo; then preview() freely and commit() or cancel(). */
    begin(): void { this.pending = JSON.stringify(this.design); }
    preview(fn: (d: Design) => void): void { fn(this.design); this.emit('design'); }
    commit(): void {
        if (this.pending !== null && this.pending !== JSON.stringify(this.design)) {
            this.past.push(this.pending);
            if (this.past.length > 200) this.past.shift();
            this.future = [];
            this.dirty = true;
            this.emit('history');
        }
        this.pending = null;
        this.mergeKey = '';
        this.cleanSelection();
        this.emit('design');
    }
    cancel(): void {
        if (this.pending !== null) this.design = JSON.parse(this.pending);
        this.pending = null;
        this.emit('design');
    }

    private snapshot(): void {
        this.past.push(JSON.stringify(this.design));
        if (this.past.length > 200) this.past.shift();
        this.future = [];
        this.emit('history');
    }

    get canUndo(): boolean { return this.past.length > 0; }
    get canRedo(): boolean { return this.future.length > 0; }
    undo(): void {
        const prev = this.past.pop();
        if (prev === undefined) return;
        this.future.push(JSON.stringify(this.design));
        this.design = JSON.parse(prev);
        this.mergeKey = '';
        this.dirty = true;
        this.cleanSelection();
        this.emit('design');
        this.emit('history');
    }
    redo(): void {
        const next = this.future.pop();
        if (next === undefined) return;
        this.past.push(JSON.stringify(this.design));
        this.design = JSON.parse(next);
        this.mergeKey = '';
        this.dirty = true;
        this.cleanSelection();
        this.emit('design');
        this.emit('history');
    }

    select(ids: string[]): void {
        const next = [...new Set(ids)].filter((id) => !!this.node(id));
        if (next.join() === this.selection.join()) return;
        this.selection = next;
        this.emit('selection');
    }

    setBp(bp: Breakpoint): void {
        if (bp === this.bp) return;
        this.bp = bp;
        this.emit('bp');
    }

    /** Replace the whole design (loading). */
    load(design: Design): void {
        this.design = design;
        this.past = [];
        this.future = [];
        this.selection = [];
        this.dirty = false;
        this.emit('design');
        this.emit('history');
    }

    private cleanSelection(): void {
        const before = this.selection.length;
        this.selection = this.selection.filter((id) => !!this.node(id));
        if (this.selection.length !== before) this.emit('selection');
    }
}

/* ---- formatting inside a text ----------------------------------------------- */

/**
 * Keep a text's formatting in place when the text is edited as plain text: ranges before the edit stay,
 * ranges after it move with it, a range around the edit grows or shrinks with it. Positions are code points.
 */
export function remapMarks(oldText: string, newText: string, marks: Mark[] | undefined): Mark[] | undefined {
    if (!marks?.length) return marks;
    const a = Array.from(oldText), b = Array.from(newText);
    let p = 0;
    while (p < a.length && p < b.length && a[p] === b[p]) p++;
    let q = 0;
    while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
    const oldEnd = a.length - q, delta = b.length - a.length;
    // Text typed where a range starts goes before it; typed where it ends stays outside it.
    const start = (pos: number): number => pos >= oldEnd ? pos + delta : pos <= p ? pos : p;
    const end = (pos: number): number => pos <= p ? pos : pos >= oldEnd ? pos + delta : p;
    const out = marks.map((m) => ({ ...m, s: start(m.s), e: Math.min(b.length, end(m.e)) })).filter((m) => m.e > m.s);
    return out.length ? out : undefined;
}
