// Self-check for the co-op teammate strip text rules: `pnpm --filter @peak/game check-coop-hud`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { formatCoopRow } = await vite.ssrLoadModule('/src/ui/coopHud.ts');

  // A living teammate with HP shows a clamped bar and a rounded HP label, no badge.
  assert.deepEqual(formatCoopRow({ name: 'Ivan', connected: true, hp: 74.6, maxHp: 100 }, 0), {
    name: 'Ivan',
    hpFrac: 0.746,
    hpText: '75/100',
    badge: '',
    reviveFrac: 0,
  });

  // HP above max or below zero clamps; a zero max hides the bar.
  assert.equal(formatCoopRow({ name: 'A', connected: true, hp: 150, maxHp: 100 }, 0).hpFrac, 1);
  assert.equal(formatCoopRow({ name: 'A', connected: true, hp: -5, maxHp: 100 }, 0).hpFrac, 0);
  assert.equal(formatCoopRow({ name: 'A', connected: true, hp: 5, maxHp: 0 }, 0).hpFrac, null);

  // No HP fields (today's CoopPlayer): bar and label hidden.
  const bare = formatCoopRow({ name: 'B', connected: true }, 0);
  assert.equal(bare.hpFrac, null);
  assert.equal(bare.hpText, '');

  // Downed wins over offline; offline shows when not downed.
  assert.equal(formatCoopRow({ name: 'C', connected: false, downed: true }, 0).badge, 'Downed');
  assert.equal(formatCoopRow({ name: 'C', connected: false }, 0).badge, 'Offline');

  // Revive progress clamps to 0..1.
  assert.equal(formatCoopRow({ name: 'D', connected: true }, 0.4).reviveFrac, 0.4);
  assert.equal(formatCoopRow({ name: 'D', connected: true }, 2).reviveFrac, 1);
  assert.equal(formatCoopRow({ name: 'D', connected: true }, -1).reviveFrac, 0);

  console.log('check-coop-hud: ok');
} finally {
  await vite.close();
}
