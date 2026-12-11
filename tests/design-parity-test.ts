// The page designer renders designs in the browser (TypeScript) and the server renders them for the
// site (PHP). Both must give byte-identical output: this renders sample designs with both and compares.
//
//   node tests/design-parity-test.ts     (needs php on PATH and the built dashboard: npm run build:ts)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const { renderDesign } = await import(pathToFileURL(join(here, '..', 'shared', 'dashboard', 'js', 'design', 'render.js')).href);
const { DESIGN_ICONS } = await import(pathToFileURL(join(here, '..', 'shared', 'dashboard', 'js', 'design', 'icon-set.js')).href);
const { DESIGN_FONTS } = await import(pathToFileURL(join(here, '..', 'shared', 'dashboard', 'js', 'design', 'font-set.js')).href);
const fontSet = JSON.parse(readFileSync(join(here, '..', 'shared', 'contract', 'design-fonts.json'), 'utf8')) as Record<string, unknown>;
const iconSet = JSON.parse(readFileSync(join(here, '..', 'shared', 'contract', 'design-icons.json'), 'utf8')) as Record<string, string>;

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = ''): void {
    if (ok) pass++; else fail++;
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(44)} ${ok ? '' : detail}`);
}
function firstDiff(a: string, b: string): string {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return `at ${i}:\n    php: ${a.slice(Math.max(0, i - 80), i + 120)}\n    ts:  ${b.slice(Math.max(0, i - 80), i + 120)}`;
}

const dir = mkdtempSync(join(tmpdir(), 'pd-'));
function php(design: unknown): { design?: unknown; components?: Record<number, unknown>; theme?: string; canvas?: string; error?: string } {
    const f = join(dir, 'd.json');
    writeFileSync(f, JSON.stringify(design));
    return JSON.parse(execFileSync('php', [join(here, 'design-render.php'), f], { encoding: 'utf8' }));
}

const samples: Record<string, unknown> = {
    'sample (fixtures/design-sample.json)': JSON.parse(readFileSync(join(here, 'fixtures', 'design-sample.json'), 'utf8')),
    'empty page': { version: 1, root: { id: 'root', type: 'frame', style: {} } },
    'hidden on desktop, shown on phone': { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [
        { id: 'a', type: 'text', text: 'Phone only', style: { show: false }, phone: { show: true, size: 30 } },
        { id: 'b', type: 'frame', style: { layout: 'free', h: 300 }, tablet: { show: false }, phone: { show: true }, children: [
            { id: 'b1', type: 'button', text: 'Go', style: { x: 10, y: 20 } },
        ] },
    ] } },
    'stacking options': { version: 1, root: { id: 'root', type: 'frame', style: { h: 'fill' }, children: [
        { id: 'r1', type: 'frame', style: { layout: 'row', stack: 'tablet', spread: true, ax: 'end', ay: 'end' }, children: [
            { id: 'r1a', type: 'spacer', style: { w: 120 } }, { id: 'r1b', type: 'divider', style: { w: 'fill', h: 'fill' } },
        ] },
        { id: 'r2', type: 'frame', style: { layout: 'free', stack: 'never', h: 200 }, phone: { h: 120 }, children: [
            { id: 'r2a', type: 'html', html: '<b>raw</b>', style: { x: -10, y: 5, w: 'fill', h: 'fill' } },
        ] },
        { id: 'g', type: 'frame', style: { layout: 'grid', columns: 4, ay: 'end' }, tablet: { columns: 3 }, phone: { columns: 2 }, children: [] },
    ] } },
    // Every icon in the set, one of them linked and labelled, one coloured and resized on phones.
    'icons': { version: 1, root: { id: 'root', type: 'frame', style: { layout: 'row', wrap: true, gap: 8 }, children: [
        ...Object.keys(iconSet).map((name, i) => ({ id: 'i' + i, type: 'icon', icon: name, style: {} })),
        { id: 'il', type: 'icon', icon: 'mail', alt: 'Email us', href: 'mailto:a@example.com', newTab: true, style: { size: 20, color: '#ff4545' }, phone: { size: 40 } },
    ] } },
    'form': { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [
        { id: 'fm', type: 'form', name: 'Contact', submit: 'Send <now>', success: 'Thanks & bye', notify: true,
            style: { gap: 12, padding: [20, 20, 20, 20], bg: '#f4f4f2', color: '#222222', accent: '#ff4545' }, phone: { gap: 8 },
            fields: [
                { id: 'name', kind: 'text', label: 'Your name', required: true, placeholder: 'Ada "A" Lovelace' },
                { id: 'mail', kind: 'email', label: 'Email', required: true },
                { id: 'tel', kind: 'tel', label: 'Phone' },
                { id: 'topic', kind: 'select', label: 'Topic', options: ['Sales', 'Support', 'Sales', '  ', 'Other & more'], placeholder: 'dropped' },
                { id: 'msg', kind: 'textarea', label: 'Message', placeholder: 'Tell us more' },
                { id: 'ok', kind: 'checkbox', label: 'I agree', required: true, placeholder: 'dropped' },
                { id: 'odd', kind: 'password', label: 'Unknown kinds become text' },
            ] },
        { id: 'fe', type: 'form', style: {} },
    ] } },
    // Linked sections: used twice (ids stay apart), sized and placed per link, nested, looping back, and missing.
    'linked sections': { components: {
        7: { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [
            { id: 'band', type: 'frame', name: 'Band', style: { layout: 'row', gap: 12, bg: '#ffeeee', padding: [16, 16, 16, 16] }, phone: { gap: 4 }, children: [
                { id: 'hi', type: 'text', text: 'Hello from a linked section', style: { size: 20 } },
                { id: 'inner', type: 'component', ref: 8, style: { w: 200 } },
            ] },
        ] } },
        8: { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [
            { id: 'cta', type: 'button', text: 'Go', href: '/go', style: {} },
            { id: 'loop', type: 'component', ref: 7, style: {} },
            { id: 'f', type: 'form', fields: [{ id: 'e', kind: 'email', label: 'Email', required: true }], style: {} },
        ] } },
    }, design: { version: 1, root: { id: 'root', type: 'frame', style: { gap: 20 }, children: [
        { id: 'l1', type: 'component', ref: 7, style: {} },
        { id: 'l2', type: 'component', ref: 7, style: { maxW: 600 }, tablet: { show: false } },
        { id: 'fr', type: 'frame', style: { layout: 'free', h: 300 }, children: [{ id: 'l3', type: 'component', ref: 8, style: { x: 10, y: 20, w: 300 } }] },
        { id: 'gone', type: 'component', ref: 99, style: {} },
    ] } } },
    // Bundled fonts: one @font-face per font used, in the order first used; system stacks need none.
    'fonts': { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [
        { id: 'a', type: 'text', text: 'Serif display', style: { font: 'playfair', size: 48 }, phone: { font: 'inter' } },
        { id: 'b', type: 'button', text: 'Go', style: { font: 'inter' } },
        { id: 'c', type: 'text', text: 'System', style: { font: 'serif' }, tablet: { font: 'jetbrains-mono' } },
    ] } },
    'rich text': { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [
        // Overlapping bold, italic and a link; a line break inside a mark; ranges past the end are clamped.
        { id: 't1', type: 'text', text: 'Bold, both, italic and a link.\nNext line & <more>', style: {}, marks: [
            { s: 0, e: 10, b: true }, { s: 6, e: 18, i: true }, { s: 23, e: 29, href: '/p/about' }, { s: 25, e: 27, b: true },
            { s: 30, e: 40, b: true }, { s: 45, e: 999, i: true }, { s: 5, e: 5, b: true }, { s: 3, e: 9 },
        ] },
        // Characters outside the basic plane count as one.
        { id: 't2', type: 'text', text: 'Été 🌍 naïve ✓ done', style: {}, marks: [{ s: 4, e: 5, b: true }, { s: 6, e: 11, i: true, href: 'https://example.com/?a=1&b=2' }] },
        // A text that is a link as a whole keeps bold and italic, not inner links.
        { id: 't3', type: 'text', text: 'Linked text', href: '/x', style: {}, marks: [{ s: 0, e: 6, b: true, href: '/y' }] },
        { id: 't4', type: 'text', tag: 'h2', text: 'Heading with emphasis', style: {}, marks: [{ s: 13, e: 21, i: true }] },
    ] } },
};

check('dashboard font list matches the contract', JSON.stringify(DESIGN_FONTS) === JSON.stringify(fontSet), 'run npm run build:ts');
check('every bundled font file exists', Object.values(fontSet).every((x) => { try { return readFileSync(join(here, '..', 'fonts', (x as { file: string }).file)).subarray(0, 4).toString() === 'wOF2'; } catch { return false; } }));
check('dashboard icon set matches the contract', JSON.stringify(DESIGN_ICONS) === JSON.stringify(iconSet), 'run npm run build:ts');

for (const [name, design] of Object.entries(samples)) {
    const p = php(design);
    if (p.error) { check(name, false, 'php: ' + p.error); continue; }
    for (const layout of ['theme', 'canvas'] as const) {
        const ts = renderDesign(p.design, { layout, host: 'example.com', components: (p.components || {}) as Record<number, never> });
        const expected = p[layout] as string;
        check(`${name} [${layout}]`, ts === expected, ts === expected ? '' : firstDiff(expected, ts));
    }
}

// The server refuses what the designer must never send.
const refused: Record<string, unknown> = {
    'javascript: link': { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [{ id: 'x', type: 'button', href: 'javascript:alert(1)', style: {} }] } },
    'CSS injection in a color': { version: 1, root: { id: 'root', type: 'frame', style: { bg: 'red;}body{display:none' } } },
    'image address with quotes': { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [{ id: 'x', type: 'image', src: '/a.png" onerror="x', style: {} }] } },
    'javascript: link in a text': { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [{ id: 'x', type: 'text', text: 'hi', marks: [{ s: 0, e: 2, href: 'javascript:alert(1)' }], style: {} }] } },
    'repeated form field ids': { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [{ id: 'x', type: 'form', fields: [{ id: 'a', kind: 'text', label: 'A' }, { id: 'a', kind: 'email', label: 'B' }], style: {} }] } },
    'linked section without a section': { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [{ id: 'x', type: 'component', style: {} }] } },
    'unknown font': { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [{ id: 'x', type: 'text', text: 'x', style: { font: 'comic-sans' } }] } },
    'unknown icon': { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [{ id: 'x', type: 'icon', icon: 'nope', style: {} }] } },
    'duplicate ids': { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [{ id: 'x', type: 'spacer', style: {} }, { id: 'x', type: 'spacer', style: {} }] } },
};
for (const [name, design] of Object.entries(refused)) {
    const p = php(design);
    check(`refuses ${name}`, !!p.error, JSON.stringify(p).slice(0, 120));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
