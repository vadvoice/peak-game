#!/usr/bin/env node
/**
 * Node-only self-check for three mission rules (`node scripts/check-mission-rules.mjs` from apps/game):
 *  1. Relied-on breakables: khutir and camp breakables stand within the chaos radius of the start, over 300 seeds.
 *  2. Gate: the objective gate is an open approach inside the fort yard; a blocked gate is refused by hold_gate.
 *  3. Mist: the mood's mist flag reaches the atmosphere fog through scene.userData.mistInHollows (source wiring).
 * Last line: CHECK-MISSION-RULES ok | FAIL.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = resolve(appRoot, '../..');
const failures = [];
function check(label, fn) {
  try {
    fn();
  } catch (err) {
    failures.push(`${label}: ${err.message ?? err}`);
  }
}

const vite = await createServer({ root: appRoot, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { generateMapSpec, validateMapSpec, gateBlockers, moodFor } = await vite.ssrLoadModule('@peak/scenarios');
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const { createObjective } = await vite.ssrLoadModule('/src/mission/objectives/holdGate.ts');
  const far = CONFIG.destructionPilot.chaos.farM;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const quiet = () => {};
  const NEAR_KINDS = ['khutir', 'camp'];
  const owned = (spec, o) =>
    spec.pois.find((p) => NEAR_KINDS.includes(p.kind) && Math.abs(o.x - p.x) <= p.footprint.halfXM && Math.abs(o.z - p.z) <= p.footprint.halfZM);

  // 1. Relied-on breakables inside the chaos radius, every seed.
  const SEEDS = 300;
  let relied = 0;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const spec = generateMapSpec('wild-field', seed, quiet);
    check(`seed ${seed} relied breakables`, () => {
      assert.deepEqual(validateMapSpec(spec).filter((f) => f.rule === 'relied-breakable-near'), []);
      for (const o of spec.objects) {
        if (o.kind === 'campfire' || o.kind === 'rock' || !owned(spec, o)) continue;
        relied += 1;
        assert.ok(dist(o, spec.start) <= far, `${o.kind} at (${o.x}, ${o.z}) is ${dist(o, spec.start).toFixed(1)} m out (max ${far})`);
      }
    });
  }
  check('relied breakables exist', () => assert.ok(relied > 0, 'no khutir or camp breakable found'));
  check('relied-breakable-near catches a far crate', () => {
    const spec = structuredClone(generateMapSpec('wild-field', 1, quiet));
    // Move the whole khutir (its footprint and the objects inside it) out past the radius.
    const khutir = spec.pois.find((p) => p.kind === 'khutir');
    const dz = far + 10 - khutir.z;
    const inBox = (o) => Math.abs(o.x - khutir.x) <= khutir.footprint.halfXM && Math.abs(o.z - khutir.z) <= khutir.footprint.halfZM;
    const mine = spec.objects.filter(inBox);
    khutir.z += dz;
    for (const o of mine) o.z += dz;
    assert.ok(validateMapSpec(spec).some((f) => f.rule === 'relied-breakable-near'), 'far khutir crate not caught');
  });

  // 2. Gate: open approach, validated, and refused by hold_gate when blocked.
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const spec = generateMapSpec('wild-field', seed, quiet);
    check(`seed ${seed} gate open`, () => {
      assert.deepEqual(gateBlockers(spec), [], 'gate blocked');
      assert.ok(validateMapSpec(spec).every((f) => f.rule !== 'gate-clear'), 'gate-clear failed');
    });
  }
  check('gate-clear catches an object at the gate', () => {
    const spec = structuredClone(generateMapSpec('wild-field', 1, quiet));
    const g = spec.objective.gate;
    spec.objects.push({ kind: 'barrel', x: g.x + 1, z: g.z + 1, rotY: 0 });
    assert.ok(validateMapSpec(spec).some((f) => f.rule === 'gate-clear'), 'blocked gate not caught');
  });
  check('hold_gate refuses a blocked gate', () => {
    const spec = structuredClone(generateMapSpec('wild-field', 1, quiet));
    const g = spec.objective.gate;
    spec.objects.push({ kind: 'barrel', x: g.x, z: g.z + 1, rotY: 0 });
    assert.throws(() => createObjective(spec), /blocks the gate/);
  });

  // 3. Mist: the flag follows the region; the atmosphere reads it (source check, the fog needs a browser).
  check('mist flag by region', () => {
    const spec = generateMapSpec('wild-field', 1, quiet);
    assert.equal(moodFor({ ...spec, regionId: 'forest-steppe' }).mistInHollows, true);
    assert.equal(moodFor({ ...spec, regionId: 'steppe' }).mistInHollows, false);
  });
  check('mist wired to atmosphere fog', () => {
    const atmo = readFileSync(resolve(appRoot, 'src/rendering/atmosphere.ts'), 'utf8');
    const terrain = readFileSync(resolve(appRoot, 'src/mission/build/terrain.ts'), 'utf8');
    assert.match(atmo, /scene\.userData\.mistInHollows\) out \*= .*MISSION_LIFE\.mist\.densityMul/, 'fog does not read the mist flag');
    assert.match(terrain, /scene\.userData\.mistInHollows = moodFor\(spec\)\.mistInHollows/, 'terrain does not set the mist flag');
    assert.ok(repoRoot.length > 0);
  });
} finally {
  await vite.close();
}

if (failures.length) {
  for (const f of failures) console.error(`  - ${f}`);
  console.log('CHECK-MISSION-RULES FAIL');
  process.exit(1);
}
console.log('CHECK-MISSION-RULES ok');
process.exit(0);
