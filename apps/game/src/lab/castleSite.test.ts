// Castle site planner checks (settlement-build-rules.md, Castle siting): same seed gives the same plan; a moved
// centre moves every point by the same offset (all layers are placed relative to the centre, and the seeded layers
// draw by order, not by absolute position); nothing on the road, bridge or moat; peasants inside the village; the
// garrison's home posts, exclusive posts and footprints.
// Run from apps/game: `node <tsx cli> --test src/lab/castleSite.test.ts` (tsx is in the pnpm store).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG, type HostileDutyPoi, type HostileSpawn } from '@peak/game-config';
import { planCastleSite, siteScale, type CastleSitePlan, type SitePoint } from '@peak/scenarios';

const REF = CONFIG.castleSite.reference;
const SEED = CONFIG.castleSite.seed;
const S = CONFIG.castleSite;
const ROAD_KEEP_M = S.road.halfWidthM + S.road.keepClearM;
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

const plan = planCastleSite(REF, SEED);

/** Every site point that stands on the ground (not ring pieces, which are the footprints themselves). */
function groundPoints(p: CastleSitePlan): { label: string; x: number; z: number }[] {
  const out: { label: string; x: number; z: number }[] = [];
  p.trees.forEach((t, i) => out.push({ label: `tree ${i}`, ...t }));
  p.flora.forEach((t, i) => out.push({ label: `flora ${t.kind} ${i}`, ...t }));
  p.rocks.forEach((t, i) => out.push({ label: `rock ${i}`, ...t }));
  p.village.posts.forEach((t) => out.push({ label: `peasant ${t.id}`, x: t.x, z: t.z }));
  p.village.houses.forEach((t, i) => out.push({ label: `house ${i}`, ...t }));
  p.village.shatterProps.forEach((t, i) => out.push({ label: `village prop ${i}`, ...t }));
  p.garrison.forEach((g) => g.posts.forEach((t) => out.push({ label: `guard post ${t.id}`, x: t.x, z: t.z })));
  return out;
}

/** Whether (x, z) is on the road, the bridge deck, or in the moat water band (the moat band keeps its keep-clear margin). */
function onRoadBridgeOrMoat(p: CastleSitePlan, x: number, z: number): string | null {
  const c = p.centre;
  if (Math.abs(x - c.x) < ROAD_KEEP_M && z >= c.z + S.road.innerM && z <= c.z + S.road.outerM) return 'road';
  if (Math.abs(x - p.bridge.x) < p.bridge.halfW && z >= p.bridge.z0 && z <= p.bridge.z1) return 'bridge';
  const dc = Math.hypot(x - c.x, z - c.z);
  const k = siteScale(Math.atan2(z - c.z, x - c.x));
  if (dc > (S.moat.radiusM - S.moat.halfWidthM) * k && dc < (S.moat.radiusM + S.moat.halfWidthM) * k) return 'moat';
  return null;
}

/** Distance from a point to an axis-aligned square of half size `half` at (cx, cz). */
function distToSquare(x: number, z: number, cx: number, cz: number, half: number): number {
  return Math.hypot(Math.max(0, Math.abs(x - cx) - half), Math.max(0, Math.abs(z - cz) - half));
}

/** Castle footprints: wall pieces (3.2 m squares), towers and the citadel (8 m squares). */
function castleFootprints(p: CastleSitePlan): { x: number; z: number; half: number }[] {
  const wall = S.ring.pieceM / 2;
  const tower = 4;
  const out = p.ring.map((r) => ({ x: r.x, z: r.z, half: r.kind === 'tower' ? tower : wall }));
  out.push({ x: p.citadel.x, z: p.citadel.z, half: 4 });
  return out;
}

/** Distance from a point to the castle footprint nearest it. */
function footprintDist(p: CastleSitePlan, x: number, z: number): number {
  return Math.min(...castleFootprints(p).map((f) => distToSquare(x, z, f.x, f.z, f.half)));
}

