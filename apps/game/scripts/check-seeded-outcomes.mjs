// Self-check for seeded shared outcomes: same event id gives the same value on every client, different ids differ.
// Run: `pnpm --filter @peak/game check-seeded-outcomes`.
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const vite = await createServer({ root: ROOT, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { seededRandom, hashString } = await vite.ssrLoadModule('@peak/sim');
  const { nextMeleePoolIndex } = await vite.ssrLoadModule('/src/combat/melee.ts');

  const draw = (id, n) => {
    const r = seededRandom(id);
    return Array.from({ length: n }, () => r());
  };

  // 1. Same event id, same sequence, on two independent "clients".
  const a = draw('ally:2:swing:7', 16);
  const b = draw('ally:2:swing:7', 16);
  assert.deepEqual(a, b, 'same event id must give the same sequence');
  for (const v of a) assert.ok(v >= 0 && v < 1, `value ${v} outside [0, 1)`);

  // 2. Different ids differ, and the hash is a 32-bit unsigned int.
  assert.notDeepEqual(draw('ally:2:swing:8', 16), a, 'next swing must not reuse the same stream');
  assert.notDeepEqual(draw('ally:3:swing:7', 16), a, 'another ally must not reuse the same stream');
  const h = hashString('ally:2:swing:7');
  assert.ok(Number.isInteger(h) && h >= 0 && h <= 0xffffffff, 'hashString is a u32');

  // 3. Many distinct ids spread out (first draw is not constant).
  const firsts = new Set();
  for (let i = 0; i < 500; i++) firsts.add(seededRandom(`fell:fell-oak-${i}`)());
  assert.ok(firsts.size > 490, `first draws collapsed to ${firsts.size} distinct values of 500`);

  // 4. Shared pool pick: same swing id gives the same clip index on every client, and never repeats the last clip.
  const pick = (id, last, size) => nextMeleePoolIndex(last, size, seededRandom(id));
  for (let swing = 0; swing < 200; swing++) {
    const id = `ally:1:swing:${swing}`;
    const x = pick(id, swing % 3 - 1, 4);
    const y = pick(id, swing % 3 - 1, 4);
    assert.equal(x, y, `swing ${swing} picked ${x} on one client and ${y} on another`);
    assert.ok(x >= 0 && x < 4, `index ${x} out of range`);
    assert.notEqual(x, swing % 3 - 1, `swing ${swing} repeated the last clip`);
  }

  // 5. Single-clip pool is always index 0 with no draw needed.
  assert.equal(nextMeleePoolIndex(-1, 1, () => 0.99), 0);

  console.log('CHECK-SEEDED-OUTCOMES ok');
} finally {
  await vite.close();
}
