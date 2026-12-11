/*
 * Page designer: the design format and its renderer (no DOM, so tests can run it in Node).
 *
 * This is the TypeScript twin of engines/php/src/Services/Design/DesignRenderer.php and must
 * produce byte-identical output for the same design (tests/design-parity-test.ts). Rules:
 * shared/contract/DESIGN.md. In editor mode, elements also carry data-pd="<id>" and videos are
 * placeholders, so the canvas can select them.
 */
import { DESIGN_ICONS } from './icon-set.js';
import { DESIGN_FONTS } from './font-set.js';

export type NodeType = 'frame' | 'text' | 'image' | 'button' | 'video' | 'divider' | 'spacer' | 'html' | 'icon' | 'form' | 'component';
export type Size = 'fill' | 'hug' | number;
export type Breakpoint = 'desktop' | 'tablet' | 'phone';

export interface Style {
    layout?: 'col' | 'row' | 'grid' | 'free';
    gap?: number;
    padding?: [number, number, number, number];
    ax?: 'start' | 'center' | 'end';
    ay?: 'start' | 'center' | 'end';
    spread?: boolean;
    wrap?: boolean;
    columns?: number;
    stack?: 'never' | 'tablet' | 'phone';
    clip?: boolean;
    w?: Size;
    h?: Size;
    minW?: number; maxW?: number; minH?: number; maxH?: number;
    x?: number; y?: number;
    bg?: string;
    bgImage?: string;
    bgFit?: 'cover' | 'contain';
    radius?: number;
    borderW?: number;
    borderC?: string;
    shadow?: 'none' | 'sm' | 'md' | 'lg';
    opacity?: number;
    color?: string;
    /** Forms: the send button's colour. */
    accent?: string;
    /** A system stack, or a bundled font's id (shared/contract/design-fonts.json). */
    font?: string;
    size?: number;
    weight?: number;
    lh?: number;
    ls?: number;
    align?: 'left' | 'center' | 'right' | 'justify';
    italic?: boolean;
    upper?: boolean;
    underline?: boolean;
    fit?: 'cover' | 'contain' | 'fill';
    show?: boolean;
}

export interface Mark { s: number; e: number; b?: boolean; i?: boolean; href?: string }

export type FieldKind = 'text' | 'email' | 'tel' | 'textarea' | 'select' | 'checkbox';
export interface FormField { id: string; kind: FieldKind; label: string; required?: boolean; placeholder?: string; options?: string[] }

export interface DNode {
    id: string;
    type: NodeType;
    name?: string;
    tag?: string;
    text?: string;
    /** Formatting inside a text: ranges [s, e) in characters (code points), bold, italic and/or a link. */
    marks?: Mark[];
    src?: string;
    alt?: string;
    /** Icon layers: a name from the icon set (shared/contract/design-icons.json). */
    icon?: string;
    /** Forms: fields, the send button's label, the message after sending, email the admins. */
    fields?: FormField[];
    /** Linked sections (component layers): the saved section's id. */
    ref?: number;
    /** Set while rendering: a layer shown through a linked section (not selectable on its own). */
    _in?: boolean;
    /** Set while rendering: a linked section whose section is missing. */
    _missing?: boolean;
    submit?: string;
    success?: string;
    notify?: boolean;
    url?: string;
    href?: string;
    newTab?: boolean;
    html?: string;
    bleed?: boolean;
    locked?: boolean;
    open?: boolean;
    style: Style;
    tablet?: Style;
    phone?: Style;
    children?: DNode[];
}

export interface Design { version: 1; root: DNode; /** Library layouts: the page layout they are made for. */ layout?: 'theme' | 'canvas' }

export const BREAKPOINTS: Record<'tablet' | 'phone', number> = { tablet: 1024, phone: 640 };

