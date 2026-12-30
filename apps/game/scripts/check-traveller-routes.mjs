#!/usr/bin/env node
/**
 * Self-check for traveller loops (mission/features/routes.ts): `node apps/game/scripts/check-traveller-routes.mjs`.
 * Node only, no browser. Over the wild-field seeds: each routed walker stays on the road shoulder (beside the road,
 * not on it), off the river bed and out of every yard and settlement; its loop closes; the walk is continuous
 * (no frame step beyond speed x dt); the heading faces the direction of travel; and no seed routes more than
 * MISSION_LIFE.travellers.routedMax walkers.
 * Last line: check-traveller-routes: ok | FAIL: <reason> (assertion message).
 */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = resolve(appRoot, '../..');
const missionIndex = resolve(repoRoot, 'packages/scenarios/src/mission/index.ts');
const missionMath = resolve(repoRoot, 'packages/scenarios/src/mission/math.ts');
const gameConfigIndex = resolve(repoRoot, 'packages/game-config/src/index.ts');
const TEMPLATE = 'wild-field';
const SEEDS = 300;
const FRAME_DT = 1 / 60;
const quiet = () => {};

const vite = await createServer({ root: appRoot, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { generateMapSpec, planFeatures, pointOnRoute } = await vite.ssrLoadModule(missionIndex);
  const { distPointPolyline, dist } = await vite.ssrLoadModule(missionMath);
  const { CONFIG, MISSION_LIFE } = await vite.ssrLoadModule(gameConfigIndex);
  const fc = CONFIG.missionFeatures;
  const lifeT = MISSION_LIFE.travellers;

  let loops = 0;
  let walkers = 0;
  let seedsRouted = 0;
  let maxPerSeed = 0;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const spec = generateMapSpec(TEMPLATE, seed, quiet);
    const travellers = planFeatures(spec).find((l) => l.kind === 'travellers')?.pieces ?? [];
    const routedPieces = travellers.filter((p) => p.route);
    assert.ok(routedPieces.length <= lifeT.routedMax, `seed ${seed}: ${routedPieces.length} routed walkers, cap ${lifeT.routedMax}`);
    if (routedPieces.length > 0) seedsRouted += 1;
    maxPerSeed = Math.max(maxPerSeed, routedPieces.length);
    walkers += routedPieces.length;
    // Members of one loop share the points array (by reference, as planned).
    const byLoop = new Map();
    for (const p of routedPieces) byLoop.set(p.route.points, [...(byLoop.get(p.route.points) ?? []), p]);
    for (const [pts, members] of byLoop) {
      loops += 1;
      const route = { points: pts, speedMps: members[0].route.speedMps, startM: 0 };
      const speed = route.speedMps;
      assert.ok(pts.length >= 4, `seed ${seed}: loop with ${pts.length} points`);
      // Shoulder band: openSpot keeps every point at least 0.5 m off the road; the offset is at most the shoulder max (mitre allowance 1 m).
      for (const q of pts) {
        const d = distPointPolyline(q, spec.road.points);
        assert.ok(d >= spec.road.halfWidthM + 0.5 - 1e-6 && d <= spec.road.halfWidthM + lifeT.shoulderM[1] + 1, `seed ${seed}: loop point ${d.toFixed(2)} m from the road centre`);
        if (spec.river) assert.ok(distPointPolyline(q, spec.river.centreline) >= spec.river.halfWidthM + fc.riverMarginM, `seed ${seed}: loop point in the river`);
        for (const poi of spec.pois) {
          assert.ok(!(Math.abs(q.x - poi.x) <= poi.footprint.halfXM + fc.yardMarginM && Math.abs(q.z - poi.z) <= poi.footprint.halfZM + fc.yardMarginM), `seed ${seed}: loop point in the ${poi.kind} yard`);
          assert.ok(dist(q, poi) >= Math.hypot(poi.footprint.halfXM, poi.footprint.halfZM) + fc.settlementPadM, `seed ${seed}: loop point inside the ${poi.kind} settlement radius`);
        }
      }
      // Ring: the closing edge is the last point back to the first; loop length in seconds.
      let total = 0;
      for (let i = 0; i < pts.length; i++) total += dist(pts[i], pts[(i + 1) % pts.length]);
      const period = total / speed;
      const a = pointOnRoute(route, 0);
      const b = pointOnRoute(route, period);
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-6, `seed ${seed}: loop does not return to its start`);
      // Walk: continuous frame to frame, and facing the way it moves.
      let prev = a;
      let maxStep = 0;
      const frames = Math.ceil(period / FRAME_DT) + 1;
      for (let f = 1; f <= frames; f += 1) {
        const cur = pointOnRoute(route, f * FRAME_DT);
        maxStep = Math.max(maxStep, Math.hypot(cur.x - prev.x, cur.z - prev.z));
        prev = cur;
      }
      assert.ok(maxStep <= speed * FRAME_DT + 1e-6, `seed ${seed}: walker jumps ${maxStep.toFixed(4)} m in one frame`);
      for (let k = 0; k < 40; k += 1) {
        const t = (k * period) / 40;
        const p0 = pointOnRoute(route, t);
        const p1 = pointOnRoute(route, t + 1e-4);
        const step = Math.hypot(p1.x - p0.x, p1.z - p0.z);
        // At a joint (a turn-around or a bend) the heading switches over the step; only mid-segment samples are compared.
        if (step < 1e-6 || pts.some((v) => dist(v, p0) < 2e-3)) continue;
        const bearing = Math.atan2(p1.x - p0.x, p1.z - p0.z);
        const diff = Math.abs(Math.atan2(Math.sin(bearing - p0.rotY), Math.cos(bearing - p0.rotY)));
        assert.ok(diff < 1e-3, `seed ${seed}: walker faces ${p0.rotY.toFixed(3)}, moves ${bearing.toFixed(3)}`);
      }
      // Members start one gap apart along the loop, on the loop itself.
      for (const m of members) {
        const at = pointOnRoute(m.route, 0);
        assert.ok(Math.hypot(at.x - m.x, at.z - m.z) < 1e-6, `seed ${seed}: ${m.piece} not at its loop start`);
      }
    }
  }
  assert.ok(seedsRouted > 0, 'no seed routes any traveller');
  console.log(`check-traveller-routes: ${seedsRouted}/${SEEDS} seeds route walkers, ${walkers} walkers on ${loops} loops, max ${maxPerSeed} per seed (cap ${lifeT.routedMax})`);
  console.log('check-traveller-routes: ok');
} catch (err) {
  console.log(`check-traveller-routes: FAIL: ${err.message}`);
  process.exitCode = 1;
} finally {
  await vite.close();
}
