/*
 * Page designer canvas. The design renders inside an iframe as wide as the chosen screen size, so the
 * real tablet/phone CSS applies and dashboard styles can't leak in. Everything interactive happens in
 * the iframe's document: hover and selection outlines, resize handles, dragging (reorder and move
 * between frames, or free positioning with snapping), editing text in place, drops from the Insert
 * panel. Zoom scales the iframe; the canvas element scrolls to pan (Space+drag or middle button).
 */
import { designCss, designHtml, richHtml } from './render.js';
import type { Breakpoint, DNode, Mark, Design } from './render.js';
import { Store, find, parentOf, contains, removeNode, insertNode, mergedStyle, effLayout, setStyle } from './model.js';

export const WIDTHS: Record<Breakpoint, number> = { desktop: 1280, tablet: 820, phone: 390 };

/** The plain page (full-canvas pages, as page-canvas.twig serves them, and while no theme look is loaded). */
const PLAIN_CSS = `html,body{background:#fff}
body{font:16px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#111}`;

const CANVAS_CSS = `html,body{margin:0}
body{-webkit-font-smoothing:antialiased}
#stage{position:relative;min-height:100vh}
.pd-empty{outline:1px dashed #b4b4b0;outline-offset:-1px;min-height:56px}
.pd-ph{display:flex;align-items:center;justify-content:center;background:#e8e8e5;color:#6b6b67;font:13px ui-sans-serif,system-ui,sans-serif;min-height:120px}
.pd-dragging{opacity:.35;pointer-events:none}
.pd-form :is(input,textarea,select,button,label){pointer-events:none}
[contenteditable]{outline:none;cursor:text;caret-color:currentColor}
a{cursor:default}
a,img{-webkit-user-drag:none;user-drag:none}
#ov{position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147483000;--inv:1}
.ov-box{position:absolute;pointer-events:none;border:calc(1.5px*var(--inv)) solid #ff4545;box-shadow:0 0 0 calc(1px*var(--inv)) rgb(13 20 38 / .35)}
.ov-draw{position:absolute;pointer-events:none;border:calc(1.5px*var(--inv)) solid #ff4545;background:rgb(255 69 69 / .05)}
.ov-marquee{position:absolute;pointer-events:none;border:calc(1px*var(--inv)) solid #ff4545;background:rgb(255 69 69 / .08)}
.ov-hover{border-style:dashed;border-width:calc(1px*var(--inv))}
.ov-target{border-style:dashed;background:rgb(255 69 69 / .07)}
.ov-h{position:absolute;width:calc(10px*var(--inv));height:calc(10px*var(--inv));margin:calc(-5px*var(--inv)) 0 0 calc(-5px*var(--inv));background:#fff;border:calc(1.5px*var(--inv)) solid #ff4545;box-shadow:0 0 0 calc(1px*var(--inv)) rgb(13 20 38 / .35);border-radius:calc(2px*var(--inv));pointer-events:auto}
.pd-sel,.ov-h{touch-action:none}
@media (pointer:coarse){.ov-h{width:calc(22px*var(--inv));height:calc(22px*var(--inv));margin:calc(-11px*var(--inv)) 0 0 calc(-11px*var(--inv));border-radius:50%}}
.ov-tag{position:absolute;transform:translateY(-100%);margin-top:calc(-4px*var(--inv));padding:calc(2px*var(--inv)) calc(6px*var(--inv));border-radius:calc(4px*var(--inv));background:#ff4545;color:#fff;font:600 calc(11px*var(--inv))/1.4 ui-sans-serif,system-ui,sans-serif;white-space:nowrap}
.ov-line{position:absolute;background:#ff4545;box-shadow:0 0 0 calc(1px*var(--inv)) rgb(13 20 38 / .35)}
.ov-guide{position:absolute;background:#ff4545}`;

export interface CanvasHooks {
    /** Right-click on the canvas: parent-window coordinates. */
    contextMenu(x: number, y: number): void;
    /** Keys pressed while the canvas has focus (unless editing text). */
    key(e: KeyboardEvent): void;
    /** Something was dropped from the Insert panel. */
    insertDrop(payload: string, parentId: string, index: number, at: { x: number; y: number } | null): void;
    /** Double-click on an image. */
    imageDblClick(id: string): void;
    layout(): 'theme' | 'canvas';
    /** Ask for a link address (current one or ''); null when cancelled. */
    askLink(current: string): Promise<string | null>;
    /** An SVG icon (the dashboard's icon set). */
    icon(name: string): string;
    /** Saved sections by id, for linked sections. */
    components(): Record<number, Design>;
    /** A frame was drawn: where (as for drops) and its size in pixels (0 x 0 for a click). */
    drawn(parentId: string, index: number, at: { x: number; y: number } | null, w: number, h: number, parentW: number): void;
    /** Drawing mode started or ended (for the toolbar). */
    drawMode(on: boolean): void;
}

type Rect = { x: number; y: number; w: number; h: number };
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
const CURSORS: Record<string, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };

export class Canvas {
    readonly el: HTMLElement;
    private readonly sizer: HTMLElement;
    private readonly wrap: HTMLElement;
    private readonly iframe: HTMLIFrameElement;
    private doc: Document | null = null;
    private stage: HTMLElement | null = null;
    private ov: HTMLElement | null = null;
    private styleEl: HTMLStyleElement | null = null;
    private lastHtml = '';
    zoom = 1;
    fit = true;
    width = WIDTHS.desktop;
    private hover: string | null = null;
    private editing: string | null = null;
    private overlayExtras = '';
    private panning = false;
    private spaceDown = false;
    private ready: Promise<void>;
    private ro: ResizeObserver | null = null;