export const BASE_CSS = '.pd-root{position:relative}'
    + '.pd-root,.pd-root *,.pd-root *::before,.pd-root *::after{box-sizing:border-box}'
    + '.pd-root.pd-root :is(h1,h2,h3,h4,h5,h6,p,figure,hr){margin:0;padding:0}'
    + '.pd-root.pd-root hr{border:0}'
    + '.pd-root.pd-root :is(img,video,iframe){display:block;max-width:100%;margin:0;border:0}'
    + '.pd-root.pd-root .pd-a{color:inherit;text-decoration:none}'
    + '.pd-root.pd-root .pd-link{color:inherit}'
    + '.pd-root.pd-root .pd-i{display:block;width:1em;height:1em}'
    + '.pd-root.pd-root .pd-form{position:relative}'
    + '.pd-root.pd-root .pd-f{display:flex;flex-direction:column;gap:6px}'
    + '.pd-root.pd-root .pd-f label{font-size:.9em;font-weight:600}'
    + '.pd-root.pd-root .pd-f :is(input,textarea,select){font:inherit;width:100%;margin:0;padding:10px 12px;border:1px solid #c9c9c4;border-radius:8px;background:#ffffff;color:#111111}'
    + '.pd-root.pd-root .pd-f textarea{min-height:120px;resize:vertical}'
    + '.pd-root.pd-root .pd-check{flex-direction:row;align-items:center;gap:8px}'
    + '.pd-root.pd-root .pd-check input{width:auto}'
    + '.pd-root.pd-root .pd-check label{font-weight:400}'
    + '.pd-root.pd-root .pd-submit{align-self:flex-start;padding:12px 22px;border:0;border-radius:8px;background:var(--pd-accent,#111111);color:#ffffff;font:inherit;font-weight:600;cursor:pointer}'
    + '.pd-root.pd-root .pd-hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}'
    + '.pd-root.pd-root .pd-msg{display:none;margin:0}'
    + '.pd-root.pd-root .pd-msg:target{display:block}'
    + '.pd-root.pd-root .pd-form:has(.pd-ok:target)>:not(.pd-ok){display:none}'
    + 'body:has(.pd-bleed){overflow-x:clip}';

export const DEFAULTS: Record<NodeType, Style> = {
    frame: { layout: 'col', w: 'fill', h: 'hug', gap: 0, ax: 'start', ay: 'start', stack: 'phone', columns: 3 },
    text: { w: 'fill', h: 'hug' },
    image: { w: 'fill', h: 'hug', fit: 'cover' },
    button: { w: 'hug', h: 'hug', padding: [12, 22, 12, 22], bg: '#111111', color: '#ffffff', radius: 8, weight: 600 },
    video: { w: 'fill', h: 'hug' },
    divider: { w: 'fill', h: 1, bg: '#e4e4e1' },
    spacer: { w: 'fill', h: 40 },
    html: { w: 'fill', h: 'hug' },
    icon: { w: 'hug', h: 'hug', size: 32 },
    form: { w: 'fill', h: 'hug', gap: 16 },
    component: { w: 'fill', h: 'hug' },
};

export const FONTS: Record<'sans' | 'serif' | 'mono', string> = {
    sans: 'ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif',
    serif: 'Georgia,"Iowan Old Style","Times New Roman",serif',
    mono: 'ui-monospace,"SF Mono",Menlo,Consolas,monospace',
};

const SHADOWS: Record<'sm' | 'md' | 'lg', string> = {
    sm: '0 1px 3px rgb(0 0 0 / .12)',
    md: '0 6px 20px -6px rgb(0 0 0 / .25)',
    lg: '0 18px 48px -12px rgb(0 0 0 / .35)',
};

const RESETS: Record<string, string> = {
    display: 'revert', position: 'static', left: 'auto', top: 'auto', order: '0',
    width: 'auto', height: 'auto', 'max-width': 'none', 'min-width': 'auto', 'max-height': 'none',
    'min-height': 'auto', flex: '0 1 auto', 'flex-shrink': '1', 'align-self': 'auto', 'flex-wrap': 'nowrap',
    'flex-direction': 'row', 'justify-content': 'normal', 'align-items': 'normal', gap: 'normal',
    'grid-template-columns': 'none', padding: '0', 'margin-left': '0', 'margin-right': '0',
    'aspect-ratio': 'auto', overflow: 'visible', 'object-fit': 'fill',
};

