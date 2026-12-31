// Writes docs/architecture/import-graph.json: every import edge in apps/game/src and packages/*/src,
// plus a per-folder summary. Generated; regenerate with `pnpm --filter @peak/game gen-import-graph`.
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEdges } from './lib/imports.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const edges = buildEdges(repoRoot);

// Folder-level summary: how many files import from each target folder (internal edges only).
const folderOf = (p) => (p ? p.split('/').slice(0, 3).join('/') : '(unresolved)');
const folderEdges = {};
for (const e of edges) {
  if (e.external) continue;
  const key = `${folderOf(e.from)} -> ${folderOf(e.to)}`;
  folderEdges[key] = (folderEdges[key] ?? 0) + 1;
}

const unresolved = edges.filter((e) => !e.external && e.to === null).map((e) => ({ from: e.from, raw: e.raw }));

const external = {};
for (const e of edges) if (e.external) external[e.to] = (external[e.to] ?? 0) + 1;

const out = {
  generatedBy: 'apps/game/scripts/gen-import-graph.mjs',
  note: 'Generated file. Do not edit by hand. Regex scan of static and dynamic imports.',
  counts: { edges: edges.length, unresolved: unresolved.length },
  externalPackages: Object.fromEntries(Object.entries(external).sort()),
  folderEdges: Object.fromEntries(Object.entries(folderEdges).sort()),
  unresolved,
  edges: edges.filter((e) => !e.external).map((e) => ({ from: e.from, to: e.to })),
};

writeFileSync(join(repoRoot, 'docs/architecture/import-graph.json'), JSON.stringify(out, null, 2) + '\n');
console.log(`import graph: ${out.counts.edges} edges (${out.edges.length} internal), ${out.counts.unresolved} unresolved`);
