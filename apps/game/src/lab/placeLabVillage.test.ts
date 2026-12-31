// Lab village layout checks, on the scenario and config data only (no three, no Rapier).
// Run: `pnpm exec tsx --test src/lab/placeLabVillage.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG } from '@peak/game-config';
import { LAB_VILLAGE } from '@peak/scenarios';

const site = CONFIG.castleSite;
const CASTLE_Z = -150;
const CASTLE_X = 3;
const SPACING_M = 1.5;
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

test('every village house and shatter prop is at least 1.5 m from every other', () => {
  const pts = [...LAB_VILLAGE.houses, ...LAB_VILLAGE.shatterProps];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      assert.ok(dist(pts[i]!, pts[j]!) >= SPACING_M, `items ${i} and ${j} are ${dist(pts[i]!, pts[j]!).toFixed(2)} m apart`);
    }
  }
});

test('bridge deck spans the moat band: starts at or before the inner edge, ends at or after the outer edge', () => {
  const inner = site.moat.radiusM - site.moat.halfWidthM;
  const outer = site.moat.radiusM + site.moat.halfWidthM;
  assert.ok(site.bridgeStartM <= inner, `bridge start ${site.bridgeStartM} m must reach the moat inner edge ${inner} m`);
  assert.ok(site.bridgeEndM >= outer, `bridge end ${site.bridgeEndM} m must reach the moat outer edge ${outer} m`);
  assert.ok(site.bridgeStartM > site.hillFootM, 'bridge starts beyond the hill foot');
  assert.ok(site.bridgeEndM - site.bridgeStartM < 2 * site.moat.radiusM, 'bridge is shorter than the moat diameter');
});

test('every wheat field rectangle is outside the bridge x band', () => {
  const lo = CASTLE_X - site.bridgeHalfWidthM;
  const hi = CASTLE_X + site.bridgeHalfWidthM;
  for (const f of LAB_VILLAGE.fields) {
    const overlaps = f.x1 >= lo && f.x0 <= hi;
    assert.ok(!overlaps, `field x ${f.x0}..${f.x1} overlaps the bridge band ${lo}..${hi}`);
  }
});

test('village centre and bridge sit on the lab castle axis as configured', () => {
  assert.equal(LAB_VILLAGE.centre.x, site.villageCentre.x);
  assert.equal(LAB_VILLAGE.centre.z, site.villageCentre.z);
  assert.ok(CASTLE_Z + site.bridgeEndM < LAB_VILLAGE.centre.z, 'the bridge lands before the village centre');
});
