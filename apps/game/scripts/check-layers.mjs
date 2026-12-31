// Layering check: which imports cross a boundary the architecture forbids.
// Default: report violations and exit 0 (warn mode). `--strict` exits 1 on any violation.
// Existing violations are listed in docs/architecture/layer-baseline.json; only NEW ones fail under --strict.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEdges, listSources } from './lib/imports.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const strict = process.argv.includes('--strict');
const updateBaseline = process.argv.includes('--update-baseline');
const baselinePath = join(repoRoot, 'docs/architecture/layer-baseline.json');

const DOM_RE = /\bdocument\.|\bwindow\.|\bHTMLElement\b|\bHTMLCanvasElement\b|\blocalStorage\b/;
const PURE_PACKAGES = ['packages/sim/src/', 'packages/game-config/src/'];

/** Rules: each returns a violation reason string when the edge (from -> to) breaks it. */
const rules = [
  {
    id: 'pure-no-three',
    what: 'packages/sim and packages/game-config may not import three',
    test: (e) => PURE_PACKAGES.some((p) => e.from.startsWith(p)) && e.external && /^three(\/|$)/.test(e.to),
  },
  {
    id: 'pure-no-app',
    what: 'packages may not import apps/* (directly or via @peak/game)',
    test: (e) => e.from.startsWith('packages/') && ((!e.external && e.to?.startsWith('apps/')) || e.to === '@peak/game'),
  },
  {
    id: 'pure-no-rapier',
    what: 'packages may not import the physics engine',
    test: (e) => e.from.startsWith('packages/') && e.external && /rapier/.test(e.to),
  },
  {
    id: 'ui-no-physics',
    what: 'apps/game/src/ui may not import physics/ or rapier',
    test: (e) =>
      e.from.startsWith('apps/game/src/ui/') &&
      ((!e.external && e.to?.startsWith('apps/game/src/physics/')) || (e.external && /rapier/.test(e.to))),
  },
];

const violations = [];
for (const e of buildEdges(repoRoot)) {
  for (const r of rules) {
    if (r.test(e)) violations.push({ rule: r.id, from: e.from, to: e.to ?? e.raw, raw: e.raw });
  }
}

// DOM access in pure packages: a source-level check, not an import check.
for (const file of listSources(repoRoot)) {
  const rel = file.slice(repoRoot.length + 1);
  if (!PURE_PACKAGES.some((p) => rel.startsWith(p))) continue;
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const t = line.trim();
    const isComment = t.startsWith('//') || t.startsWith('*') || t.startsWith('/*');
    if (DOM_RE.test(line) && !isComment) {
      violations.push({ rule: 'pure-no-dom', from: rel, to: '(DOM global)', raw: `${i + 1}: ${line.trim().slice(0, 100)}` });
    }
  });
}

const key = (v) => `${v.rule} ${v.from} ${v.to}`;
const unique = [...new Map(violations.map((v) => [key(v), v])).values()].sort((a, b) => key(a).localeCompare(key(b)));

if (updateBaseline) {
  writeFileSync(baselinePath, JSON.stringify({ note: 'Known layering violations. Shrink this list; do not grow it.', violations: unique }, null, 2) + '\n');
  console.log(`layer baseline written: ${unique.length} violations`);
  process.exit(0);
}

let baseline = new Set();
try {
  baseline = new Set(JSON.parse(readFileSync(baselinePath, 'utf8')).violations.map(key));
} catch {
  console.log('no layer baseline yet (run with --update-baseline)');
}
const fresh = unique.filter((v) => !baseline.has(key(v)));
const known = unique.length - fresh.length;

console.log(`layers: ${unique.length} violation(s): ${known} known in baseline, ${fresh.length} new`);
for (const v of unique) console.log(`  [${v.rule}] ${v.from} -> ${v.to}${v.raw && v.rule === 'pure-no-dom' ? `  (${v.raw})` : ''}`);
if (fresh.length) {
  console.log(`NEW violations (${strict ? 'failing' : 'warning only'}):`);
  for (const v of fresh) console.log(`  ${v.rule}: ${v.from} -> ${v.to}`);
  if (strict) process.exit(1);
}