type Decls = Record<string, string>;
interface ParentCtx { eff: string; stackedFree: boolean; isRoot: boolean; ranks: Record<string, number> }

export interface RenderOptions { layout?: 'theme' | 'canvas'; host?: string; editor?: boolean; /** Saved sections by id, for linked sections. */ components?: Record<number, Design> }

/** One <style> block and the HTML, exactly as the server renders it. */
export function renderDesign(design: Design, opts: RenderOptions = {}): string {
    const r = new Renderer(opts);
    const root = expand(design.root, opts.components || {});
    return '<style>' + r.css(root) + '</style><div class="pd-root"' + (opts.editor ? ' data-pd="root"' : '') + '>' + r.childrenHtml(root) + '</div>';
}

/** Only the CSS (the canvas updates it alone while dragging). */
export function designCss(design: Design, opts: RenderOptions = {}): string {
    return new Renderer(opts).css(expand(design.root, opts.components || {}));
}

/** Only the HTML of the root's children. */
export function designHtml(design: Design, opts: RenderOptions = {}): string {
    return new Renderer(opts).childrenHtml(expand(design.root, opts.components || {}));
}

/**
 * Linked sections drawn in, as DesignRenderer::expand: each component layer becomes a frame (its own id, style and
 * sizes) holding the saved section's layers, their ids prefixed with "<component>-"; loops and missing sections
 * come out empty.
 */
export function expand(node: DNode, components: Record<number, Design>, stack: number[] = [], prefix = '', inner = false): DNode {
    const id = prefix !== '' ? prefix + '-' + node.id : node.id;
    if (node.type === 'component') {
        const ref = node.ref ?? 0;
        const out: DNode = { id, type: 'frame', style: node.style || {} };
        if (node.tablet) out.tablet = node.tablet;
        if (node.phone) out.phone = node.phone;
        const section = components[ref];
        out.children = section && !stack.includes(ref) ? (section.root.children || []).map((c) => expand(c, components, [...stack, ref], id, true)) : [];
        if (inner) out._in = true;
        if (!section) out._missing = true;
        return out;
    }
    const out: DNode = { ...node, id };
    if (inner) out._in = true;
    if (node.children) out.children = node.children.map((c) => expand(c, components, stack, prefix, inner));
    return out;
}

/** The style a node has at a size: defaults, then desktop, then tablet, then phone. */
export function mergedStyle(node: DNode, bp: Breakpoint): Style {
    const s: Style = { ...DEFAULTS[node.type] };
    Object.assign(s, node.style || {});
    if (bp !== 'desktop') Object.assign(s, node.tablet || {});
    if (bp === 'phone') Object.assign(s, node.phone || {});
    return s;
}

/** The layout a frame uses at a size: rows and free frames stack into a column on small screens. */
export function effLayout(s: Style, bp: Breakpoint): string {
    const l = s.layout ?? 'col';
    if (l === 'row' || l === 'free') {
        const stack = s.stack ?? 'phone';
        if ((stack === 'tablet' && bp !== 'desktop') || (stack === 'phone' && bp === 'phone')) return 'col';
    }
    return l;
}

const num = (v: number): string => String(v);
const px = (v: number): string => num(v) + 'px';

export function esc(s: string): string {
    return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}
const textHtml = (s: string): string => esc(s).split('\n').join('<br>');

type MarkState = [string | null, boolean, boolean];

/**
 * Text with its formatting (marks), as DesignRenderer::rich: cut where any mark starts or ends; each piece is bold
 * or italic when a mark covers it, and a link to the last covering mark's address; tags nest as a, strong, em.
 */
