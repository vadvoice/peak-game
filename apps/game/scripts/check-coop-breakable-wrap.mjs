// Self-check: co-op breakable wrappers are stable per target, so one swing's identity dedupe holds.
// Run: `pnpm --filter @peak/game exec node scripts/check-coop-breakable-wrap.mjs`.
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const vite = await createServer({ root: ROOT, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { createCoopBreakables } = await vite.ssrLoadModule('/src/net/breakables.ts');

  const sent = [];
  const session = {
    sessionId: 's1',
    breakables: () => new Map(),
    hitBreakable: (hit) => sent.push(hit),
    resetBreakables() {},
    onBreakablesReset() {},
  };
  const breaks = createCoopBreakables(session);
  const real = {
    alive: true,
    team: 'neutral',
    takeHit() {
      return { hit: true, killed: false };
    },
  };

  // Same target, same wrapper: the lab rebuilds its target list every step.
  assert.equal(breaks.wrap('barrel/0', real), breaks.wrap('barrel/0', real), 'same target gives the same wrapper');
  // Different targets stay apart.
  const other = { ...real };
  assert.notEqual(breaks.wrap('barrel/1', other), breaks.wrap('barrel/0', real), 'different targets, different wrappers');

  // A blow through the cached wrapper still sends one request per call (the server dedupes by swing).
  const w = breaks.wrap('barrel/0', real);
  w.takeHit({ damage: 10, dirX: 1, dirZ: 0, impulse: 0, stagger: true, swing: 1 });
  assert.equal(sent.length, 1, 'one blow, one request');
  console.log('check-coop-breakable-wrap: ok (stable wrapper per target)');
} finally {
  await vite.close();
}
