// Writes the dashboard's copies of the page designer's shared lists, from shared/contract:
//   design-icons.json -> src/design/icon-set.ts   (icon layers)
//   design-fonts.json -> src/design/font-set.ts   (fonts bundled in /fonts)
// Runs as part of `npm run build:ts`.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
function generate(source, target, name, type) {
    const data = JSON.parse(readFileSync(join(root, 'shared', 'contract', source), 'utf8'));
    const body = Object.entries(data).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n');
    const out = `// Generated from shared/contract/${source} by tools/design-icons.mjs (npm run build:ts). Do not edit.
export const ${name}: ${type} = {
${body}
};
`;
    const file = join(root, 'shared', 'dashboard', 'src', 'design', target);
    let old = '';
    try { old = readFileSync(file, 'utf8'); } catch { /* first run */ }
    if (old !== out) writeFileSync(file, out);
}
generate('design-icons.json', 'icon-set.ts', 'DESIGN_ICONS', 'Record<string, string>');
generate('design-fonts.json', 'font-set.ts', 'DESIGN_FONTS', "Record<string, { name: string; kind: 'sans' | 'serif' | 'mono'; file: string; weight: string }>");