export function richHtml(text: string, marks: Mark[] | undefined, links: boolean): string {
    if (!marks || !marks.length) return textHtml(text);
    const chars = Array.from(text);
    const n = chars.length;
    const cutSet = new Set<number>([0, n]);
    for (const m of marks) { cutSet.add(Math.min(n, m.s)); cutSet.add(Math.min(n, m.e)); }
    const cuts = [...cutSet].sort((x, y) => x - y);
    let out = '';
    let cur: MarkState = [null, false, false];
    for (let k = 0; k + 1 < cuts.length; k++) {
        const a = cuts[k], b = cuts[k + 1];
        const st: MarkState = [null, false, false];
        for (const m of marks) {
            if (m.s <= a && m.e >= b) {
                if (links && m.href != null) st[0] = m.href;
                if (m.b) st[1] = true;
                if (m.i) st[2] = true;
            }
        }
        out += switchTags(cur, st) + textHtml(chars.slice(a, b).join(''));
        cur = st;
    }
    return out + switchTags(cur, [null, false, false]);
}

function switchTags(from: MarkState, to: MarkState): string {
    let level = 0;
    while (level < 3 && from[level] === to[level]) level++;
    if (level === 3) return '';
    let html = '';
    for (let l = 2; l >= level; l--) if (from[l] !== null && from[l] !== false) html += ['</a>', '</strong>', '</em>'][l];
    for (let l = level; l < 3; l++) {
        if (to[l] !== null && to[l] !== false) html += l === 0 ? '<a class="pd-link" href="' + esc(to[0] as string) + '">' : ['', '<strong>', '<em>'][l];
    }
    return html;
}

/** Same rules as App\Support\Embed::src. */
export function embedSrc(url: string, host = ''): string | null {
    url = url.trim();
    let m = url.match(/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^ ]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    if (m) return 'https://www.youtube-nocookie.com/embed/' + m[1];
    m = url.match(/^https?:\/\/(?:www\.)?vimeo\.com\/(\d+)/);
    if (m) return 'https://player.vimeo.com/video/' + m[1];
    m = url.match(/^https?:\/\/(?:www\.|m\.)?twitch\.tv\/videos\/(\d+)/);
    if (m) return 'https://player.twitch.tv/?video=' + m[1] + '&parent=' + encodeURIComponent(host || 'localhost');
    m = url.match(/^https?:\/\/(?:www\.|m\.)?twitch\.tv\/([A-Za-z0-9_]{3,25})\/?$/);
    if (m) return 'https://player.twitch.tv/?channel=' + m[1] + '&parent=' + encodeURIComponent(host || 'localhost');
    return null;
}

class Renderer {
    private readonly layout: 'theme' | 'canvas';
    private readonly host: string;
    private readonly editor: boolean;

    constructor(o: RenderOptions) {
        this.layout = o.layout === 'canvas' ? 'canvas' : 'theme';
        this.host = o.host || '';
        this.editor = !!o.editor;
    }

    /* ---------------------------------------------------------------- CSS */

    css(root: DNode): string {
        const maps: Record<Breakpoint, Record<string, Decls>> = { desktop: {}, tablet: {}, phone: {} };
        for (const bp of ['desktop', 'tablet', 'phone'] as Breakpoint[]) this.collect(root, null, bp, maps[bp]);
        let out = fontFaces(root) + BASE_CSS;
        for (const [sel, decls] of Object.entries(maps.desktop)) {
            if (Object.keys(decls).length) out += sel + '{' + declString(decls) + '}';
        }
        let above: Record<string, Decls> = maps.desktop;
        for (const bp of ['tablet', 'phone'] as const) {
            let rules = '';
            const next: Record<string, Decls> = { ...above };
            for (const [sel, decls] of Object.entries(maps[bp])) {
                const diff: Decls = {};
                const prev = above[sel] || {};
                const keys = Object.keys(decls);
                if (keys.length === 1 && decls.display === 'none') {
                    if (prev.display !== 'none') diff.display = 'none';
                    const rest: Decls = {};
                    for (const [p, v] of Object.entries(prev)) if (p !== 'display') rest[p] = v;
                    next[sel] = { display: 'none', ...rest };
                } else {
                    next[sel] = decls;
                    for (const p of Object.keys(prev)) if (!(p in decls)) diff[p] = RESETS[p] ?? 'unset';
                    for (const [p, v] of Object.entries(decls)) if (prev[p] !== v) diff[p] = v;
                }
                if (Object.keys(diff).length) rules += sel + '{' + declString(diff) + '}';
            }
            if (rules !== '') out += '@media (max-width:' + BREAKPOINTS[bp] + 'px){' + rules + '}';
            above = next;
        }
        return out;
    }