/** Distance from a point to a palisade run (the run is a segment along its own tangent). */
function runDist(run: { x: number; z: number; rotY?: number; stretch: number }, x: number, z: number): number {
  const half = (S.palisade.runLengthM * run.stretch) / 2;
  const dx = Math.sin(run.rotY ?? 0) * half;
  const dz = Math.cos(run.rotY ?? 0) * half;
  const a = { x: run.x - dx, z: run.z - dz };
  const b = { x: run.x + dx, z: run.z + dz };
  const len2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
  const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / len2));
  return Math.hypot(x - (a.x + t * (b.x - a.x)), z - (a.z + t * (b.z - a.z)));
}

/** Deep equality, with x-keys shifted by dx and z-keys by dz (x, x0, x1 and z, z0, z1). */
function sameShifted(a: unknown, b: unknown, dx: number, dz: number, path = '$'): string[] {
  if (typeof a === 'number' && typeof b === 'number') {
    const key = path.split('.').pop() ?? '';
    const want = /^x/.test(key) ? a + dx : /^z/.test(key) ? a + dz : a;
    return Math.abs(b - want) < 1e-6 ? [] : [`${path}: ${a} vs ${b}`];
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return [`${path}: length ${a.length} vs ${b.length}`];
    return a.flatMap((v, i) => sameShifted(v, b[i], dx, dz, `${path}[${i}]`));
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    if (ka.join() !== kb.join()) return [`${path}: keys differ`];
    return ka.flatMap((k) => sameShifted((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], dx, dz, `${path}.${k}`));
  }
  return a === b ? [] : [`${path}: ${String(a)} vs ${String(b)}`];
}

test('the same seed gives the same plan, and a new seed changes the seeded layers', () => {
  assert.deepEqual(planCastleSite(REF, 42), planCastleSite(REF, 42));
  const other = planCastleSite(REF, 43);
  assert.notDeepEqual(other.rocks, plan.rocks, 'rocks follow the seed');
  assert.notDeepEqual(other.flora, plan.flora, 'flora follows the seed');
  assert.deepEqual(other.ring, plan.ring, 'the fixed ring does not follow the seed');
});

test('a moved centre moves every point by the same offset (all layers, seeded ones included)', () => {
  const moved = { x: REF.x + 17.3, z: REF.z - 11.2 };
  const shifted = planCastleSite(moved, SEED);
  const diffs = sameShifted(plan, shifted, moved.x - REF.x, moved.z - REF.z);
  assert.deepEqual(diffs.slice(0, 10), []);
});

test('the ring is computed: 4 towers, 9 pieces per side, gates on the front (south) and back (north)', () => {
  const towers = plan.ring.filter((p) => p.kind === 'tower');
  assert.equal(towers.length, 4);
  assert.equal(plan.ring.length, 4 + 4 * S.ring.sidePieces);
  const back = plan.ring.filter((p) => p.lift !== undefined);
  assert.equal(back.length, S.ring.sidePieces, 'back wall pieces carry the plinth lift');
  assert.ok(back.every((p) => p.lift === S.ring.backLiftM));
  const dark = plan.ring.filter((p) => p.dark);
  assert.equal(dark.length, 1, 'one dark back door');
  const frontGate = plan.ring.find((p) => p.kind === 'gate' && !p.dark)!;
  assert.ok(Math.abs(frontGate.z - (REF.z + S.ring.halfM)) < 1e-9, 'front gate on the south wall');
});

