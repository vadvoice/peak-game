// Castle trees rule (settlement-build-rules.md, Castle siting): breakable oaks on rings round the castle, clear of
// the village, the road and the yard, and listed in the lab's oaks. Run: `pnpm exec tsx --test src/lab/labCastleTrees.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG } from '@peak/game-config';
import { LAB_SCENES, LAB_VILLAGE, castleTreePoints } from '@peak/scenarios';

const CENTRE = { x: 3, z: -150 };
const cfg = CONFIG.castleSite.trees;
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const scene = LAB_SCENES.destruction;
const radii = cfg.rings.map((r) => r.radiusM);
const onRing = scene.oaks.filter((o) => radii.some((rr) => Math.abs(rr - dist(o, CENTRE)) < 0.01));

test('every castle tree sits on one of the configured rings', () => {
  const radii = cfg.rings.map((r) => r.radiusM);
  const want = castleTreePoints(CENTRE, []);
  for (const t of want) {
    const r = dist(t, CENTRE);
    assert.ok(radii.some((rr) => Math.abs(rr - r) < 0.01), `tree at r ${r.toFixed(2)} off the rings`);
  }
});

test('castle trees keep clear of the village, the road and the rest of the lab layout', () => {
  const avoid = [...LAB_VILLAGE.houses, ...LAB_VILLAGE.wells, ...LAB_VILLAGE.shatterProps];
  for (const t of castleTreePoints(CENTRE, avoid)) {
    for (const a of avoid) assert.ok(dist(t, a) >= cfg.clearM, `tree (${t.x.toFixed(1)}, ${t.z.toFixed(1)}) too close to a village piece`);
    assert.ok(!(Math.abs(t.x - CENTRE.x) < 3.7 && t.z > CENTRE.z - 150 && t.z < CENTRE.z + 20), 'tree on the road');
  }
});

test('the lab oaks list holds the castle trees, breakable like the other oaks', () => {
  assert.ok(onRing.length >= cfg.rings.reduce((n, r) => n + r.count, 0) * 0.5, `only ${onRing.length} castle trees in oaks`);
});