    private collect(node: DNode, parent: ParentCtx | null, bp: Breakpoint, maps: Record<string, Decls>): void {
        const isRoot = parent === null;
        const s = mergedStyle(node, bp);
        const own = ownStyle(node, bp);
        const sel = isRoot ? '.pd-root' : `.pd-root .pd-${node.id}.pd-${node.id}`;
        const eff = node.type === 'frame' ? effLayout(s, bp) : '';
        maps[sel] = this.nodeDecls(node, s, own, parent, bp, eff);
        const hidden = s.show === false;
        if (node.type === 'image') {
            maps[sel + '>img'] = hidden ? {} : { width: '100%', height: s.h === 'hug' ? 'auto' : '100%', 'object-fit': String(s.fit ?? 'cover') };
        }
        if (node.type === 'video') {
            maps[sel + '>:is(iframe,video)'] = hidden ? {} : { width: '100%', height: '100%' };
        }
        if (node.type === 'frame') {
            const ranks: Record<string, number> = {};
            const stackedFree = (s.layout ?? 'col') === 'free' && eff !== 'free';
            const kids = node.children || [];
            if (stackedFree) {
                const order = kids.map((c, i) => {
                    const cs = mergedStyle(c, bp);
                    return [cs.y ?? 0, cs.x ?? 0, i, c.id] as [number, number, number, string];
                });
                order.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
                order.forEach((o, rank) => { ranks[o[3]] = rank; });
            }
            const ctx: ParentCtx = { eff, stackedFree, isRoot, ranks };
            for (const c of kids) this.collect(c, ctx, bp, maps);
        }
    }