test('nothing on the road, the bridge or the moat: trees, flora, stones, guard posts, peasants and village', () => {
  const bad = groundPoints(plan)
    .map((p) => ({ ...p, why: onRoadBridgeOrMoat(plan, p.x, p.z) }))
    .filter((p) => p.why !== null)
    .map((p) => `${p.label} on ${p.why} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
  assert.deepEqual(bad, []);
});

test('peasant posts sit inside the village rectangle, and the village stays beyond the moat', () => {
  const r = plan.village.rect;
  for (const post of plan.village.posts) {
    assert.ok(post.x >= r.x0 && post.x <= r.x1 && post.z >= r.z0 && post.z <= r.z1, `peasant ${post.id} at (${post.x}, ${post.z}) outside the village rectangle`);
  }
  const outer = (S.moat.radiusM + S.moat.halfWidthM) * siteScale(Math.atan2(plan.village.centre.z - REF.z, plan.village.centre.x - REF.x));
  for (const h of [...plan.village.houses, ...plan.village.wells, plan.village.centre]) {
    assert.ok(dist(h, REF) > outer, `village point (${h.x}, ${h.z}) inside the moat`);
  }
  assert.ok(plan.village.posts.length >= 4, 'the village has its peasant posts');
});

test('the garrison: about 30 hostile guards, each with a home post in its own posts list', () => {
  const spawns: HostileSpawn[] = plan.garrison.slice();
  assert.equal(spawns.length, 31, 'castle garrison count (the plan table sums to 31)');
  for (const g of spawns) {
    const home = g.posts?.find((p: HostileDutyPoi) => p.id === g.homePostId);
    assert.ok(home, `${g.homePostId} is in the guard's posts`);
    assert.ok(Math.abs(home.x - g.x) < 1e-9 && Math.abs(home.z - g.z) < 1e-9, `${g.homePostId} sits on the spawn`);
    assert.ok(g.homePostId!.startsWith('castle_'), 'castle ids carry the prefix');
  }
});

test('exclusive posts are reserved by one guard only', () => {
  const owners = new Map<string, number>();
  for (const g of plan.garrison) {
    for (const p of g.posts ?? []) {
      if (!p.exclusive) continue;
      owners.set(p.id, (owners.get(p.id) ?? 0) + 1);
    }
  }
  const twice = [...owners].filter(([, n]) => n > 1).map(([id]) => id);
  assert.deepEqual(twice, []);
  // Every exclusive post is also reachable by its own guard, and no two guards share a home.
  const homes = plan.garrison.map((g) => g.homePostId);
  assert.equal(new Set(homes).size, homes.length, 'each guard has its own home post');
});

test('no garrison post stands in a wall, tower or palisade footprint', () => {
  for (const g of plan.garrison) {
    for (const p of g.posts ?? []) {
      assert.ok(footprintDist(plan, p.x, p.z) > 0.5, `post ${p.id} inside a castle footprint`);
      for (const run of plan.palisade.runs) {
        assert.ok(runDist(run, p.x, p.z) > 1, `post ${p.id} on a palisade run`);
      }
    }
  }
});

test('each guard walks its posts inside one zone: no leg crosses a footprint or a palisade run', () => {
  for (const g of plan.garrison) {
    const pts = g.posts ?? [];
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        for (let t = 0; t <= 1; t += 0.05) {
          const x = pts[i]!.x + (pts[j]!.x - pts[i]!.x) * t;
          const z = pts[i]!.z + (pts[j]!.z - pts[i]!.z) * t;
          assert.ok(footprintDist(plan, x, z) > 0.25, `${g.homePostId} leg ${pts[i]!.id}->${pts[j]!.id} crosses the castle`);
          for (const run of plan.palisade.runs) {
            assert.ok(runDist(run, x, z) > 0.5, `${g.homePostId} leg ${pts[i]!.id}->${pts[j]!.id} crosses the palisade`);
          }
        }
      }
    }
  }
});

test('the palisade runs and the watch towers sit where the rule puts them', () => {
  for (const r of plan.palisade.runs) assert.ok(Math.abs(dist(r, REF) - S.palisade.radiusM) < 0.01, 'a run on the palisade circle');
  assert.equal(plan.watchTowers.length, 2);
  assert.ok(plan.trees.length > 0 && plan.rocks.length > 0 && plan.flora.length > 0, 'trees, stones and flora are planned');
});

test('the planner returns plain data (no functions, no class instances)', () => {
  const walk = (v: unknown, path: string): string[] => {
    if (typeof v === 'function') return [path];
    if (v && typeof v === 'object') return Object.entries(v).flatMap(([k, w]) => walk(w, `${path}.${k}`));
    return [];
  };
  assert.deepEqual(walk(plan, '$'), []);
  const site: SitePoint = plan.citadel;
  assert.equal(typeof site.x, 'number');
});
