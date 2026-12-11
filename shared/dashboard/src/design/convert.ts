/*
 * Turn a written page's HTML (Markdown pages, 1.x pages) into a design, so it can be edited in the
 * designer: headings, paragraphs, lists, quotes, code, pictures, videos and dividers become layers.
 * Bold, italic and links inside paragraphs, quotes and lists are kept (as marks). Tables and other blocks
 * become HTML code layers when the user may add those, otherwise their text.
 */
import type { Design, DNode, Mark } from './render.js';
import { newId } from './model.js';
import { readRich } from './canvas.js';

/** A block's text with its formatting; runs of spaces and line breaks in the source become one space. */
function richOf(el: Element): { text: string; marks: Mark[] } {
    const copy = el.cloneNode(true) as HTMLElement;
    const walker = copy.ownerDocument.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) t.nodeValue = (t.nodeValue || '').replace(/\s+/g, ' ');
    const { text, marks } = readRich(copy, false);
    const chars = Array.from(text);
    let a = 0, b = chars.length;
    while (a < b && /\s/.test(chars[a])) a++;
    while (b > a && /\s/.test(chars[b - 1])) b--;
    const kept = marks.map((m) => ({ ...m, s: Math.max(0, m.s - a), e: Math.min(b, m.e) - a })).filter((m) => m.e > m.s);
    return { text: chars.slice(a, b).join(''), marks: kept };
}

const SIZES: Record<string, number> = { h1: 44, h2: 32, h3: 24, h4: 20, h5: 18, h6: 16 };

export function htmlToDesign(html: string, title: string, canHtml: boolean): Design {
    const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
    const out: DNode[] = [];
    if (title) out.push({ id: newId(), type: 'text', tag: 'h1', text: title, style: { size: 44, weight: 700, lh: 1.15 } });
    const text = (t: string, style = {}, extra: Partial<DNode> = {}): void => {
        const clean = t.replace(/[ \t]+/g, ' ').replace(/\n\s*/g, '\n').trim();
        if (clean) out.push({ id: newId(), type: 'text', text: clean, style: { size: 17, lh: 1.65, ...style }, ...extra });
    };
    const rich = (r: { text: string; marks: Mark[] }, style = {}): void => {
        if (!r.text) return;
        out.push({ id: newId(), type: 'text', text: r.text, style: { size: 17, lh: 1.65, ...style }, ...(r.marks.length ? { marks: r.marks } : {}) });
    };
    const image = (img: HTMLImageElement): void => {
        const src = img.getAttribute('src') || '';
        if (/^(https?:\/\/|\/(?!\/))/.test(src)) out.push({ id: newId(), type: 'image', src, alt: img.getAttribute('alt') || '', style: { radius: 8 } });
    };
    const video = (src: string): void => {
        let url = src;
        const yt = src.match(/youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{11})/);
        const vm = src.match(/player\.vimeo\.com\/video\/(\d+)/);
        if (yt) url = 'https://www.youtube.com/watch?v=' + yt[1];
        else if (vm) url = 'https://vimeo.com/' + vm[1];
        if (/^(https?:\/\/|\/(?!\/))/.test(url)) out.push({ id: newId(), type: 'video', url, style: {} });
    };
    const block = (el: Element): void => {
        const tag = el.tagName.toLowerCase();
        if (/^h[1-6]$/.test(tag)) { text((el as HTMLElement).innerText || el.textContent || '', { size: SIZES[tag], weight: 700, lh: 1.25 }, { tag }); return; }
        if (tag === 'p') {
            const imgs = el.querySelectorAll('img');
            if (imgs.length && !(el.textContent || '').trim()) { imgs.forEach((i) => image(i)); return; }
            rich(richOf(el));
            return;
        }
        if (tag === 'img') { image(el as HTMLImageElement); return; }
        if (tag === 'figure') {
            el.querySelectorAll('img').forEach((i) => image(i));
            const v = el.querySelector('video, audio');
            if (v) video(v.getAttribute('src') || '');
            const cap = el.querySelector('figcaption');
            if (cap) text(cap.textContent || '', { size: 14, align: 'center', opacity: 0.7 });
            return;
        }
        if (tag === 'video') { video(el.getAttribute('src') || ''); return; }
        if (tag === 'ul' || tag === 'ol') {
            // One text, a line per item, each item's formatting moved along.
            let all = '';
            const marks: Mark[] = [];
            [...el.children].filter((c) => c.tagName === 'LI').forEach((li, i) => {
                const item = richOf(li);
                const prefix = (all ? '\n' : '') + (tag === 'ol' ? `${i + 1}. ` : '• ');
                const at = Array.from(all + prefix).length;
                item.marks.forEach((m) => marks.push({ ...m, s: m.s + at, e: m.e + at }));
                all += prefix + item.text;
            });
            rich({ text: all, marks });
            return;
        }
        if (tag === 'blockquote') { rich(richOf(el), { italic: true, padding: [4, 0, 4, 20], borderW: 0 }); return; }
        if (tag === 'pre') { out.push({ id: newId(), type: 'text', tag: 'div', text: el.textContent || '', style: { font: 'mono', size: 14, bg: '#f4f4f2', padding: [14, 16, 14, 16], radius: 8 } }); return; }
        if (tag === 'hr') { out.push({ id: newId(), type: 'divider', style: {} }); return; }
        if (el.classList.contains('embed') || tag === 'iframe') {
            const f = tag === 'iframe' ? el : el.querySelector('iframe');
            if (f) video(f.getAttribute('src') || '');
            return;
        }
        if (tag === 'div' || tag === 'section' || tag === 'article' || tag === 'main') {
            const kids = [...el.children];
            if (kids.length) { kids.forEach(block); return; }
            text(el.textContent || '');
            return;
        }
        if (tag === 'script' || tag === 'style') return;
        if (canHtml) out.push({ id: newId(), type: 'html', html: el.outerHTML, style: {} });
        else text(el.textContent || '');
    };
    for (const node of [...doc.body.childNodes]) {
        if (node.nodeType === Node.ELEMENT_NODE) block(node as Element);
        else if (node.nodeType === Node.TEXT_NODE) text(node.textContent || '');
    }
    return { version: 1, root: { id: 'root', type: 'frame', style: { maxW: 820, gap: 20, padding: [40, 24, 64, 24] }, children: out } };
}
