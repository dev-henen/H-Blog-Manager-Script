/*
 * Draggable splitters for resizable sections (sidebar, side drawer, editor columns).
 * The size is kept in a CSS variable on an element and remembered in this browser.
 */

export interface SplitterOptions {
    /** Element whose CSS variable holds the size. */
    target: HTMLElement;
    /** CSS variable, e.g. "--sidebar". */
    cssVar: string;
    /** Unit of the variable: pixels, or percent of `percentOf`'s width. */
    unit?: 'px' | '%';
    percentOf?: () => HTMLElement;
    min: number;
    max: number | (() => number);
    /** Default size (double-click on the handle restores it). */
    initial: number;
    /** localStorage key to remember the size. */
    key?: string;
    /** Dragging towards the left/top makes it bigger (e.g. a panel on the right). */
    invert?: boolean;
    /** Called with each new size while dragging, and once at the end. */
    onResize?: (size: number, done: boolean) => void;
}

const read = (key: string | undefined): number | null => {
    if (!key) return null;
    try { const v = Number(localStorage.getItem(key)); return Number.isFinite(v) && v > 0 ? v : null; } catch { return null; }
};

/** Make `handle` resize the section; returns a function that removes the listeners. */
export function splitter(handle: HTMLElement, o: SplitterOptions): () => void {
    const unit = o.unit || 'px';
    const max = (): number => (typeof o.max === 'function' ? o.max() : o.max);
    const clamp = (v: number): number => Math.round(Math.min(Math.max(v, o.min), Math.max(o.min, max())) * 10) / 10;
    const apply = (v: number): void => { o.target.style.setProperty(o.cssVar, v + unit); };
    let size = clamp(read(o.key) ?? o.initial);
    apply(size);

    handle.setAttribute('role', 'separator');
    handle.tabIndex = 0;
    handle.title = 'Drag to resize, double-click to reset';

    const save = (): void => { if (o.key) try { localStorage.setItem(o.key, String(size)); } catch { /* private mode */ } };
    const set = (v: number, done: boolean): void => {
        size = clamp(v); apply(size); o.onResize?.(size, done);
        if (done) save();
    };

    const down = (e: PointerEvent): void => {
        if (e.button !== 0) return;
        e.preventDefault();
        const startX = e.clientX;
        const start = size;
        const scale = unit === '%' ? 100 / Math.max(1, (o.percentOf?.() || o.target).getBoundingClientRect().width) : 1;
        handle.setPointerCapture(e.pointerId);
        handle.classList.add('dragging');
        document.documentElement.classList.add('resizing');
        const move = (ev: PointerEvent): void => {
            const dx = (ev.clientX - startX) * (o.invert ? -1 : 1);
            set(start + dx * scale, false);
        };
        const up = (): void => {
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', up);
            handle.removeEventListener('pointercancel', up);
            handle.classList.remove('dragging');
            document.documentElement.classList.remove('resizing');
            set(size, true);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', up);
    };
    const reset = (): void => set(o.initial, true);
    const key = (e: KeyboardEvent): void => {
        const step = (unit === '%' ? 2 : 16) * (e.shiftKey ? 3 : 1);
        if (e.key === 'ArrowLeft') { e.preventDefault(); set(size + (o.invert ? step : -step), true); }
        if (e.key === 'ArrowRight') { e.preventDefault(); set(size + (o.invert ? -step : step), true); }
    };
    handle.addEventListener('pointerdown', down);
    handle.addEventListener('dblclick', reset);
    handle.addEventListener('keydown', key);
    return () => {
        handle.removeEventListener('pointerdown', down);
        handle.removeEventListener('dblclick', reset);
        handle.removeEventListener('keydown', key);
    };
}
