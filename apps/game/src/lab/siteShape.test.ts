// Castle site outline checks: apron past the corner towers, ring order, and the village and bridge clear of the moat band.
// Run: `pnpm exec tsx --test src/lab/siteShape.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG } from '@peak/game-config';
import { LAB_VILLAGE } from '@peak/scenarios';
import { BRIDGE_BEARING, siteScale } from '@peak/scenarios';

const site = CONFIG.castleSite;
const CASTLE = { x: 3, z: -150 };
/** Corner tower outer reach from the castle centre: 18.4 m to the tower centre plus a 4 m half width, on the diagonal. */
const CORNER_REACH_M = Math.hypot(18.4 + 4, 18.4 + 4);
const STEP = 0.01;

/** Bearings in radians, every STEP. */
function bearings(): number[] {
  const out: number[] = [];
  for (let t = 0; t < Math.PI * 2; t += STEP) out.push(t);
  return out;
}

test('the outline is not round: its radius varies with bearing', () => {
  const scales = bearings().map(siteScale);
  assert.ok(Math.max(...scales) - Math.min(...scales) > 0.05, 'outline varies');
});

test('the apron past the corner towers stays at least apronMinM at every bearing', () => {
  for (const t of bearings()) {
    const apron = site.flatTopM * siteScale(t) - CORNER_REACH_M;
    assert.ok(apron >= site.apronMinM, `apron ${apron.toFixed(2)} m at bearing ${t.toFixed(2)}`);
  }
});

test('rings keep their order at every bearing: flat top inside the hill foot, foot inside the moat', () => {
  for (const t of bearings()) {
    const k = siteScale(t);
    assert.ok(site.flatTopM * k < site.hillFootM * k, 'flat top inside the foot');
    assert.ok(site.hillFootM * k < (site.moat.radiusM - site.moat.halfWidthM) * k, 'foot inside the moat');
  }
});

test('the village objects and field corners stay out of the moat band', () => {
  const points: { label: string; x: number; z: number }[] = [
    ...LAB_VILLAGE.houses.map((p, i) => ({ label: `house ${i}`, ...p })),
    ...LAB_VILLAGE.wells.map((p, i) => ({ label: `well ${i}`, ...p })),
    ...LAB_VILLAGE.fields.flatMap((f, i) => [
      { label: `field ${i} a`, x: f.x0, z: f.z0 },
      { label: `field ${i} b`, x: f.x1, z: f.z1 },
    ]),
  ];
  for (const p of points) {
    const dx = p.x - CASTLE.x;
    const dz = p.z - CASTLE.z;
    const r = Math.hypot(dx, dz);
    const theta = Math.atan2(dz, dx);
    const k = siteScale(theta);
    const inner = (site.moat.radiusM - site.moat.halfWidthM) * k;
    const outer = (site.moat.radiusM + site.moat.halfWidthM) * k;
    assert.ok(r < inner - 1 || r > outer + 1, `${p.label} at radius ${r.toFixed(1)} sits in the moat band ${inner.toFixed(1)}..${outer.toFixed(1)}`);
  }
});

test('the bridge deck crosses the moat band at its bearing', () => {
  const k = siteScale(BRIDGE_BEARING);
  const inner = (site.moat.radiusM - site.moat.halfWidthM) * k;
  const outer = (site.moat.radiusM + site.moat.halfWidthM) * k;
  assert.ok(site.bridgeStartM * k <= inner, 'deck starts at or before the inner moat edge');
  assert.ok(site.bridgeEndM * k >= outer, 'deck ends at or after the outer moat edge');
});
