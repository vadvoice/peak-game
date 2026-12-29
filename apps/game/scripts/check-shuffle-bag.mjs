// Self-check for the shuffle-bag variant picker: each clip once per cycle, no repeat across a cycle boundary.
// Run: `pnpm --filter @peak/game check-shuffle-bag`.
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const vite = await createServer({ root: ROOT, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { newBag, nextFromBag } = await vite.ssrLoadModule('/src/audio/shuffleBag.ts');
  // Seeded RNG so the check is repeatable.
  let seed = 12345;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const names = ['a', 'b', 'c', 'd'];

  // 1. Each cycle of N picks is a permutation; 200 cycles, no repeat across boundaries.
  const bag = newBag();
  let prev = null;
  for (let cycle = 0; cycle < 200; cycle++) {
    const seen = [];
    for (let i = 0; i < names.length; i++) {
      const pick = nextFromBag(bag, names, rand);
      assert.ok(names.includes(pick), `unknown pick ${pick}`);
      assert.ok(!seen.includes(pick), `cycle ${cycle} repeated ${pick} before the cycle ended`);
      if (i === 0 && prev !== null) assert.notEqual(pick, prev, `cycle ${cycle} starts with ${prev}, the previous cycle's last clip`);
      seen.push(pick);
      prev = pick;
    }
    assert.equal(new Set(seen).size, names.length);
  }

  // 2. A single clip is always returned.
  const solo = newBag();
  for (let i = 0; i < 5; i++) assert.equal(nextFromBag(solo, ['only'], rand), 'only');

  // 3. Two clips alternate in random order but never repeat back to back across cycles.
  const pair = newBag();
  let last = '';
  for (let i = 0; i < 100; i++) {
    const p = nextFromBag(pair, ['x', 'y'], rand);
    assert.notEqual(p, last, 'two-clip pool repeated back to back');
    last = p;
  }
  console.log('CHECK-SHUFFLE-BAG ok');
} finally {
  await vite.close();
}