    constructor(private readonly store: Store, private readonly hooks: CanvasHooks) {
        this.el = document.createElement('div');
        this.el.className = 'dz-canvas';
        this.el.tabIndex = -1;
        this.el.innerHTML = '<div class="dz-sizer"><div class="dz-wrap"><iframe class="dz-frame" title="Design canvas" sandbox="allow-same-origin"></iframe></div></div>';
        this.sizer = this.el.querySelector('.dz-sizer') as HTMLElement;
        this.wrap = this.el.querySelector('.dz-wrap') as HTMLElement;
        this.iframe = this.el.querySelector('iframe') as HTMLIFrameElement;
        this.ready = new Promise((resolve) => {
            this.iframe.addEventListener('load', () => { this.setup(); resolve(); }, { once: true });
        });
        this.iframe.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>${CANVAS_CSS}</style><style id="plain">${PLAIN_CSS}</style><style id="pd"></style></head><body><div id="stage"></div><div id="ov"></div></body></html>`;
        this.el.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX, e.clientY); } }, { passive: false });
        this.el.addEventListener('pointerdown', (e) => this.panStart(e));
        new ResizeObserver(() => { if (this.fit) this.fitZoom(); else this.layoutFrame(); }).observe(this.el);
    }

    whenReady(): Promise<void> { return this.ready; }

    /* ---------------------------------------------------------------- render */

    /** The theme's stylesheets in the canvas (shown for pages inside the theme). */
    private themeEls: HTMLElement[] = [];

    /** Load the active theme's look (its stylesheets) into the canvas. */
    applyTheme(look: { links: string[]; styles: string[] }): Promise<void> {
        const doc = this.doc;
        const before = doc?.getElementById('pd');
        if (!doc || !before) return Promise.resolve();
        const loads: Promise<void>[] = [];
        for (const href of look.links) {
            const l = doc.createElement('link');
            l.rel = 'stylesheet';
            l.href = new URL(href, location.origin).href;
            loads.push(new Promise((r) => { l.onload = l.onerror = () => r(); }));
            doc.head.insertBefore(l, before);
            this.themeEls.push(l);
        }
        for (const css of look.styles) {
            const st = doc.createElement('style');
            st.textContent = css;
            doc.head.insertBefore(st, before);
            this.themeEls.push(st);
        }
        this.syncLook();
        return Promise.all(loads).then(() => { this.layoutFrame(); this.drawOverlay(); });
    }

    /** Theme look for pages inside the theme, the plain page for full-canvas pages. */
    private syncLook(): void {
        const theme = this.hooks.layout() === 'theme' && this.themeEls.length > 0;
        for (const el of this.themeEls) (el as HTMLLinkElement | HTMLStyleElement).disabled = !theme;
        const plain = this.doc?.getElementById('plain') as HTMLStyleElement | null;
        if (plain) plain.disabled = theme;
    }

    /**
     * The theme's colours: custom properties set on :root (or html) whose value is a colour, resolved to #rrggbb.
     * Offered as swatches next to colour settings.
     */
    themeColors(): { name: string; hex: string }[] {
        const doc = this.doc;
        const win = this.iframe.contentWindow;
        if (!doc || !win || !this.themeEls.length) return [];
        const names = new Set<string>();
        for (const sheet of Array.from(doc.styleSheets)) {
            if (!this.themeEls.includes(sheet.ownerNode as HTMLElement)) continue;
            let rules: CSSRuleList;
            try { rules = sheet.cssRules; } catch { continue; }
            for (const rule of Array.from(rules)) {
                const st = (rule as CSSStyleRule).style;
                if (!st || !/^(:root|html)$/.test(((rule as CSSStyleRule).selectorText || '').trim())) continue;
                for (let i = 0; i < st.length; i++) if (st[i].startsWith('--')) names.add(st[i]);
            }
        }
        const probe = doc.createElement('i');
        doc.body.appendChild(probe);
        const out: { name: string; hex: string }[] = [];
        const seen = new Set<string>();
        for (const name of names) {
            const v = win.getComputedStyle(doc.documentElement).getPropertyValue(name).trim();
            if (!v || !CSS.supports('color', v)) continue;
            probe.style.color = '';
            probe.style.color = v;
            const m = win.getComputedStyle(probe).color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
            if (!m || (m[4] !== undefined && Number(m[4]) < 1)) continue;
            const hex = '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
            if (seen.has(hex)) continue;
            seen.add(hex);
            out.push({ name: name.slice(2), hex });
        }
        probe.remove();
        return out.slice(0, 16);
    }

    render(): void {
        if (!this.doc || !this.stage || !this.styleEl) return;
        if (this.editing) return; // re-rendered when the edit ends
        this.syncLook();
        const design = this.store.design;
        const layout = this.hooks.layout();
        const components = this.hooks.components();
        const css = designCss(design, { layout, editor: true, components });
        if (this.styleEl.textContent !== css) this.styleEl.textContent = css;
        const html = '<div class="pd-root" data-pd="root">' + designHtml(design, { layout, editor: true, components }) + '</div>';
        if (html !== this.lastHtml) {
            this.lastHtml = html;
            this.stage.innerHTML = html;
            this.stage.querySelectorAll<HTMLElement>('[data-pd]').forEach((el) => {
                const n = find(design.root, el.dataset.pd as string);
                if (n?.type === 'frame' && !(n.children || []).length) el.classList.add('pd-empty');
            });
        }
        this.layoutFrame();
        this.drawOverlay();
    }

    setWidth(w: number): void {
        this.width = w;
        this.iframe.style.width = w + 'px';
        if (this.fit) this.fitZoom(); else this.layoutFrame();
    }

    setZoom(z: number, keepFit = false): void {
        this.zoom = Math.min(4, Math.max(0.1, Math.round(z * 100) / 100));
        if (!keepFit) this.fit = false;
        this.layoutFrame();
        this.el.dispatchEvent(new CustomEvent('zoom'));
    }

    fitZoom(): void {
        this.fit = true;
        const avail = Math.max(200, this.el.clientWidth - 64);
        this.setZoom(Math.min(1, avail / this.width), true);
    }

    private zoomBy(f: number, cx?: number, cy?: number): void {
        const r = this.el.getBoundingClientRect();
        const px = (cx ?? r.left + r.width / 2) - r.left + this.el.scrollLeft;
        const py = (cy ?? r.top + r.height / 2) - r.top + this.el.scrollTop;
        const before = this.zoom;
        this.setZoom(this.zoom * f);
        const k = this.zoom / before;
        this.el.scrollLeft = px * k - ((cx ?? r.left + r.width / 2) - r.left);
        this.el.scrollTop = py * k - ((cy ?? r.top + r.height / 2) - r.top);
    }
    zoomIn(): void { this.zoomBy(1.25); }
    zoomOut(): void { this.zoomBy(0.8); }

    /** Size the iframe to its content and the scroll area to the zoomed frame. */
    private layoutFrame(): void {
        if (!this.stage) return;
        const viewH = Math.max(300, (this.el.clientHeight - 64) / this.zoom);
        const h = Math.max(viewH, this.stage.scrollHeight);
        this.iframe.style.width = this.width + 'px';
        this.iframe.style.height = h + 'px';
        this.wrap.style.transform = `scale(${this.zoom})`;
        this.sizer.style.width = Math.ceil(this.width * this.zoom) + 'px';
        this.sizer.style.height = Math.ceil(h * this.zoom) + 'px';
        this.ov?.style.setProperty('--inv', String(1 / this.zoom));
    }

    /* --------------------------------------------------------------- overlay */

    private rect(id: string): Rect | null {
        const el = this.stage?.querySelector<HTMLElement>(`[data-pd="${id}"]`);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        if (!r.width && !r.height) return null;
        return { x: r.left, y: r.top, w: r.width, h: r.height };
    }

    drawOverlay(): void {
        if (!this.ov) return;
        let html = '';
        if (this.hover && !this.store.selection.includes(this.hover) && this.hover !== 'root') {
            const r = this.rect(this.hover);
            if (r) html += box(r, 'ov-hover');
        }
        const sel = this.store.selection;
        for (const id of sel) {
            const r = this.rect(id);
            if (!r) continue;
            html += box(r, '');
            if (sel.length === 1) {
                const n = this.store.node(id);
                if (n && id !== 'root') {
                    html += `<div class="ov-tag" style="left:${r.x}px;top:${r.y}px">${escTag(tagLabel(n))} · ${Math.round(r.w)} × ${Math.round(r.h)}</div>`;
                    if (!n.locked && !this.editing) {
                        for (const d of HANDLES) {
                            const hx = r.x + (d.includes('w') ? 0 : d.includes('e') ? r.w : r.w / 2);
                            const hy = r.y + (d.includes('n') ? 0 : d.includes('s') ? r.h : r.h / 2);
                            html += `<div class="ov-h" data-h="${d}" style="left:${hx}px;top:${hy}px;cursor:${CURSORS[d]}"></div>`;
                        }
                    }
                }
            }
        }
        this.ov.innerHTML = html + this.overlayExtras;
        // On touch screens a selected layer can be dragged; anything else still scrolls the canvas.
        this.stage?.querySelectorAll('.pd-sel').forEach((el) => el.classList.remove('pd-sel'));
        for (const id of sel) if (id !== 'root') this.stage?.querySelector(`[data-pd="${id}"]`)?.classList.add('pd-sel');
    }

    /* ---------------------------------------------------------------- events */

    private setup(): void {
        const doc = this.iframe.contentDocument as Document;
        this.doc = doc;
        this.stage = doc.getElementById('stage');
        this.ov = doc.getElementById('ov');
        this.styleEl = doc.getElementById('pd') as HTMLStyleElement;
        this.ro = new ResizeObserver(() => { this.layoutFrame(); this.drawOverlay(); });
        if (this.stage) this.ro.observe(this.stage);

        doc.addEventListener('pointermove', (e) => {
            if (e.buttons || this.editing) return;
            const id = this.hit(e.target as Element);
            if (id !== this.hover) { this.hover = id; this.drawOverlay(); }
        });
        doc.addEventListener('pointerleave', () => { this.hover = null; this.drawOverlay(); });
        doc.addEventListener('pointerdown', (e) => this.pointerDown(e));
        doc.addEventListener('dblclick', (e) => this.dblClick(e));
        // Links (buttons) and pictures would start the browser's own drag, which cancels ours.
        doc.addEventListener('dragstart', (e) => e.preventDefault());
        doc.addEventListener('click', (e) => { if ((e.target as Element).closest('a') && !this.editing) e.preventDefault(); }, true);
        doc.addEventListener('contextmenu', (e) => {
            if (this.editing) return;
            e.preventDefault();
            const id = this.hit(e.target as Element);
            if (id && !this.store.selection.includes(id)) this.store.select([id]);
            const r = this.iframe.getBoundingClientRect();
            this.hooks.contextMenu(r.left + e.clientX * this.zoom, r.top + e.clientY * this.zoom);
        });
        doc.addEventListener('keydown', (e) => {
            if (this.editing) return;
            if (this.drawing && e.key === 'Escape') { e.preventDefault(); this.cancelDraw(); return; }
            if (e.key === ' ') { this.spaceDown = true; e.preventDefault(); return; }
            this.hooks.key(e);
        });
        doc.addEventListener('keyup', (e) => { if (e.key === ' ') this.spaceDown = false; });
        doc.addEventListener('wheel', (e) => {
            if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                const r = this.iframe.getBoundingClientRect();
                this.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1, r.left + e.clientX * this.zoom, r.top + e.clientY * this.zoom);
            } else {
                e.preventDefault();
                this.el.scrollBy(e.deltaX, e.deltaY);
            }
        }, { passive: false });
        // Drops from the Insert panel.
        doc.addEventListener('dragover', (e) => {
            if (!e.dataTransfer?.types.includes('application/x-penrook-insert')) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            const t = this.dropTarget(e.clientX, e.clientY, null);
            this.showDrop(t);
        });
        doc.addEventListener('dragleave', (e) => { if (!e.relatedTarget) { this.overlayExtras = ''; this.drawOverlay(); } });
        doc.addEventListener('drop', (e) => {
            const payload = e.dataTransfer?.getData('application/x-penrook-insert');
            this.overlayExtras = '';
            if (!payload) return;
            e.preventDefault();
            const t = this.dropTarget(e.clientX, e.clientY, null);
            this.drawOverlay();
            if (t) this.hooks.insertDrop(payload, t.parent, t.index, t.at);
        });
        this.render();
        if (this.fit) this.fitZoom();
    }

    /** The node under an element: the deepest one, skipping locked layers. */
    private hit(target: Element | null): string | null {
        let el = target?.closest<HTMLElement>('[data-pd]') ?? null;
        while (el) {
            const id = el.dataset.pd as string;
            const locked = this.store.node(id)?.locked || (id !== 'root' && pathLocked(this.store.root, id));
            if (!locked) return id;
            el = el.parentElement?.closest<HTMLElement>('[data-pd]') ?? null;
        }
        return null;
    }

    private pointerDown(e: PointerEvent): void {
        if (!this.doc) return;
        if (e.button === 1 || (e.button === 0 && this.spaceDown)) { this.panStart(e, true); return; }
        if (e.button !== 0) return;
        const t = e.target as HTMLElement;
        if (this.editing) {
            if (t.closest(`[data-pd="${this.editing}"]`)) return;
            this.endEdit(true);
        }
        if (this.drawing) { e.preventDefault(); this.drawFrame(e); return; }
        const handle = t.closest<HTMLElement>('.ov-h');
        if (handle) { e.preventDefault(); this.capture(e); this.resizeStart(e, handle.dataset.h as string); return; }
        const id = this.hit(t);
        // Pressing on the page's empty area (or outside it) and dragging draws a selection box.
        if (!id || id === 'root') { this.marquee(e, id); return; }
        if (e.shiftKey) {
            const sel = this.store.selection.includes(id) ? this.store.selection.filter((x) => x !== id) : [...this.store.selection.filter((x) => x !== 'root'), id];
            this.store.select(sel);
            return;
        }
        if (!this.store.selection.includes(id)) this.store.select([id]);
        if (id === 'root') return;
        // Wait for movement before starting a drag (a click only selects).
        const sx = e.clientX, sy = e.clientY;
        const move = (ev: PointerEvent): void => {
            if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 4) return;
            cleanup();
            this.capture(ev);
            this.dragStart(id, sx, sy, ev);
        };
        const cleanup = (): void => { this.doc?.removeEventListener('pointermove', move); this.doc?.removeEventListener('pointerup', cleanup); this.doc?.removeEventListener('pointercancel', cleanup); };
        this.doc.addEventListener('pointermove', move);
        this.doc.addEventListener('pointerup', cleanup); this.doc.addEventListener('pointercancel', cleanup);
    }

    /**
     * Keep a drag's pointer on the document element: redraws replace the element a touch started on, and a
     * touch pointer stays with that element, so the rest of the drag would be lost.
     */
    private capture(e: PointerEvent): void {
        try { this.doc?.documentElement.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    }

    /**
     * A selection box from where the pointer went down: on release, the layers fully inside it are selected (a frame
     * that fits whole is selected rather than its contents); Shift adds them to the selection. Without moving, it is a
     * click: the page (or nothing) is selected.
     */
    private marquee(e: PointerEvent, hitId: string | null): void {
        const doc = this.doc as Document;
        const sx = e.clientX, sy = e.clientY;
        const before = e.shiftKey ? this.store.selection.filter((x) => x !== 'root') : [];
        let moved = false;
        const box = (ev: PointerEvent): Rect => ({ x: Math.min(sx, ev.clientX), y: Math.min(sy, ev.clientY), w: Math.abs(ev.clientX - sx), h: Math.abs(ev.clientY - sy) });
        const move = (ev: PointerEvent): void => {
            if (!moved && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 4) return;
            moved = true;
            const r = box(ev);
            this.overlayExtras = `<div class="ov-marquee" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px"></div>`;
            this.drawOverlay();
        };
        const up = (ev: PointerEvent): void => {
            doc.removeEventListener('pointermove', move);
            doc.removeEventListener('pointerup', up);
            doc.removeEventListener('pointercancel', up);
            this.overlayExtras = '';
            if (!moved) { if (!e.shiftKey) this.store.select(hitId ? [hitId] : []); else this.drawOverlay(); return; }
            const m = box(ev);
            const inside = (r: Rect): boolean => r.x >= m.x && r.y >= m.y && r.x + r.w <= m.x + m.w && r.y + r.h <= m.y + m.h;
            const found: string[] = [];
            const visit = (n: DNode): void => {
                for (const c of n.children || []) {
                    if (c.locked) continue;
                    const r = this.rect(c.id);
                    if (r && inside(r)) found.push(c.id);
                    else if (c.type === 'frame') visit(c);
                }
            };
            visit(this.store.root);
            this.store.select([...before, ...found.filter((x) => !before.includes(x))]);
        };
        if (e.pointerType !== 'touch') this.capture(e);
        doc.addEventListener('pointermove', move);
        doc.addEventListener('pointerup', up);
        doc.addEventListener('pointercancel', up);
    }

    private drawing = false;

    /** The next drag on the canvas draws a frame (Esc cancels). */
    startDraw(): void {
        this.drawing = true;
        if (this.doc) this.doc.documentElement.style.cursor = 'crosshair';
        this.hooks.drawMode(true);
        this.focus();
    }

    cancelDraw(): void {
        if (!this.drawing) return;
        this.drawing = false;
        if (this.doc) this.doc.documentElement.style.cursor = '';
        this.overlayExtras = '';
        this.drawOverlay();
        this.hooks.drawMode(false);
    }

    get isDrawing(): boolean { return this.drawing; }

    private drawFrame(e: PointerEvent): void {
        const doc = this.doc as Document;
        const sx = e.clientX, sy = e.clientY;
        const box = (ev: PointerEvent): Rect => ({ x: Math.min(sx, ev.clientX), y: Math.min(sy, ev.clientY), w: Math.abs(ev.clientX - sx), h: Math.abs(ev.clientY - sy) });
        const target = this.dropTarget(sx, sy, null);
        const move = (ev: PointerEvent): void => {
            const r = box(ev);
            this.overlayExtras = (target ? `<div class="ov-box ov-target" style="left:${target.frame.x}px;top:${target.frame.y}px;width:${target.frame.w}px;height:${target.frame.h}px"></div>` : '')
                + `<div class="ov-draw" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px"></div>`;
            this.drawOverlay();
        };
        const up = (ev: PointerEvent): void => {
            doc.removeEventListener('pointermove', move);
            doc.removeEventListener('pointerup', up);
            doc.removeEventListener('pointercancel', up);
            const r = box(ev);
            this.cancelDraw();
            if (!target || ev.type === 'pointercancel') return;
            const click = r.w < 8 && r.h < 8;
            this.hooks.drawn(target.parent, target.index, target.at ? { x: r.x - target.frame.x, y: r.y - target.frame.y } : null,
                click ? 0 : Math.round(r.w), click ? 0 : Math.round(r.h), target.frame.w);
        };
        this.capture(e);
        doc.addEventListener('pointermove', move);
        doc.addEventListener('pointerup', up);
        doc.addEventListener('pointercancel', up);
    }

    private dblClick(e: MouseEvent): void {
        const id = this.hit(e.target as Element);
        if (!id) return;
        const n = this.store.node(id);
        if (!n) return;
        if (n.type === 'text' || n.type === 'button') this.startEdit(id);
        else if (n.type === 'image') this.hooks.imageDblClick(id);
    }

    /* --------------------------------------------------------- text editing */

    /**
     * Edit a text or button in place. Texts are rich: Ctrl+B, Ctrl+I, Ctrl+K and a small toolbar above the
     * text add bold, italic and links, kept as marks (see readRich). Buttons stay plain text.
     */
    startEdit(id: string): void {
        const el = this.stage?.querySelector<HTMLElement>(`[data-pd="${id}"]`);
        const n = this.store.node(id);
        if (!el || !n || (n.type !== 'text' && n.type !== 'button')) return;
        const rich = n.type === 'text';
        this.store.select([id]);
        this.editing = id;
        if (rich) el.contentEditable = 'true';
        else {
            try { el.contentEditable = 'plaintext-only'; } catch { el.contentEditable = 'true'; }
            if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
        }
        const doc = this.doc as Document;
        el.focus();
        const range = doc.createRange();
        range.selectNodeContents(el);
        const sel = doc.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        this.drawOverlay();
        const bar = rich ? this.showTextBar(el, !!n.href) : null;
        const key = (ev: KeyboardEvent): void => {
            const mod = ev.ctrlKey || ev.metaKey;
            if (ev.key === 'Escape' || (ev.key === 'Enter' && mod)) { ev.preventDefault(); this.endEdit(true); return; }
            if (!rich) return;
            const k = ev.key.toLowerCase();
            if (mod && k === 'b') { ev.preventDefault(); void this.format('bold'); }
            else if (mod && k === 'i') { ev.preventDefault(); void this.format('italic'); }
            else if (mod && k === 'k' && !n.href) { ev.preventDefault(); void this.format('link'); }
            else if (mod && k === 'u') ev.preventDefault(); // underline is a style of the whole layer
            else if (ev.key === 'Enter') { ev.preventDefault(); doc.execCommand('insertLineBreak'); }
        };
        // Pasted text arrives without its formatting.
        const paste = (ev: ClipboardEvent): void => {
            ev.preventDefault();
            doc.execCommand('insertText', false, ev.clipboardData?.getData('text/plain') ?? '');
        };
        const blur = (): void => { if (!this.holdEdit) this.endEdit(true); };
        el.addEventListener('keydown', key);
        el.addEventListener('paste', paste);
        el.addEventListener('blur', blur);
        this.endEditCleanup = () => {
            el.removeEventListener('keydown', key);
            el.removeEventListener('paste', paste);
            el.removeEventListener('blur', blur);
            el.removeAttribute('contenteditable');
            bar?.remove();
        };
    }
    private endEditCleanup: (() => void) | null = null;
    /** True while the link dialog is open, so the text being edited keeps its edit. */
    private holdEdit = false;

    /**
     * Bold, italic, link or unlink on the selected part of the text being edited. Done on the text and its
     * marks (not with the browser's editing commands, which differ between browsers and treat a heading's
     * own boldness as formatting), then the element is drawn again and the selection put back.
     */
    private async format(what: 'bold' | 'italic' | 'link' | 'unlink'): Promise<void> {
        const doc = this.doc as Document;
        const id = this.editing;
        const el = id ? this.stage?.querySelector<HTMLElement>(`[data-pd="${id}"]`) : null;
        const n = id ? this.store.node(id) : null;
        const sel = doc.getSelection();
        if (!el || !n || !sel || sel.rangeCount === 0) return;
        const linked = !!n.href;
        const lin = linearize(el, linked);
        const r = sel.getRangeAt(0);
        let s = lin.posOf(r.startContainer, r.startOffset), e = lin.posOf(r.endContainer, r.endOffset);
        if (s > e) [s, e] = [e, s];
        const st = lin.states;
        if (what === 'bold' || what === 'italic') {
            if (s === e) return;
            const k = what === 'bold' ? 'b' : 'i';
            const on = !st.slice(s, e).every((x) => x[k]);
            for (let i = s; i < e; i++) st[i] = { ...st[i], [k]: on };
        } else if (what === 'unlink') {
            if (s === e) { // the whole link around the caret
                const h = st[s]?.href ?? st[s - 1]?.href;
                if (!h) return;
                while (s > 0 && st[s - 1].href === h) s--;
                while (e < st.length && st[e].href === h) e++;
            }
            for (let i = s; i < e; i++) st[i] = { ...st[i], href: null };
        } else {
            if (s === e || linked) return;
            this.holdEdit = true;
            let href: string | null = null;
            try { href = await this.hooks.askLink(st[s]?.href ?? ''); } finally { this.holdEdit = false; }
            if (this.editing !== id) return;
            el.focus();
            if (!href) { this.restore(el, s, e); return; }
            for (let i = s; i < e; i++) st[i] = { ...st[i], href };
        }
        el.innerHTML = richHtml(lin.chars.join(''), marksOf(st), !linked) || '<br>';
        this.restore(el, s, e);
    }

    /** Select characters [s, e) of an edited text again after it was redrawn. */
    private restore(el: HTMLElement, s: number, e: number): void {
        const doc = this.doc as Document;
        const range = doc.createRange();
        const at = (pos: number, end: boolean): void => {
            const p = linearize(el, false).find(pos);
            if (end) range.setEnd(p.node, p.offset); else range.setStart(p.node, p.offset);
        };
        at(s, false);
        at(e, true);
        const sel = doc.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
    }

    /** The formatting toolbar, above the text being edited (in the dashboard, outside the canvas). */
    private showTextBar(el: HTMLElement, linked: boolean): HTMLElement {
        const bar = document.createElement('div');
        bar.className = 'dz-textbar';
        bar.setAttribute('role', 'toolbar');
        bar.setAttribute('aria-label', 'Text formatting');
        const btn = (cmd: string, ic: string, label: string): string => `<button type="button" data-fmt="${cmd}" title="${label}" aria-label="${label}">${this.hooks.icon(ic)}</button>`;
        bar.innerHTML = btn('bold', 'bold', 'Bold (Ctrl+B)') + btn('italic', 'italic', 'Italic (Ctrl+I)')
            + (linked ? '' : btn('link', 'link', 'Link (Ctrl+K)') + btn('unlink', 'unlink', 'Remove link'));
        // Keep the focus (and the selection) in the text.
        bar.addEventListener('mousedown', (e) => e.preventDefault());
        bar.addEventListener('click', (e) => {
            const b = (e.target as Element).closest<HTMLElement>('[data-fmt]');
            if (b) void this.format(b.dataset.fmt as 'bold' | 'italic' | 'link' | 'unlink');
        });
        this.el.appendChild(bar);
        const place = (): void => {
            const f = this.iframe.getBoundingClientRect(), r = el.getBoundingClientRect(), host = this.el.getBoundingClientRect();
            const top = f.top + r.top * this.zoom - host.top + this.el.scrollTop - bar.offsetHeight - 8;
            bar.style.left = Math.max(this.el.scrollLeft + 4, f.left + r.left * this.zoom - host.left + this.el.scrollLeft) + 'px';
            bar.style.top = Math.max(this.el.scrollTop + 4, top) + 'px';
        };
        place();
        return bar;
    }

    endEdit(save: boolean): void {
        const id = this.editing;
        if (!id) return;
        const el = this.stage?.querySelector<HTMLElement>(`[data-pd="${id}"]`);
        const n = this.store.node(id);
        const rich = n?.type === 'text' && el ? readRich(el, !!n.href) : null;
        const text = rich ? rich.text : (el?.innerText ?? '').replace(/\n$/, '');
        this.endEditCleanup?.();
        this.endEditCleanup = null;
        this.editing = null;
        const marksChanged = rich !== null && JSON.stringify(rich.marks) !== JSON.stringify(n?.marks ?? []);
        if (save && n && (n.text !== text || marksChanged)) {
            this.store.change((d) => {
                const x = find(d.root, id);
                if (!x) return;
                x.text = text;
                if (rich) { if (rich.marks.length) x.marks = rich.marks; else delete x.marks; }
            });
        } else { this.lastHtml = ''; this.render(); }
    }

    get isEditing(): boolean { return this.editing !== null; }

    /** Where the page is on screen (for the rulers). */
    frameRect(): DOMRect { return this.iframe.getBoundingClientRect(); }

    /** The box around the selected layers, in design pixels (null when nothing is selected). */
    selectionBox(): Rect | null {
        const rs = this.store.selection.map((id) => this.rect(id)).filter((r): r is Rect => !!r);
        if (!rs.length) return null;
        const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
        return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
    }

    /* ------------------------------------------------------------- dragging */

    private dragStart(id: string, sx: number, sy: number, ev: PointerEvent): void {
        const n = this.store.node(id);
        if (!n || n.locked || !this.doc) return;
        const bp = this.store.bp;
        const pl = this.parentEff(id);
        if (pl === 'free') this.freeMove(id, sx, sy, ev);
        else this.reorder(id, ev, null);
        void bp;
    }

    /** The layers that move with a dragged one: the selected layers sharing its frame (or just itself), in tree order. */
    private group(id: string): string[] {
        const sel = this.store.selection;
        if (sel.length < 2 || !sel.includes(id)) return [id];
        const parent = parentOf(this.store.root, id);
        const kids = (parent?.children || []).map((c) => c.id);
        const g = kids.filter((k) => sel.includes(k) && !this.store.node(k)?.locked);
        return g.length === sel.filter((x) => x !== 'root').length ? g : [id];
    }

    private parentEff(id: string): string {
        const p = parentOf(this.store.root, id);
        return p ? effLayout(mergedStyle(p, this.store.bp), this.store.bp) : '';
    }

    /** Move inside a free frame, snapping to the frame and the other layers; leaving the frame switches to reorder. */
    private freeMove(id: string, sx: number, sy: number, first: PointerEvent): void {
        const doc = this.doc as Document;
        const bp = this.store.bp;
        const n = this.store.node(id) as DNode;
        const parent = parentOf(this.store.root, id) as DNode;
        const pr = this.rect(parent.id) as Rect;
        const me = this.rect(id) as Rect;
        const s0 = mergedStyle(n, bp);
        const x0 = s0.x ?? 0, y0 = s0.y ?? 0;
        const group = this.group(id);
        const start = new Map(group.map((g) => { const st = mergedStyle(this.store.node(g) as DNode, bp); return [g, { x: st.x ?? 0, y: st.y ?? 0 }]; }));
        const others = (parent.children || []).filter((c) => !group.includes(c.id)).map((c) => this.rect(c.id)).filter((r): r is Rect => !!r)
            .map((r) => ({ x: r.x - pr.x, y: r.y - pr.y, w: r.w, h: r.h }));
        const xs = [0, pr.w / 2, pr.w, ...others.flatMap((o) => [o.x, o.x + o.w / 2, o.x + o.w])];
        const ys = [0, pr.h / 2, pr.h, ...others.flatMap((o) => [o.y, o.y + o.h / 2, o.y + o.h])];
        const tol = 6 / this.zoom;
        this.store.begin();
        doc.documentElement.style.cursor = 'grabbing';
        let switched = false;
        const move = (ev: PointerEvent): void => {
            if (switched) return;
            let dx = ev.clientX - sx, dy = ev.clientY - sy;
            if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
            // Dragged well outside the frame: move it to another frame instead.
            if (ev.clientX < pr.x - 24 || ev.clientX > pr.x + pr.w + 24 || ev.clientY < pr.y - 24 || ev.clientY > pr.y + pr.h + 24) {
                switched = true;
                this.store.cancel();
                up(true);
                this.reorder(id, ev, { sx, sy });
                return;
            }
            let x = x0 + dx, y = y0 + dy;
            const guides: string[] = [];
            if (!ev.altKey) {
                const sxs = [x, x + me.w / 2, x + me.w];
                const sys = [y, y + me.h / 2, y + me.h];
                const bx = best(sxs, xs, tol), by = best(sys, ys, tol);
                if (bx) { x += bx.delta; guides.push(`<div class="ov-guide" style="left:${pr.x + bx.line}px;top:${pr.y}px;width:calc(1px*var(--inv));height:${pr.h}px"></div>`); }
                if (by) { y += by.delta; guides.push(`<div class="ov-guide" style="left:${pr.x}px;top:${pr.y + by.line}px;height:calc(1px*var(--inv));width:${pr.w}px"></div>`); }
            }
            this.overlayExtras = guides.join('');
            const ddx = Math.round(x) - x0, ddy = Math.round(y) - y0;
            this.store.preview((d) => {
                for (const g of group) {
                    const x2 = find(d.root, g);
                    const p = start.get(g);
                    if (x2 && p) setStyle(x2, bp, { x: p.x + ddx, y: p.y + ddy });
                }
            });
        };
        const up = (skipCommit = false): void => {
            doc.removeEventListener('pointermove', move);
            doc.removeEventListener('pointerup', onUp); doc.removeEventListener('pointercancel', onUp);
            doc.documentElement.style.cursor = '';
            this.overlayExtras = '';
            if (!skipCommit) this.store.commit();
            this.drawOverlay();
        };
        const onUp = (): void => up();
        doc.addEventListener('pointermove', move);
        doc.addEventListener('pointerup', onUp); doc.addEventListener('pointercancel', onUp);
        move(first);
    }

    /** Drag to another place in a column/row/grid, or into another frame. */
    private reorder(id: string, first: PointerEvent, grab: { sx: number; sy: number } | null): void {
        const doc = this.doc as Document;
        const el = this.stage?.querySelector<HTMLElement>(`[data-pd="${id}"]`);
        const me = this.rect(id);
        if (!el || !me) return;
        const group = this.group(id);
        const els = group.map((g) => this.stage?.querySelector<HTMLElement>(`[data-pd="${g}"]`)).filter((x): x is HTMLElement => !!x);
        const offX = (grab ? grab.sx : first.clientX) - me.x, offY = (grab ? grab.sy : first.clientY) - me.y;
        els.forEach((x) => x.classList.add('pd-dragging'));
        doc.documentElement.style.cursor = 'grabbing';
        let target: DropTarget | null = null;
        const move = (ev: PointerEvent): void => {
            target = this.dropTarget(ev.clientX, ev.clientY, id, { x: offX, y: offY });
            this.showDrop(target);
        };
        const up = (): void => {
            doc.removeEventListener('pointermove', move);
            doc.removeEventListener('pointerup', up); doc.removeEventListener('pointercancel', up);
            doc.documentElement.style.cursor = '';
            els.forEach((x) => x.classList.remove('pd-dragging'));
            this.overlayExtras = '';
            const t = target;
            if (!t || group.some((g) => g !== id && contains(this.store.node(g) as DNode, t.parent))) { this.drawOverlay(); return; }
            const bp = this.store.bp;
            this.store.change((d) => {
                const np = find(d.root, t.parent);
                if (!np) return;
                // Positions in the new frame: the dragged layer where it was dropped, the others kept around it.
                const s0 = mergedStyle(find(d.root, id) as DNode, bp);
                const ref = { x: s0.x ?? 0, y: s0.y ?? 0 };
                let index = t.index;
                const moved: DNode[] = [];
                for (const g of group) {
                    const oldParent = parentOf(d.root, g);
                    const oldIndex = oldParent?.children?.findIndex((c) => c.id === g) ?? -1;
                    if (oldParent?.id === np.id && oldIndex >= 0 && oldIndex < index) index--;
                    const node = removeNode(d.root, g);
                    if (node) moved.push(node);
                }
                moved.forEach((node, i) => {
                    if (t.at) {
                        const st = mergedStyle(node, bp);
                        setStyle(node, bp, { x: Math.round(t.at.x + (st.x ?? 0) - ref.x), y: Math.round(t.at.y + (st.y ?? 0) - ref.y) });
                    }
                    insertNode(np, node, index < 0 ? -1 : index + i);
                });
            });
        };
        doc.addEventListener('pointermove', move);
        doc.addEventListener('pointerup', up); doc.addEventListener('pointercancel', up);
        move(first);
    }

    /**
     * Where a drop at (x, y) lands: the deepest frame under the point (not the dragged layer or inside it),
     * and an index among its children, or a position when the frame is free.
     */
    private dropTarget(x: number, y: number, dragged: string | null, grab: { x: number; y: number } = { x: 0, y: 0 }): DropTarget | null {
        const doc = this.doc as Document;
        const root = this.store.root;
        let frameId: string | null = null;
        for (const el of doc.elementsFromPoint(x, y)) {
            const hit = (el as HTMLElement).closest?.('[data-pd]') as HTMLElement | null;
            if (!hit) continue;
            let cand: HTMLElement | null = hit;
            while (cand) {
                const id = cand.dataset.pd as string;
                const n = find(root, id);
                if (n && n.type === 'frame' && !n.locked && !(dragged && contains(find(root, dragged) as DNode, id))) { frameId = id; break; }
                cand = cand.parentElement?.closest<HTMLElement>('[data-pd]') ?? null;
            }
            if (frameId) break;
        }
        frameId = frameId || 'root';
        const frame = find(root, frameId) as DNode;
        const fr = this.rect(frameId);
        if (!fr) return null;
        const bp = this.store.bp;
        const eff = effLayout(mergedStyle(frame, bp), bp);
        if (eff === 'free') {
            return { parent: frameId, index: -1, at: { x: x - fr.x - grab.x, y: y - fr.y - grab.y }, line: null, frame: fr };
        }
        const kids = (frame.children || []).filter((c) => c.id !== dragged).map((c) => ({ id: c.id, r: this.rect(c.id) })).filter((k): k is { id: string; r: Rect } => !!k.r);
        const row = eff === 'row';
        let index = kids.length;
        for (let i = 0; i < kids.length; i++) {
            const r = kids[i].r;
            const before = eff === 'grid'
                ? (y < r.y + r.h && (y < r.y || x < r.x + r.w / 2))
                : row ? x < r.x + r.w / 2 : y < r.y + r.h / 2;
            if (before) { index = i; break; }
        }
        // Index among all children (the dragged one included), for insertNode.
        const all = frame.children || [];
        const realIndex = index < kids.length ? all.findIndex((c) => c.id === kids[index].id) : all.length;
        let line: Rect;
        const t = 2 / this.zoom;
        if (row || eff === 'grid') {
            const ref = kids[index]?.r ?? kids[kids.length - 1]?.r;
            const lx = kids[index] ? ref!.x - t * 2 : ref ? ref.x + ref.w + t : fr.x + 8;
            line = { x: lx, y: ref ? ref.y : fr.y + 8, w: t, h: ref ? ref.h : Math.max(24, fr.h - 16) };
        } else {
            const ref = kids[index]?.r ?? kids[kids.length - 1]?.r;
            const ly = kids[index] ? ref!.y - t * 2 : ref ? ref.y + ref.h + t : fr.y + 8;
            line = { x: ref ? ref.x : fr.x + 8, y: ly, w: ref ? ref.w : Math.max(24, fr.w - 16), h: t };
        }
        return { parent: frameId, index: realIndex, at: null, line, frame: fr };
    }

    private showDrop(t: DropTarget | null): void {
        if (!t) { this.overlayExtras = ''; this.drawOverlay(); return; }
        let html = box(t.frame, 'ov-target');
        if (t.line) html += `<div class="ov-line" style="left:${t.line.x}px;top:${t.line.y}px;width:${t.line.w}px;height:${t.line.h}px"></div>`;
        this.overlayExtras = html;
        this.drawOverlay();
    }

    /* -------------------------------------------------------------- resizing */

    private resizeStart(e: PointerEvent, dir: string): void {
        const doc = this.doc as Document;
        const id = this.store.selection[0];
        const n = id ? this.store.node(id) : null;
        const r0 = id ? this.rect(id) : null;
        if (!n || !r0 || n.locked) return;
        const bp = this.store.bp;
        const free = this.parentEff(id) === 'free';
        const s0 = mergedStyle(n, bp);
        const x0 = s0.x ?? 0, y0 = s0.y ?? 0;
        const sx = e.clientX, sy = e.clientY;
        const ratio = r0.w / Math.max(1, r0.h);
        const changeW = dir.includes('e') || dir.includes('w');
        const changeH = dir.includes('n') || dir.includes('s');
        this.store.begin();
        doc.documentElement.style.cursor = CURSORS[dir];
        const move = (ev: PointerEvent): void => {
            const dx = ev.clientX - sx, dy = ev.clientY - sy;
            let w = r0.w + (dir.includes('e') ? dx : dir.includes('w') ? -dx : 0);
            let h = r0.h + (dir.includes('s') ? dy : dir.includes('n') ? -dy : 0);
            if (ev.shiftKey && changeW && changeH) { if (Math.abs(dx) > Math.abs(dy)) h = w / ratio; else w = h * ratio; }
            w = Math.max(8, Math.round(w));
            h = Math.max(4, Math.round(h));
            const patch: Record<string, number> = {};
            if (changeW) patch.w = w;
            if (changeH) patch.h = h;
            if (free && dir.includes('w')) patch.x = Math.round(x0 + (r0.w - w));
            if (free && dir.includes('n')) patch.y = Math.round(y0 + (r0.h - h));
            this.store.preview((d) => { const x = find(d.root, id); if (x) setStyle(x, bp, patch); });
        };
        const up = (): void => {
            doc.removeEventListener('pointermove', move);
            doc.removeEventListener('pointerup', up); doc.removeEventListener('pointercancel', up);
            doc.documentElement.style.cursor = '';
            this.store.commit();
        };
        doc.addEventListener('pointermove', move);
        doc.addEventListener('pointerup', up); doc.addEventListener('pointercancel', up);
    }

    /* ----------------------------------------------------------------- panning */

    private panStart(e: PointerEvent, fromFrame = false): void {
        const isPan = fromFrame || e.button === 1 || (e.button === 0 && (e.target === this.el || e.target === this.sizer));
        if (!isPan) return;
        if (!fromFrame && e.button === 0 && !(e.target === this.el || e.target === this.sizer)) return;
        e.preventDefault();
        if (!fromFrame && e.button === 0) { this.store.select([]); }
        if (!fromFrame && e.button === 0 && !this.spaceDown) return;
        this.panning = true;
        const target = (fromFrame ? this.doc : document) as Document;
        const scale = fromFrame ? this.zoom : 1;
        let lx = e.clientX, ly = e.clientY;
        const move = (ev: PointerEvent): void => {
            this.el.scrollLeft -= (ev.clientX - lx) * scale;
            this.el.scrollTop -= (ev.clientY - ly) * scale;
            lx = ev.clientX; ly = ev.clientY;
        };
        const up = (): void => { this.panning = false; target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); };
        target.addEventListener('pointermove', move);
        target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up);
    }

    /** Scroll so a layer is in view. */
    reveal(id: string): void {
        const r = this.rect(id);
        if (!r) return;
        const top = r.y * this.zoom + 32, bottom = (r.y + r.h) * this.zoom + 32;
        if (top < this.el.scrollTop || bottom > this.el.scrollTop + this.el.clientHeight) this.el.scrollTop = Math.max(0, top - 80);
    }

    /** Focus the canvas so keyboard shortcuts work. */
    focus(): void { (this.iframe.contentWindow as Window | null)?.focus(); }

    destroy(): void { this.ro?.disconnect(); this.el.remove(); }
}

