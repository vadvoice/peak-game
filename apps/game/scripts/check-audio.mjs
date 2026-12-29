// Self-check for shipped audio: every clip decodes, is referenced by the code, and has a manifest row;
// every /audio path the code names exists. Run: `pnpm --filter @peak/game check-audio`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = join(APP, '../..');
const PUBLIC = join(APP, 'public');
const RATE = 44100;
/** Shortest one-shot that still counts as a sound. UI clicks are a few ms by design. */
const MIN_SEC = 0.03;
const UI_EXEMPT = new Set(['ui_click_01']);
/** A hit clip may start up to this late (first sample above 10% of peak). */
const HIT_ONSET_SEC = 0.05;

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );

const clips = walk(join(PUBLIC, 'audio'))
  .filter((f) => extname(f) === '.mp3')
  .map((f) => '/' + relative(PUBLIC, f).split('\\').join('/'));

// Clip names live in the app and in the shared sound mapping (packages/game-config AudioConfig).
const src = [join(APP, 'src'), join(APP, '..', '..', 'packages', 'game-config', 'src')]
  .flatMap((d) => walk(d))
  .filter((f) => f.endsWith('.ts'))
  .map((f) => readFileSync(f, 'utf8'))
  .join('\n');

// 1. Every /audio path the code names must exist. `${…}` template paths are skipped by the regex.
const named = [...src.matchAll(/\/audio\/[^'"`\s)$*]+\.mp3/g)].map((m) => m[0]);
const missing = [...new Set(named)].filter((p) => !clips.includes(p));
assert.deepEqual(missing, [], `code names clips that are not on disk: ${missing.join(', ')}`);

// 2. Every clip on disk must be used: its file stem appears as a quoted name or path in code (not in a comment).
const unused = clips.filter((p) => {
  const stem = basename(p, '.mp3');
  return !new RegExp(`['"\`/]${stem}[.'"\`]`).test(src);
});
assert.deepEqual(unused, [], `clips no code uses (delete them): ${unused.join(', ')}`);

// 3. Manifest: one row per clip, and no row for a missing file.
const manifest = JSON.parse(readFileSync(join(REPO, 'docs/art/asset-manifest.json'), 'utf8'));
const rows = new Set(manifest.map((r) => r.path).filter(Boolean));
const noRow = clips.filter((p) => !rows.has('apps/game/public' + p));
assert.deepEqual(noRow, [], `clips with no manifest row: ${noRow.join(', ')}`);
const ghostRows = [...rows].filter(
  (p) => p.startsWith('apps/game/public/audio/') && !clips.includes(p.slice('apps/game/public'.length)),
);
assert.deepEqual(ghostRows, [], `manifest rows for missing files: ${ghostRows.join(', ')}`);

// 4. Sound effects decode and are not empty. Music and ambience are long loops, so they are skipped here.
const sfx = clips.filter((p) => p.startsWith('/audio/sfx/'));
for (const p of sfx) {
  const name = basename(p, '.mp3');
  const r = spawnSync(
    'ffmpeg',
    ['-v', 'error', '-i', join(PUBLIC, p), '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-'],
    { maxBuffer: 1 << 26 },
  );
  assert.equal(r.status, 0, `${p}: ffmpeg could not decode`);
  const samples = new Int16Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.byteLength >> 1);
  if (!UI_EXEMPT.has(name)) {
    assert.ok(samples.length / RATE >= MIN_SEC, `${p}: shorter than ${MIN_SEC * 1000} ms`);
  }
  // 5. Hit clips start on the contact frame.
  if (p.startsWith('/audio/sfx/hit/')) {
    let peak = 0;
    for (const v of samples) peak = Math.max(peak, Math.abs(v));
    const first = samples.findIndex((v) => Math.abs(v) > peak * 0.1);
    assert.ok(first >= 0, `${p}: silent`);
    assert.ok(first / RATE <= HIT_ONSET_SEC, `${p}: starts ${((first / RATE) * 1000).toFixed(0)} ms in`);
  }
}

console.log(
  `check-audio ok: ${clips.length} clips, ${named.length} code references, ${sfx.length} sound effects decoded`,
);
