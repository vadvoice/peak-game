// Regression gate for the architecture work. Runs the pure (no browser) checks and the type check,
// compares each result with docs/architecture/gate-baseline.json, and fails on any new failure.
// Browser checks (check-lab, check-strip-houses, check-castle-strip, check-fight-parity, check-cannon-break)
// are NOT run here: they need a headless browser, which the user runs by hand after the refactor.
// Usage: node scripts/check-gate.mjs [--update-baseline]
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const gameDir = resolve(here, '..');
const repoRoot = resolve(gameDir, '../..');
const baselinePath = join(repoRoot, 'docs/architecture/gate-baseline.json');
const updateBaseline = process.argv.includes('--update-baseline');

/** Pure checks: plain Node, no browser, no dev server. */
const PURE_CHECKS = [
  'check-audio',
  'check-batch-c',
  'check-bridge-deck',
  'check-camera',
  'check-castle',
  'check-chaos',
  'check-charge-set',
  'check-chips',
  'check-coop-breakable-wrap',
  'check-coop-hud',
  'check-crop-mow',
  'check-devtools',
  'check-dust-pool',
  'check-dust',
  'check-eagle-rig',
  'check-eagle-sfx',
  'check-eagle-strike',
  'check-feature-overlap',
  'check-generated-budget',
  'check-generated-terrain',
  'check-help',
  'check-hero-commands',
  'check-hit-feedback',
  'check-hopak',
  'check-house-layout',
  'check-kick-props',
  'check-mission-breakables',
  'check-mission-build',
  'check-mission-gen',
  'check-mission-objective',
  'check-mission-rules',
  'check-mission-spec',
  'check-noise-lure',
  'check-overworld-coop',
  'check-overworld',
  'check-pack-tactics',
  'check-projectile-hits',
  'check-pursuit',
  'check-remote-downed',
  'check-remote-fx',
  'check-revenge',
  'check-rock',
  'check-rubble',
  'check-seeded-outcomes',
  'check-shuffle-bag',
  'check-sit',
  'check-skill-wheel-shimmer',
  'check-skill-wheel',
  'check-sky-birds',
  'check-stamina',
  'check-standalone-world',
  'check-strip-coverage',
  'check-support-graph',
  'check-topple',
  'check-traveller-routes',
  'check-vault-ghosts',
];

/** Type check of every workspace package the game depends on. */
const TYPE_CHECKS = [
  ['apps/game', ['tsc', '--noEmit']],
  ['apps/api', ['tsc', '--noEmit', '-p', 'tsconfig.json']],
  ['packages/sim', ['tsc', '--noEmit', '-p', 'tsconfig.json']],
  ['packages/game-config', ['tsc', '--noEmit', '-p', 'tsconfig.json']],
  ['packages/scenarios', ['tsc', '--noEmit', '-p', 'tsconfig.json']],
  ['packages/contracts', ['tsc', '--noEmit', '-p', 'tsconfig.json']],
];

function run(cwd, args) {
  const r = spawnSync(args[0], args.slice(1), { cwd, encoding: 'utf8', timeout: 600_000 });
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

const results = {};

for (const [dir, args] of TYPE_CHECKS) {
  const r = run(join(repoRoot, dir), ['npx', ...args]);
  results[`types:${dir}`] = r.ok ? 'pass' : 'fail';
  if (!r.ok) console.log(`--- types:${dir}\n${r.out.slice(-1500)}`);
}

const layers = run(gameDir, ['node', 'scripts/check-layers.mjs', '--strict']);
results['layers'] = layers.ok ? 'pass' : 'fail';
if (!layers.ok) console.log(layers.out);

for (const name of PURE_CHECKS) {
  const r = run(gameDir, ['node', `scripts/${name}.mjs`]);
  results[name] = r.ok ? 'pass' : 'fail';
}

if (updateBaseline) {
  writeFileSync(baselinePath, JSON.stringify({ note: 'Gate results at the start of the architecture work. A pass may not become a fail.', results }, null, 2) + '\n');
  console.log(`gate baseline written (${Object.keys(results).length} entries)`);
  process.exit(0);
}

let baseline = {};
try {
  baseline = JSON.parse(readFileSync(baselinePath, 'utf8')).results;
} catch {
  console.log('no gate baseline; run with --update-baseline');
}

const regressions = Object.keys(results).filter((k) => results[k] === 'fail' && baseline[k] !== 'fail');
const fixed = Object.keys(results).filter((k) => results[k] === 'pass' && baseline[k] === 'fail');
const failing = Object.keys(results).filter((k) => results[k] === 'fail');

console.log(`gate: ${Object.keys(results).length - failing.length} pass, ${failing.length} fail`);
if (failing.length) console.log(`known/failing: ${failing.join(', ')}`);
if (fixed.length) console.log(`now passing (was failing): ${fixed.join(', ')}`);
if (regressions.length) {
  console.log(`REGRESSIONS: ${regressions.join(', ')}`);
  process.exit(1);
}
console.log('no regressions against baseline');