    private nodeDecls(node: DNode, s: Style, own: Style, parent: ParentCtx | null, bp: Breakpoint, eff: string): Decls {
        if (s.show === false) return { display: 'none' };
        const type = node.type;
        const isRoot = parent === null;
        const pl = parent?.eff ?? '';
        const d: Decls = {};

        if (pl === 'free') {
            d.position = 'absolute';
            d.left = px(s.x ?? 0);
            d.top = px(s.y ?? 0);
        } else if (parent !== null && parent.stackedFree) {
            d.order = String(parent.ranks[node.id] ?? 0);
        }

        if (type === 'frame') {
            if (eff === 'free') {
                if (!('position' in d)) d.position = 'relative';
                d.display = 'block';
            } else if (eff === 'grid') {
                d.display = 'grid';
                d['grid-template-columns'] = 'repeat(' + columnsAt(node, bp) + ',minmax(0,1fr))';
                if ((s.gap ?? 0) > 0) d.gap = px(s.gap as number);
                d['align-items'] = align(String(s.ay), false);
            } else {
                const row = eff === 'row';
                d.display = 'flex';
                d['flex-direction'] = row ? 'row' : 'column';
                if (row && s.wrap) d['flex-wrap'] = 'wrap';
                d['justify-content'] = s.spread ? 'space-between' : align(String(row ? s.ax : s.ay), true);
                d['align-items'] = align(String(row ? s.ay : s.ax), true);
                if ((s.gap ?? 0) > 0) d.gap = px(s.gap as number);
            }
        }
        if (type === 'form') {
            d.display = 'flex';
            d['flex-direction'] = 'column';
            if ((s.gap ?? 0) > 0) d.gap = px(s.gap as number);
        }
        if ((type === 'frame' || type === 'text' || type === 'button' || type === 'form') && s.padding && Math.max(...s.padding) > 0) {
            d.padding = s.padding.map(px).join(' ');
        }

        const w = s.w;
        let h = s.h;
        if (type === 'frame' && (s.layout ?? 'col') === 'free' && eff !== 'free' && !('h' in own)) h = 'hug';
        const bleed = !!node.bleed && this.layout === 'theme' && !!parent?.isRoot;
        if (bleed) {
            d.width = '100vw';
            d['max-width'] = '100vw';
            d['margin-left'] = 'calc(50% - 50vw)';
        } else if (isRoot) {
            d.width = '100%';
        } else if (typeof w === 'number') {
            d.width = px(w);
            if (pl === 'row') d.flex = 'none';
        } else if (w === 'fill') {
            if (pl === 'row') { d.flex = '1 1 0'; d['min-width'] = '0'; }
            else if (pl === 'col') d['align-self'] = 'stretch';
            else if (pl === 'free') d.width = 'calc(100% - ' + px(s.x ?? 0) + ')';
        } else if (pl === 'row') {
            d.flex = 'none';
        }
        if (typeof h === 'number') {
            d.height = px(h);
            if (pl === 'col') d['flex-shrink'] = '0';
        } else if (h === 'fill') {
            if (pl === 'col') { d.flex = '1 1 0'; d['min-height'] = '0'; }
            else if (pl === 'row' || pl === 'grid') d['align-self'] = 'stretch';
            else if (pl === 'free') d.height = 'calc(100% - ' + px(s.y ?? 0) + ')';
            else if (isRoot) d['min-height'] = '100vh';
        } else if (type === 'video') {
            d['aspect-ratio'] = '16/9';
        }
        if (!bleed) {
            if (s.maxW != null) {
                d['max-width'] = px(s.maxW);
                if (isRoot) { d['margin-left'] = 'auto'; d['margin-right'] = 'auto'; }
            } else if (typeof w === 'number') {
                d['max-width'] = '100%';
            }
        }
        if (s.minW != null) d['min-width'] = px(s.minW);
        if (s.minH != null) d['min-height'] = px(s.minH);
        if (s.maxH != null) d['max-height'] = px(s.maxH);

        if (s.bg != null) d['background-color'] = s.bg;
        if (s.bgImage != null) {
            d['background-image'] = 'url("' + s.bgImage + '")';
            d['background-size'] = String(s.bgFit ?? 'cover');
            d['background-position'] = 'center';
            d['background-repeat'] = 'no-repeat';
        }
        if ((s.radius ?? 0) > 0) d['border-radius'] = px(s.radius as number);
        if ((s.borderW ?? 0) > 0) d.border = px(s.borderW as number) + ' solid ' + (s.borderC ?? '#000000');
        if (s.shadow != null && s.shadow !== 'none') d['box-shadow'] = SHADOWS[s.shadow];
        if (s.opacity != null && s.opacity < 1) d.opacity = num(s.opacity);
        if (s.clip || (type === 'image' && (s.radius ?? 0) > 0)) d.overflow = 'hidden';

        if (type === 'text' || type === 'button') {
            if (s.color != null) d.color = s.color;
            if (s.font != null && s.font !== 'inherit') d['font-family'] = fontFamily(s.font);
            if (s.size != null) d['font-size'] = px(s.size);
            if (s.weight != null) d['font-weight'] = String(s.weight);
            if (s.lh != null) d['line-height'] = num(s.lh);
            if (s.ls != null) d['letter-spacing'] = num(s.ls) + 'px';
            if (s.align != null) d['text-align'] = s.align;
            if (s.italic) d['font-style'] = 'italic';
            if (s.upper) d['text-transform'] = 'uppercase';
            if (s.underline) d['text-decoration'] = 'underline';
        }
        if (type === 'form') {
            if (s.color != null) d.color = s.color;
            if (s.accent != null) d['--pd-accent'] = s.accent;
        }
        if (type === 'icon') {
            if (s.color != null) d.color = s.color;
            d['font-size'] = px(s.size as number);
        }
        if (type === 'button') {
            if (!('display' in d)) d.display = 'inline-flex';
            d['align-items'] = 'center';
            d['justify-content'] = 'center';
        }
        return d;
    }