interface DropTarget { parent: string; index: number; at: { x: number; y: number } | null; line: Rect | null; frame: Rect }

function box(r: Rect, cls: string): string {
    return `<div class="ov-box ${cls}" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px"></div>`;
}
function best(points: number[], lines: number[], tol: number): { delta: number; line: number } | null {
    let out: { delta: number; line: number } | null = null;
    for (const p of points) for (const l of lines) {
        const d = l - p;
        if (Math.abs(d) <= tol && (!out || Math.abs(d) < Math.abs(out.delta))) out = { delta: d, line: l };
    }
    return out;
}
function pathLocked(root: DNode, id: string): boolean {
    let locked = false;
    const visit = (n: DNode, inLocked: boolean): boolean => {
        if (n.id === id) { locked = inLocked; return true; }
        return (n.children || []).some((c) => visit(c, inLocked || !!n.locked));
    };
    visit(root, false);
    return locked;
}
function tagLabel(n: DNode): string {
    return n.name || (n.type === 'text' ? (n.tag && n.tag !== 'p' ? n.tag.toUpperCase() : 'Text') : n.type[0].toUpperCase() + n.type.slice(1));
}
function escTag(s: string): string { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string)); }

interface CharState { b: boolean; i: boolean; href: string | null }

/**
 * An edited text element as characters (code points) with their formatting: bold (b, strong, or a bold font
 * weight), italic (i, em), links (a, unless the whole text is a link), line breaks (br and new blocks). Also maps
 * DOM positions to character positions and back.
 */
