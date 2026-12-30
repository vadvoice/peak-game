#!/usr/bin/env node
/**
 * Generated terrain check: for 30 seeds of the wild-field template, builds the generated map's
 * heightfield (no browser; Vite SSR; physics is a chain stub) and checks:
 *   (a) relief: the height range outside the road, settlement stamps and edge rim is at least half the
 *       region's top relief (region data in packages/scenarios/src/mission/regions);
 *   (b) river: where the spec has a river, the bed sits below both banks along the whole interior
 *       (the first and last RIVER_FADE_M metres ease in at the map edges and are not checked);
 *   (c) road crossing: along the road centre line the step between adjacent samples never exceeds
 *       CONFIG.physics.autostepMaxHeight (passable). A ford makes the bed at the crossing sit within
 *       FORD_DEPTH_M of the banks (shallow). A forced crossing (river pushed across the road) is
 *       checked for both; a control with its fords removed must fail the depth test, so the check
 *       is shown to discriminate (the step test alone does not: a shallow-angle trench is passable);
 *   (d) no NaN in any height sample;
 *   (e) cover (generated planner, world/generatedCover.ts, on the spec's coverage map): every plant and
 *       rock position is finite; no tree or rock on the road (road edge + treeRoadClearM), inside a
 *       settlement's clear radius, or inside a stamp footprint; no grass on the road; no bare cell: a
 *       10 m grid cell whose centre is off the road and farther than BARE_RADIUS_M outside every
 *       settlement radius has a plant (grass, tree or rock) within BARE_RADIUS_M of its centre (the
 *       yard itself is bare by design);
 *   (f) far ring: the build adds one instanced hill ring of CONFIG.standaloneWorld.farRingCount with
 *       finite instance matrices and colours;
 *   (g) road verge (generated planner, planVerge): every piece is finite, off the road (road weight 0
 *       and centre beyond the road half width), pieces are at least vergeMinSpacingM apart, and at least
 *       one seed has verge pieces.
 *
 * Usage (from apps/game): node scripts/check-generated-terrain.mjs
 * Last line: CHECK-GENERATED-TERRAIN ok | FAIL: <reason>.
 */
import { createServer } from 'vite';
import * as THREE from 'three';

const SEEDS = 30;
const TEMPLATE = 'wild-field';
const RIVER_FADE_M = 8;
/** A ford's bed sits within this of the banks (m). */
const FORD_DEPTH_M = 0.3;
const ROAD_STEP_M = 0.25;
const GRID_M = 1;
/** Edge rim band (m) inside the bounds, left out of the relief range. */
const RIM_BAND_M = 16;
/** Cover check: grid cell size and the radius a plant must fall within for the cell not to be bare (m). */
const COVER_CELL_M = 10;
const BARE_RADIUS_M = 8;

// Canvas stub: the river texture bakes into a 2d canvas; only the buffer matters here.
globalThis.document ??= {
  createElement() {
    return {
      width: 0,
      height: 0,
      getContext() {
        return {
          createImageData(w, h) {
            return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          },
          putImageData() {},
          fillRect() {},
          fillStyle: '',
        };
      },
    };
  },
};

// Reduced-motion query used by the water and cover layers; no motion preference in node.
globalThis.window ??= { matchMedia: () => ({ matches: false }) };

/** Chain stub: every physics call returns another stub. */
function chain() {
  const fn = function () {};
  return new Proxy(fn, {
    get(_t, p) {
      if (p === Symbol.toPrimitive) return () => 0;
      if (p === 'then') return undefined;
      return chain();
    },
    apply() {
      return chain();
    },
    construct() {
      return chain();
    },
  });
}
const physics = { rapier: chain(), world: chain() };