    /* --------------------------------------------------------------- HTML */

    childrenHtml(root: DNode): string {
        return (root.children || []).map((c) => this.html(c, false, true)).join('');
    }

    private html(n: DNode, inLink: boolean, rootChild = false): string {
        const cls = 'pd-' + n.id;
        const data = this.editor && !n._in ? ` data-pd="${n.id}"` : '';
        const link = n.href != null && n.href !== '' && !inLink;
        const a = link ? ' href="' + esc(n.href as string) + '"' + (n.newTab ? ' target="_blank" rel="noopener"' : '') : '';
        switch (n.type) {
            case 'frame': {
                if (this.editor && n._missing) return '<div class="' + cls + ' pd-ph"' + data + '><span>Linked section not found</span></div>';
                const kids = (n.children || []).map((c) => this.html(c, inLink || link)).join('');
                if (link) return '<a class="' + cls + ' pd-a"' + data + a + '>' + kids + '</a>';
                const tag = n.tag || 'div';
                const bleed = rootChild && n.bleed && this.layout === 'theme' ? ' pd-bleed' : '';
                return '<' + tag + ' class="' + cls + bleed + '"' + data + '>' + kids + '</' + tag + '>';
            }
            case 'text': {
                const text = richHtml(n.text || '', n.marks, !link);
                const tag = n.tag || 'p';
                return '<' + tag + ' class="' + cls + '"' + data + '>' + (link ? '<a class="pd-link"' + a + '>' + text + '</a>' : text) + '</' + tag + '>';
            }
            case 'image': {
                if (!n.src) return '<div class="' + cls + '"' + data + '></div>';
                const img = '<img src="' + esc(n.src) + '" alt="' + esc(n.alt || '') + '" loading="lazy" decoding="async">';
                return link ? '<a class="' + cls + ' pd-a"' + data + a + '>' + img + '</a>' : '<figure class="' + cls + '"' + data + '>' + img + '</figure>';
            }
            case 'button': {
                const label = textHtml(n.text || '');
                return link ? '<a class="' + cls + ' pd-a"' + data + a + '>' + label + '</a>' : '<span class="' + cls + '"' + data + '>' + label + '</span>';
            }
            case 'video': {
                const url = n.url || '';
                if (this.editor) return '<div class="' + cls + ' pd-ph"' + data + '><span>' + (url ? 'Video' : 'Video: add a link') + '</span></div>';
                if (url !== '' && /\.(mp4|webm|ogv|mov|m4v)(\?.*)?$/i.test(url)) {
                    return '<div class="' + cls + '"><video src="' + esc(url) + '" controls preload="metadata" playsinline></video></div>';
                }
                const embed = url !== '' ? embedSrc(url, this.host) : null;
                if (embed !== null) {
                    return '<div class="' + cls + '"><iframe src="' + esc(embed) + '" title="Video" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe></div>';
                }
                return '<div class="' + cls + '"></div>';
            }
            case 'icon': {
                const svg = '<svg class="pd-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"'
                    + (n.alt != null && n.alt !== '' ? ' role="img" aria-label="' + esc(n.alt) + '"' : ' aria-hidden="true"') + '>'
                    + (DESIGN_ICONS[n.icon || ''] ?? '') + '</svg>';
                return link ? '<a class="' + cls + ' pd-a"' + data + a + '>' + svg + '</a>' : '<span class="' + cls + '"' + data + '>' + svg + '</span>';
            }
            case 'form': return formHtml(n, cls, data);
            case 'divider': return '<hr class="' + cls + '"' + data + '>';
            case 'spacer': return '<div class="' + cls + '"' + data + ' aria-hidden="true"></div>';
            case 'html': return '<div class="' + cls + '"' + data + '>' + (n.html || '') + '</div>';
        }
        return '';
    }
}

