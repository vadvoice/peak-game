// Self-check for remote hero downed transitions: one edge per change, and a downed hero has no action.
// Run: `pnpm --filter @peak/game check-remote-downed` (the lead adds the script entry).
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const vite = await createServer({ root: ROOT, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { downedEdge, liveActionName } = await vite.ssrLoadModule('/src/net/remoteDowned.ts');

  assert.equal(downedEdge(false, false), null, 'standing stays standing');
  assert.equal(downedEdge(true, true), null, 'still down fires nothing');
  assert.equal(downedEdge(false, true), 'down', 'standing to down fires the down clip');
  assert.equal(downedEdge(true, false), 'getUp', 'down to revived fires the get-up clip');

  assert.equal(liveActionName(true, 'dash'), 'none', 'downed hero plays no dash');
  assert.equal(liveActionName(true, 'sit'), 'none', 'downed hero does not sit');
  assert.equal(liveActionName(false, 'dash'), 'dash', 'standing hero keeps its action');
  assert.equal(liveActionName(false, 'none'), 'none');

  console.log('check-remote-downed: ok');
} finally {
  await vite.close();
}
