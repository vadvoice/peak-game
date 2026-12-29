// Self-check for hit feedback: wind-up minimum per hit weight. Sound files are checked by check-audio.
// Run: `pnpm --filter @peak/game check-hit-feedback`.
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Wind-up seconds per hit weight (feel.md §1.6). */
const MIN_WINDUP_SEC = { light: 0.15, medium: 0.2, heavy: 0.3 };
const DT = 1 / 600;

const vite = await createServer({ root: ROOT, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { COMBO_MOVES } = await vite.ssrLoadModule('@peak/game-config');
  const { comboTimeScale } = await vite.ssrLoadModule('/src/player/CombatAnimator.ts');
  const hang = (await vite.ssrLoadModule('@peak/game-config')).COMBAT_TUNING.windupHang;

  // Integrate the wind-up in real seconds: progress runs from 0 to anticipationEnd.
  const windupSec = (move) => {
    let u = 0;
    let t = 0;
    while (u < move.anticipationEnd) {
      u += (DT * comboTimeScale(move, u)) / (move.endAt - move.startAt);
      t += DT;
    }
    return t;
  };
  let checked = 0;
  for (const [id, move] of Object.entries(COMBO_MOVES)) {
    if (!move.hit) continue;
    const min = MIN_WINDUP_SEC[move.hit.weight];
    const sec = windupSec(move);
    assert.ok(sec >= min - 1e-3, `${id}: wind-up ${sec.toFixed(3)}s is under ${min}s for a ${move.hit.weight} hit`);
    checked += 1;
  }
  assert.ok(hang < 1, 'windupHang should slow the coil');
  console.log(`wind-up: ${checked} hit moves meet their weight minimum`);
} finally {
  await vite.close();
}
