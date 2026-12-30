#!/usr/bin/env node
/**
 * Node-only self-check for the hold_gate objective (`node scripts/check-mission-objective.mjs` from apps/game).
 *
 * Fort garrison selection: garrison units whose home post is a fort post slot, and only those.
 * The lab hostile index equals the spec.garrison index (toLabScene keeps the order).
 * Win rule: won once every fort garrison hostile is down, not before, and a respawn re-opens it.
 * Last line: CHECK-MISSION-OBJECTIVE ok | FAIL.
 */
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const failures = [];
function check(label, fn) {
  try {
    fn();
  } catch (err) {
    failures.push(`${label}: ${err.message ?? err}`);
  }
}

const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { generateMapSpec } = await vite.ssrLoadModule('@peak/scenarios');
  const { createObjective, fortGarrisonIndexes } = await vite.ssrLoadModule('/src/mission/objectives/holdGate.ts');
  const { toLabScene } = await vite.ssrLoadModule('/src/mission/build/toLabScene.ts');

  for (const seed of [1, 2, 3, 42]) {
    const spec = generateMapSpec('wild-field', seed, () => {});
    check(`seed ${seed} fort garrison`, () => {
      const fort = spec.pois.find((p) => p.kind === 'fort');
      const posts = new Set(fort.slots.filter((s) => s.role === 'post').map((s) => s.id));
      const idx = fortGarrisonIndexes(spec);
      assert.ok(idx.length >= 1, 'no fort garrison');
      for (const i of idx) assert.ok(posts.has(spec.garrison[i].homePostId), `index ${i} is not on a fort post`);
      assert.equal(idx.length, spec.garrison.length, 'every generated garrison unit sits on the fort');
    });
    check(`seed ${seed} lab order`, () => {
      const scene = toLabScene(spec);
      assert.deepEqual(
        scene.hostiles.map((h) => h.homePostId),
        spec.garrison.map((g) => g.homePostId),
        'lab hostiles must follow spec.garrison order',
      );
    });
  }

  const spec = generateMapSpec('wild-field', 2, () => {});
  const fortIdx = fortGarrisonIndexes(spec);
  const outsider = spec.garrison.length; // an extra non-fort unit, appended after the fort ones
  const withOutsider = { ...spec, garrison: [...spec.garrison, { x: 0, z: 0, archetype: 'lightRaider', homePostId: 'not_a_post' }] };
  check('non-fort garrison excluded', () => {
    assert.ok(!fortGarrisonIndexes(withOutsider).includes(outsider));
    assert.equal(fortGarrisonIndexes(withOutsider).length, fortIdx.length);
  });

  check('win rule', () => {
    const obj = createObjective(spec);
    assert.equal(obj.won, false, 'won at start');
    obj.onHostileState(outsider, false);
    assert.equal(obj.won, false, 'non-fort kill must not win');
    fortIdx.slice(0, -1).forEach((i) => obj.onHostileState(i, false));
    assert.equal(obj.won, false, 'one fort hostile still up');
    obj.onHostileState(fortIdx.at(-1), false);
    assert.equal(obj.won, true, 'all fort down should win');
    obj.onHostileState(fortIdx[0], true);
    assert.equal(obj.won, false, 'respawn re-opens the objective');
  });

  check('no fort garrison throws', () => {
    const empty = { ...spec, garrison: spec.garrison.filter((g) => !fortIdx.includes(spec.garrison.indexOf(g))) };
    assert.throws(() => createObjective(empty), /no fort garrison/);
  });
} finally {
  await vite.close();
}

if (failures.length) {
  for (const f of failures) console.error(`  - ${f}`);
  console.log('CHECK-MISSION-OBJECTIVE FAIL');
  process.exit(1);
}
console.log('CHECK-MISSION-OBJECTIVE ok');
process.exit(0);
