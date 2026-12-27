// Self-check for hit feedback: wind-up minimum per hit weight, and hit sound files that decode and start on the contact frame.
// Run: `pnpm --filter @peak/game check-hit-feedback`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Wind-up seconds per hit weight (feel.md §1.6). */
const MIN_WINDUP_SEC = { light: 0.15, medium: 0.2, heavy: 0.3 };
/** A file may start up to this many seconds after its first sample above 10% of peak. */
const MAX_ONSET_SEC = 0.05;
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

// Sound: every hit clip decodes, is longer than 50 ms, and starts within MAX_ONSET_SEC.
const dir = join(ROOT, 'public/audio/sfx/hit');
const files = readdirSync(dir).filter((f) => f.endsWith('.mp3'));
assert.ok(files.length >= 8, `expected hit clips in ${dir}`);
for (const f of files) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', join(dir, f), '-ac', '1', '-ar', '44100', '-f', 's16le', '-'], {
    maxBuffer: 1 << 26,
  });
  assert.equal(r.status, 0, `${f}: ffmpeg could not decode`);
  const samples = new Int16Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.byteLength >> 1);
  const rate = 44100;
  assert.ok(samples.length / rate > 0.05, `${f}: shorter than 50 ms`);
  let peak = 0;
  for (const v of samples) peak = Math.max(peak, Math.abs(v));
  const firstLoud = samples.findIndex((v) => Math.abs(v) > peak * 0.1);
  assert.ok(firstLoud / rate <= MAX_ONSET_SEC, `${f}: starts ${(firstLoud / rate * 1000).toFixed(0)} ms in`);
}
console.log(`sound: ${files.length} hit clips decode and start on time`);
console.log('check-hit-feedback ok');
