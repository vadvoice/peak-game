// Watch towers rule (settlement-build-rules.md, Castle siting): two towers on either side of the castle road,
// midway between the bridge start and the palisade gate, spaced as configured. Run:
// `pnpm exec tsx --test src/lab/labWatchTowers.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG } from '@peak/game-config';
import { LAB_SCENES, palisadeRing, watchTowerPoints } from '@peak/scenarios';

const CENTRE = { x: 3, z: -150 };
const S = CONFIG.castleSite;
const towers = watchTowerPoints(CENTRE);
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

test('two towers, spaced across the road by the configured distance', () => {
  assert.equal(towers.length, 2);
  assert.ok(Math.abs(dist(towers[0]!, towers[1]!) - S.watchTowers.spacingM) < 0.01, 'towers spaced as configured');
  assert.ok(towers[0]!.x < CENTRE.x && towers[1]!.x > CENTRE.x, 'one tower on each side of the road');
  assert.ok(Math.abs(towers[0]!.z - towers[1]!.z) < 0.01, 'the towers stand level with each other');
});

test('the towers sit midway between the bridge start and the palisade', () => {
  const mid = (S.bridgeStartM + S.palisade.radiusM) / 2;
  const r = towers[0]!.z - CENTRE.z;
  assert.ok(Math.abs(r - mid) < 0.01, `tower radius ${r.toFixed(2)} vs midpoint ${mid}`);
  assert.ok(r > S.palisade.radiusM && r < S.bridgeStartM, 'between the palisade gate and the bridge');
});

test('the towers clear the road and the palisade ring', () => {
  const ring = palisadeRing(CENTRE);
  for (const t of towers) {
    assert.ok(Math.abs(t.x - CENTRE.x) >= 5, `tower at x ${t.x} sits too close to the road`);
    for (const r of ring.runs) assert.ok(dist(t, r) > 6, `tower at (${t.x}, ${t.z}) too close to a palisade run`);
  }
});

test('the lab layout places the towers as breakable watchtowers', () => {
  const towersLayout = (LAB_SCENES.destruction as unknown as { towers: { x: number; z: number }[] }).towers;
  for (const t of towers) {
    assert.ok(towersLayout.some((p) => dist(p, t) < 0.01), `lab towers list misses (${t.x}, ${t.z})`);
  }
});
