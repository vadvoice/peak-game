// Castle flora rule (settlement-build-rules.md, Castle siting): plants stay off the road, bridge, castle pieces,
// palisade and water; bushes keep apart; mushrooms stay on the slope; a seed gives the same flora every load.
// Run: `pnpm exec tsx --test src/lab/labFloraPlan.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG } from '@peak/game-config';
import { planLabFlora, siteScale, type FloraInput } from '@peak/scenarios';

const CENTRE = { x: 3, z: -150 };
const S = CONFIG.castleSite;
const cfg = S.flora;

function lcg(seed0: number): () => number {
  let seed = seed0;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function plan(blocked: FloraInput['blocked'] = () => false, seed = 0x9e37) {
  return planLabFlora({ centre: CENTRE, blocked, rand: lcg(seed) });
}

test('the planner fills each kind to its configured count when nothing is blocked', () => {
  const p = plan();
  const count = (k: string) => p.filter((q) => q.kind === k).length;
  assert.equal(count('grass'), cfg.grass + cfg.roadsideGrass);
  assert.equal(count('bush'), cfg.bushes);
  const flowers = p.filter((q) => q.kind.startsWith('flower')).length;
  assert.ok(flowers >= cfg.flowerPatches * cfg.flowersPerPatch * 0.9, `flowers ${flowers}`);
  assert.ok(count('mushroom') >= cfg.mushroomGroups * 2 * 0.9, `mushrooms ${count('mushroom')}`);
});

test('nothing is planted inside the palisade ring or on the moat water', () => {
  const dist = (q: { x: number; z: number }) => Math.hypot(q.x - CENTRE.x, q.z - CENTRE.z);
  for (const q of plan()) {
    const d = dist(q);
    assert.ok(d > S.palisade.radiusM, `${q.kind} at r ${d.toFixed(1)} is inside the palisade`);
    const k = siteScale(Math.atan2(q.z - CENTRE.z, q.x - CENTRE.x));
    const inMoat = d > (S.moat.radiusM - S.moat.halfWidthM) * k && d < (S.moat.radiusM + S.moat.halfWidthM) * k;
    assert.ok(!inMoat, `${q.kind} at r ${d.toFixed(1)} is in the moat`);
  }
});

test('mushroom groups stay on the hill slope', () => {
  for (const q of plan().filter((p) => p.kind === 'mushroom')) {
    const d = Math.hypot(q.x - CENTRE.x, q.z - CENTRE.z);
    const k = siteScale(Math.atan2(q.z - CENTRE.z, q.x - CENTRE.x));
    assert.ok(d >= S.flatTopM * k - 3 && d <= S.hillFootM * k + 3, `mushroom at r ${d.toFixed(1)} off the slope`);
  }
});

test('blocked ground stays empty', () => {
  const blocked = (x: number) => x > CENTRE.x - 4;
  for (const q of plan(blocked)) assert.ok(!blocked(q.x, q.z), `${q.kind} at (${q.x.toFixed(1)}, ${q.z.toFixed(1)}) on blocked ground`);
});

test('bushes keep their spacing', () => {
  const bushes = plan().filter((p) => p.kind === 'bush');
  for (let i = 0; i < bushes.length; i++) {
    for (let j = i + 1; j < bushes.length; j++) {
      const d = Math.hypot(bushes[i]!.x - bushes[j]!.x, bushes[i]!.z - bushes[j]!.z);
      assert.ok(d >= 3 - 1e-9, `bushes ${i}/${j} only ${d.toFixed(2)} m apart`);
    }
  }
});

test('the same seed gives the same flora', () => {
  assert.deepEqual(plan(undefined, 42), plan(undefined, 42));
});

test('plants gather beside the castle road, in the roadside band', () => {
  const road = CONFIG.castleSite.roadside;
  const near = plan().filter(
    (p) => Math.abs(p.x - CENTRE.x) <= road.offsetM + 2 && p.z - CENTRE.z >= road.fromM - 1 && p.z - CENTRE.z <= road.toM + 1,
  );
  assert.ok(near.length >= cfg.roadsideGrass * 0.8, `only ${near.length} plants beside the road`);
});
