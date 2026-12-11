// Writes shared/dashboard/src/design/icon-set.ts from shared/contract/design-icons.json, the icon set every
// engine renders for icon layers. Runs as part of `npm run build:ts`.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const icons = JSON.parse(readFileSync(join(root, 'shared', 'contract', 'design-icons.json'), 'utf8'));
const body = Object.entries(icons).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n');
const out = `// Generated from shared/contract/design-icons.json by tools/design-icons.mjs (npm run build:ts). Do not edit.
export const DESIGN_ICONS: Record<string, string> = {
${body}
};
`;
const file = join(root, 'shared', 'dashboard', 'src', 'design', 'icon-set.ts');
let old = '';
try { old = readFileSync(file, 'utf8'); } catch { /* first run */ }
if (old !== out) writeFileSync(file, out);
