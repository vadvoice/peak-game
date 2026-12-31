// Strip audit: no new solid placement site may appear in the strip's modules. A solid is either a
// breakable (built by the destructible / shatter / fell cores) or one of the listed exceptions below.
// Run: `pnpm check-objects` from apps/game.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCOPE = ['world', 'villages', 'castle'];
/** Files that define the solid helpers themselves: not placement sites. */
const DEFINITIONS = new Set(['world/seatSolid.ts']);

/**
 * Allowed call sites per file. Each one is a breakable core or a kept exception:
 * - destructibles / shatterPlacement / fellTree: the breakable cores (single, shatter, fell).
 * - lootChests: interactive loot chests (kept on purpose, not decoration).
 * - dressing / foliage / edgeCap: the generated-map branches (addGeneratedVerge, density-planned
 *   trees and rocks, generated cliffs). Used by mission/build, not by the strip.
 */
const ALLOWED: Record<string, number> = {
  'world/destructibles.ts': 1,
  'world/shatterPlacement.ts': 1,
  'world/fellTree.ts': 1,
  'world/lootChests.ts': 1,
  'world/dressing.ts': 2,
  'world/foliage.ts': 2,
  'world/edgeCap.ts': 1,
};

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, name.name);
    if (name.isDirectory()) walk(path, out);
    else if (name.name.endsWith('.ts')) out.push(path);
  }
  return out;
}

function solidSites(rel: string): number {
  const lines = readFileSync(join(SRC, rel), 'utf8').split('\n');
  return lines.filter((l) => /\b(mountSolid|solidify)\(/.test(l) && !/export (async )?function/.test(l) && !l.trimStart().startsWith('//')).length;
}

test('strip modules add no new solid placement sites', () => {
  const found: Record<string, number> = {};
  for (const dir of SCOPE) {
    for (const abs of walk(join(SRC, dir))) {
      const rel = abs.slice(SRC.length + 1);
      if (DEFINITIONS.has(rel)) continue;
      const n = solidSites(rel);
      if (n > 0) found[rel] = n;
    }
  }
  assert.deepEqual(found, ALLOWED);
});
