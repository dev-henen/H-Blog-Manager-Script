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
function php(design: unknown): { design?: unknown; theme?: string; canvas?: string; error?: string } {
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

for (const [name, design] of Object.entries(samples)) {
    const p = php(design);
    if (p.error) { check(name, false, 'php: ' + p.error); continue; }
    for (const layout of ['theme', 'canvas'] as const) {
        const ts = renderDesign(p.design, { layout, host: 'example.com' });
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
    'duplicate ids': { version: 1, root: { id: 'root', type: 'frame', style: {}, children: [{ id: 'x', type: 'spacer', style: {} }, { id: 'x', type: 'spacer', style: {} }] } },
};
for (const [name, design] of Object.entries(refused)) {
    const p = php(design);
    check(`refuses ${name}`, !!p.error, JSON.stringify(p).slice(0, 120));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