const fails = [];
const fail = (msg) => fails.push(msg);

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const scenarios = await vite.ssrLoadModule('@peak/scenarios');
  const terrainMod = await vite.ssrLoadModule('/src/mission/build/terrain.ts');
  const coverageFromSpec = await vite.ssrLoadModule('/src/mission/build/coverageFromSpec.ts');
  const landform = await vite.ssrLoadModule('/src/world/landform.ts');
  const coverage = await vite.ssrLoadModule('/src/world/coverageMap.ts');
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const gen = await vite.ssrLoadModule('/src/world/generatedCover.ts');
  const corridor = await vite.ssrLoadModule('/src/world/playCorridor.ts');
  const autostep = CONFIG.physics.autostepMaxHeight;

  /** Builds the terrain for a spec (optionally with a map edit) and returns the sampler and map. */
  function build(spec, edit) {
    const scene = new THREE.Scene();
    const built = terrainMod.buildGeneratedTerrain(physics, scene, spec);
    if (edit) {
      // Control runs: rebuild the heightfield with the edited map (same code path as the build).
      const map = coverageFromSpec.mapSpecToCoverage(spec);
      edit(map);
      landform.buildLandformChunk({ scene, physics, sun: undefined, config: CONFIG }, map.bounds, map);
      return { sampler: landform.getStripHeightSampler(), map };
    }
    return { sampler: built.sampler, map: built.map, far: built.far };
  }

  /** Max step between adjacent road-centre samples; `null` when a sample is not finite. */
  function roadStep(map, sampler) {
    let worst = 0;
    let prev = null;
    for (let i = 0; i + 1 < map.road.points.length; i++) {
      const a = map.road.points[i];
      const b = map.road.points[i + 1];
      const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / ROAD_STEP_M));
      for (let k = 0; k <= n; k++) {
        const x = a.x + ((b.x - a.x) * k) / n;
        const z = a.z + ((b.z - a.z) * k) / n;
        const h = sampler.sampleHeight(x, z);
        if (!Number.isFinite(h)) return null;
        if (prev !== null) worst = Math.max(worst, Math.abs(h - prev));
        prev = h;
      }
    }
    return worst;
  }

  /** Seeded LCG, the same generator the foliage layers use. */
  function makeRand(seed0) {
    let seed = seed0;
    return () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
  }

  /** Cover checks for one seed's coverage map. Returns the number of bare cells. */
  function checkCover(seed, map) {
    const rand = makeRand(seed * 7919 + 1);
    const grass = gen.planCover(map, 'grass', gen.coverTarget(map, 'grass'), rand);
    const trees = gen.planCover(map, 'tree', gen.coverTarget(map, 'tree'), rand);
    const rocks = gen.planCover(map, 'rock', gen.coverTarget(map, 'rock'), rand);
    const halfW = map.road.halfWidthM;
    const clearM = CONFIG.generatedCover.treeRoadClearM;
    const onRoadOrYard = (x, z) =>
      corridor.roadDistance(map, x, z) < halfW || map.settlements.some((s) => Math.hypot(x - s.x, z - s.z) < s.radiusM + BARE_RADIUS_M);
    if (grass.length === 0 || trees.length === 0 || rocks.length === 0) {
      fail(`seed ${seed}: empty cover (grass ${grass.length}, trees ${trees.length}, rocks ${rocks.length})`);
    }
    for (const [name, list] of [['grass', grass], ['tree', trees], ['rock', rocks]]) {
      for (const p of list) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.z) || !Number.isFinite(p.rotY)) {
          nanSeen = true;
          fail(`seed ${seed}: non-finite ${name} placement`);
          break;
        }
      }
    }
    for (const [name, list] of [['tree', trees], ['rock', rocks]]) {
      for (const p of list) {
        if (corridor.roadDistance(map, p.x, p.z) < halfW + clearM) fail(`seed ${seed}: ${name} on or beside the road at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
        if (map.settlements.some((s) => Math.hypot(p.x - s.x, p.z - s.z) < s.radiusM)) {
          fail(`seed ${seed}: ${name} inside a settlement at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
        }
        if (map.stamps.some((s) => Math.hypot(p.x - s.x, p.z - s.z) < s.innerM)) {
          fail(`seed ${seed}: ${name} inside a stamp footprint at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
        }
      }
    }
    for (const p of grass) {
      if (corridor.roadDistance(map, p.x, p.z) < halfW) fail(`seed ${seed}: grass on the road at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
    }
    const plants = [...grass, ...trees, ...rocks];
    const b = map.bounds;
    let bare = 0;
    for (let x = b.minX + COVER_CELL_M / 2; x < b.maxX; x += COVER_CELL_M) {
      for (let z = b.minZ + COVER_CELL_M / 2; z < b.maxZ; z += COVER_CELL_M) {
        if (onRoadOrYard(x, z)) continue;
        if (!plants.some((p) => Math.hypot(p.x - x, p.z - z) < BARE_RADIUS_M)) {
          bare++;
        }
      }
    }
    if (bare > 0) fail(`seed ${seed}: ${bare} bare cells (no plant within ${BARE_RADIUS_M} m)`);
    return { bare, trees: trees.length, grass: grass.length, rocks: rocks.length };
  }

  let bareTotal = 0;
  const reliefRanges = [];
  const roadSteps = [];
  let fordSeeds = 0;
  let seedsWithRiver = 0;
  let nanSeen = false;

  let vergeTotal = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    let spec;
    try {
      spec = scenarios.generateMapSpec(TEMPLATE, seed);
    } catch (err) {
      fail(`seed ${seed}: generateMapSpec threw: ${err.message}`);
      continue;
    }
    const region = scenarios.REGIONS[spec.regionId];
    const { sampler, map, far } = build(spec);
    const b = map.bounds;

    // (f) far ring.
    if (!far || far.count !== CONFIG.standaloneWorld.farRingCount || far.mesh.count !== far.count) {
      fail(`seed ${seed}: far ring missing or wrong count`);
    } else if (!far.mesh.instanceMatrix.array.every(Number.isFinite) || !far.mesh.instanceColor.array.every(Number.isFinite)) {
      fail(`seed ${seed}: far ring has non-finite vertices`);
    }

    // (g) road verge: finite, off the road.
    const verge = gen.planVerge(map, makeRand(seed));
    for (const p of verge) {
      vergeTotal += 1;
      if (![p.x, p.z, p.rotY].every(Number.isFinite)) fail(`seed ${seed}: verge piece not finite`);
      else if (coverage.roadWeight(map, p.x, p.z) > 0 || corridor.roadDistance(map, p.x, p.z) < map.road.halfWidthM) {
        fail(`seed ${seed}: verge ${p.kind} on the road at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
      }
    }
    // (g) verge spacing: no two pieces closer than CONFIG.generatedCover.vergeMinSpacingM.
    for (let i = 0; i < verge.length; i++) {
      for (let j = i + 1; j < verge.length; j++) {
        const d = Math.hypot(verge[i].x - verge[j].x, verge[i].z - verge[j].z);
        if (d < CONFIG.generatedCover.vergeMinSpacingM) {
          fail(`seed ${seed}: verge pieces ${d.toFixed(2)} m apart at (${verge[i].x.toFixed(1)}, ${verge[i].z.toFixed(1)})`);
        }
      }
    }

    // (d) no NaN; (a) relief outside the road and settlement stamps.
    let lo = Infinity;
    let hi = -Infinity;
    for (let x = b.minX; x <= b.maxX; x += GRID_M) {
      for (let z = b.minZ; z <= b.maxZ; z += GRID_M) {
        const h = sampler.sampleHeight(x, z);
        if (!Number.isFinite(h)) {
          nanSeen = true;
          fail(`seed ${seed}: non-finite height at (${x}, ${z})`);
          break;
        }
        // The edge rim is 12 m walls at the bounds, not relief: leave its band out.
        if (x - b.minX < RIM_BAND_M || b.maxX - x < RIM_BAND_M || z - b.minZ < RIM_BAND_M || b.maxZ - z < RIM_BAND_M) continue;
        if (coverage.roadWeight(map, x, z) > 0) continue;
        if (map.stamps.some((s) => Math.hypot(x - s.x, z - s.z) < s.outerM)) continue;
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    }
    const range = hi - lo;
    reliefRanges.push(range);
    if (range < 0.5 * region.reliefM[1]) {
      fail(`seed ${seed} (${spec.regionId}): relief range ${range.toFixed(2)} m < half of ${region.reliefM[1]} m`);
    }

    // (b) river bed below both banks in the interior.
    if (map.river) {
      seedsWithRiver++;
      const r = map.river;
      for (let z = b.minZ + RIVER_FADE_M; z <= b.maxZ - RIVER_FADE_M; z += 1) {
        if (r.fords.some((f) => Math.abs(z - f.z) < f.radiusM)) continue;
        const c = r.centreline(z);
        const bed = sampler.sampleHeight(c, z);
        const bank = Math.min(
          sampler.sampleHeight(c - 1.5 * r.halfWidthM, z),
          sampler.sampleHeight(c + 1.5 * r.halfWidthM, z),
        );
        if (!(bed <= bank - 0.3)) {
          fail(`seed ${seed}: river not continuous at z=${z} (bed ${bed.toFixed(2)}, bank ${bank.toFixed(2)})`);
          break;
        }
      }
    }

    // (c) road passable: step along the road centre line within the autostep limit.
    const step = roadStep(map, sampler);
    if (step === null) {
      nanSeen = true;
      fail(`seed ${seed}: non-finite height on the road`);
      continue;
    }
    roadSteps.push(step);
    if (step > autostep) fail(`seed ${seed}: road step ${step.toFixed(2)} m > autostep ${autostep} m`);
    if (map.river?.fords.length) fordSeeds++;
    bareTotal += checkCover(seed, map).bare;
  }

  if (vergeTotal === 0) fail('no road verge pieces on any seed');

  // (c) forced crossing: a river pushed across the road, with fords, then the same with fords removed.
  const base = scenarios.generateMapSpec(TEMPLATE, 1);
  const forced = {
    ...base,
    river: {
      centreline: [
        { x: -12, z: -20 },
        { x: 12, z: 70 },
      ],
      halfWidthM: base.river?.halfWidthM ?? 4,
      depthM: base.river?.depthM ?? 1.5,
    },
  };
  const withFords = build(forced);
  const forcedFords = withFords.map.river.fords.length;
  const forcedStep = roadStep(withFords.map, withFords.sampler);
  if (forcedFords < 1) fail('forced crossing: no ford was found where the river crosses the road');
  if (forcedStep === null || forcedStep > autostep) {
    fail(`forced crossing: road step ${forcedStep?.toFixed(2)} m > autostep ${autostep} m`);
  }
  const control = build(forced, (map) => {
    map.river.fords = [];
  });
  const controlStep = roadStep(control.map, control.sampler);
  if (controlStep === null || controlStep > autostep) {
    fail(`control without fords: road step ${controlStep?.toFixed(2)} m exceeds autostep`);
  }
  const fordDepth = (built, f) => {
    const bed = built.sampler.sampleHeight(f.x, f.z);
    const bank = Math.min(
      built.sampler.sampleHeight(f.x - 3 * built.map.river.halfWidthM, f.z),
      built.sampler.sampleHeight(f.x + 3 * built.map.river.halfWidthM, f.z),
    );
    return bank - bed;
  };
  const withDepth = withFords.map.river.fords.length ? fordDepth(withFords, withFords.map.river.fords[0]) : Infinity;
  const controlDepth = control.map.river.fords.length === 0 ? fordDepth(control, withFords.map.river.fords[0]) : null;
  if (!(withDepth <= FORD_DEPTH_M)) fail(`forced crossing: ford bed ${withDepth.toFixed(2)} m below the banks (limit ${FORD_DEPTH_M})`);
  if (controlDepth !== null && !(controlDepth > FORD_DEPTH_M)) {
    fail(`control without fords: bed ${controlDepth.toFixed(2)} m below the banks, so the depth test does not discriminate`);
  }

  const minRange = Math.min(...reliefRanges);
  const maxRoadStep = Math.max(...roadSteps);
  console.log(
    `seeds ${SEEDS}, river seeds ${seedsWithRiver}, seeds with ford ${fordSeeds}, relief range min ${minRange.toFixed(2)} m, ` +
      `road step max ${maxRoadStep.toFixed(2)} m (limit ${autostep}), forced crossing fords ${forcedFords} step ${forcedStep?.toFixed(2)} m, ` +
      `control step ${controlStep?.toFixed(2)} m, ford bed depth ${withDepth.toFixed(2)} m (control ${controlDepth?.toFixed(2)} m), ` +
      `bare cells ${bareTotal}`,
  );
  if (nanSeen) fail('non-finite heights found');
} finally {
  await vite.close();
}

if (fails.length > 0) {
  console.log(`CHECK-GENERATED-TERRAIN FAIL: ${fails.slice(0, 5).join('; ')}${fails.length > 5 ? ` (+${fails.length - 5} more)` : ''}`);
  process.exitCode = 1;
} else {
  console.log('CHECK-GENERATED-TERRAIN ok');
}