function linearize(el: HTMLElement, linked: boolean): {
    chars: string[]; states: CharState[]; posOf(node: Node, offset: number): number; find(pos: number): { node: Node; offset: number };
} {
    const chars: string[] = [];
    const states: CharState[] = [];
    const spans = new Map<Node, [number, number]>();
    const texts: { node: Text; start: number }[] = [];
    const plain: CharState = { b: false, i: false, href: null };
    const walk = (node: Node, st: CharState): void => {
        const start = chars.length;
        if (node.nodeType === 3) {
            texts.push({ node: node as Text, start });
            for (const ch of Array.from((node as Text).data)) { chars.push(ch === '\u00a0' ? ' ' : ch); states.push(st); }
        } else if (node.nodeType === 1) {
            const e = node as HTMLElement;
            const tag = e.tagName.toLowerCase();
            if (tag === 'br') {
                // The placeholder at the end of a block is not a line of its own.
                if (e.nextSibling || e.parentElement === el) { chars.push('\n'); states.push(plain); }
            } else {
                if ((tag === 'div' || tag === 'p' || tag === 'li') && e !== el && chars.length && chars[chars.length - 1] !== '\n') { chars.push('\n'); states.push(plain); }
                const w = e.style.fontWeight;
                const next: CharState = {
                    b: st.b || tag === 'b' || tag === 'strong' || w === 'bold' || Number(w) >= 600,
                    i: st.i || tag === 'i' || tag === 'em' || e.style.fontStyle === 'italic',
                    href: !linked && tag === 'a' && e.getAttribute('href') && !e.classList.contains('pd-a') ? e.getAttribute('href') : st.href,
                };
                e.childNodes.forEach((c) => walk(c, next));
            }
        }
        spans.set(node, [start, chars.length]);
    };
    walk(el, plain);
    const posOf = (node: Node, offset: number): number => {
        if (node.nodeType === 3) {
            const span = spans.get(node);
            return span ? span[0] + Array.from((node as Text).data.slice(0, offset)).length : 0;
        }
        const kids = node.childNodes;
        if (offset < kids.length) return spans.get(kids[offset])?.[0] ?? 0;
        return spans.get(node)?.[1] ?? chars.length;
    };
    const find = (pos: number): { node: Node; offset: number } => {
        for (const t of texts) {
            const len = Array.from(t.node.data).length;
            if (pos <= t.start + len) return { node: t.node, offset: Array.from(t.node.data).slice(0, Math.max(0, pos - t.start)).join('').length };
        }
        const last = texts[texts.length - 1];
        return last ? { node: last.node, offset: last.node.data.length } : { node: el, offset: el.childNodes.length };
    };
    return { chars, states, posOf, find };
}

/** Marks from per-character formatting: one mark per run of bold, of italic and of each link. */
function marksOf(states: CharState[]): Mark[] {
    const marks: Mark[] = [];
    const runs = (has: (i: number) => unknown, make: (s: number, e: number, v: unknown) => Mark): void => {
        let start = -1;
        for (let i = 0; i <= states.length; i++) {
            const v = i < states.length ? has(i) : null;
            if (start >= 0 && v !== has(start)) { marks.push(make(start, i, has(start))); start = -1; }
            if (start < 0 && v) start = i;
        }
    };
    runs((i) => states[i].b, (s, e) => ({ s, e, b: true }));
    runs((i) => states[i].i, (s, e) => ({ s, e, i: true }));
    runs((i) => states[i].href, (s, e, v) => ({ s, e, href: v as string }));
    return marks.sort((a, b) => a.s - b.s);
}

/** The text and formatting of an edited text element, for saving. */
export function readRich(el: HTMLElement, linked: boolean): { text: string; marks: Mark[] } {
    const { chars, states } = linearize(el, linked);
    while (chars.length && chars[chars.length - 1] === '\n') { chars.pop(); states.pop(); }
    return { text: chars.join(''), marks: marksOf(states) };
}