/** A form layer, as DesignRenderer::formHtml. */
function formHtml(n: DNode, cls: string, data: string): string {
    const id = n.id;
    let html = '<form class="' + cls + ' pd-form"' + data + ' id="pdf-' + id + '" method="post" action="/forms/' + id + '">';
    for (const f of n.fields || []) {
        const fid = 'pdf-' + id + '-' + f.id;
        const req = f.required ? ' required' : '';
        const label = esc(f.label) + (f.required ? '<span class="pd-req" aria-hidden="true"> *</span>' : '');
        const ph = f.placeholder != null ? ' placeholder="' + esc(f.placeholder) + '"' : '';
        const name = ' id="' + fid + '" name="' + f.id + '"';
        if (f.kind === 'checkbox') {
            html += '<div class="pd-f pd-check"><input type="checkbox"' + name + ' value="yes"' + req + '><label for="' + fid + '">' + label + '</label></div>';
            continue;
        }
        let control: string;
        if (f.kind === 'textarea') control = '<textarea' + name + ' rows="5"' + ph + req + '></textarea>';
        else if (f.kind === 'select') control = '<select' + name + req + '><option value="">Choose…</option>' + (f.options || []).map((o) => '<option>' + esc(o) + '</option>').join('') + '</select>';
        else control = '<input type="' + f.kind + '"' + name + ph + req + '>';
        html += '<div class="pd-f"><label for="' + fid + '">' + label + '</label>' + control + '</div>';
    }
    return html + '<div class="pd-hp" aria-hidden="true"><label>Leave this empty <input name="_hp" tabindex="-1" autocomplete="off"></label></div>'
        + '<button type="submit" class="pd-submit">' + esc(n.submit ?? 'Send') + '</button>'
        + '<p class="pd-msg pd-ok" id="pdf-' + id + '-ok" role="status">' + esc(n.success ?? '') + '</p>'
        + '<p class="pd-msg pd-err" id="pdf-' + id + '-err" role="alert">The form could not be sent. Please check it and try again.</p></form>';
}

/** @font-face rules for the bundled fonts a design uses, as DesignRenderer::fontFaces. */
function fontFaces(root: DNode): string {
    const used: string[] = [];
    const walk = (n: DNode): void => {
        for (const k of ['style', 'tablet', 'phone'] as const) {
            const font = n[k]?.font;
            if (font != null && DESIGN_FONTS[font] && !used.includes(font)) used.push(font);
        }
        (n.children || []).forEach(walk);
    };
    walk(root);
    return used.map((id) => {
        const f = DESIGN_FONTS[id];
        return '@font-face{font-family:"' + f.name + '";src:url("/fonts/' + f.file + '") format("woff2");font-weight:' + f.weight + ';font-style:normal;font-display:swap}';
    }).join('');
}

/** The CSS font stack for a font setting, as DesignRenderer::fontFamily. */
function fontFamily(font: string): string {
    const web = DESIGN_FONTS[font];
    return web ? '"' + web.name + '",' + FONTS[web.kind] : FONTS[font as 'sans' | 'serif' | 'mono'];
}

function declString(d: Decls): string {
    return Object.entries(d).map(([p, v]) => p + ':' + v).join(';');
}

function ownStyle(node: DNode, bp: Breakpoint): Style {
    if (bp === 'desktop') return node.style || {};
    const own: Style = { ...(node.tablet || {}) };
    if (bp === 'phone') Object.assign(own, node.phone || {});
    return own;
}

/** Grid columns at a size: tablets show at most 2 and phones 1, unless set for that size. */
export function columnsAt(node: DNode, bp: Breakpoint): number {
    const cols = node.style?.columns ?? 3;
    if (bp === 'tablet') return node.tablet?.columns ?? Math.min(cols, 2);
    if (bp === 'phone') return node.phone?.columns ?? 1;
    return cols;
}

function align(v: string, flex: boolean): string {
    if (v === 'center') return 'center';
    return flex ? (v === 'end' ? 'flex-end' : 'flex-start') : (v === 'end' ? 'end' : 'start');
}
