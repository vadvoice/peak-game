// Self-check for the pure mission layer: `node apps/game/scripts/check-mission-spec.mjs`.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = resolve(appRoot, '../..');
const appsDir = resolve(repoRoot, 'apps');
const genDir = resolve(repoRoot, 'packages/scenarios/src/mission/gen');
const missionIndex = resolve(repoRoot, 'packages/scenarios/src/mission/index.ts');
const missionMath = resolve(repoRoot, 'packages/scenarios/src/mission/math.ts');
const featuresIndex = resolve(repoRoot, 'packages/scenarios/src/mission/features/index.ts');
const gameConfigIndex = resolve(repoRoot, 'packages/game-config/src/index.ts');

/** Independent geometry for each river seed: crossing position, one ford on it, bed clear of fort and khutir. */
function checkRiverRules(spec, seed, { dist, distPolylineRect, nearestSegmentDir, polylineCrossings }) {
  if (!spec.river) {
    assert.ok(!spec.pois.some((p) => p.kind === 'ford'), `seed ${seed}: ford without a river`);
    return;
  }
  const c = spec.river.centreline;
  const hw = spec.river.halfWidthM;
  const gate = spec.objective.gate;
  const cross = polylineCrossings(spec.road.points, c);
  assert.ok(cross.length >= 1, `seed ${seed}: river does not cross the road`);
  for (const q of cross) {
    // With a fort the crossing is short of the gate; without one (ford-ambush) the crossing is the gate itself.
    const fortless = !spec.pois.some((p) => p.kind === 'fort');
    const atGate = fortless ? dist(q, gate) < 0.05 : dist(q, gate) >= 12 && q.z < gate.z;
    assert.ok(dist(q, spec.start) >= 15 && atGate && q.z > 0, `seed ${seed}: crossing ${JSON.stringify(q)} misplaced`);
    const fords = spec.pois.filter((p) => p.kind === 'ford' && dist(p, q) < 0.05);
    assert.equal(fords.length, 1, `seed ${seed}: crossing needs exactly one ford`);
    const f = fords[0];
    const dir = nearestSegmentDir(spec.road.points, f);
    const along = f.footprint.halfXM * Math.abs(dir.x) + f.footprint.halfZM * Math.abs(dir.z);
    assert.ok(along > hw, `seed ${seed}: ford spans ${along} m along the road, bed half-width ${hw}`);
  }
  assert.ok(c[0].z <= -40 && c[c.length - 1].z >= 150, `seed ${seed}: river not edge to edge`);
  for (const p of spec.pois) {
    if (p.kind === 'ford') continue;
    assert.ok(distPolylineRect(c, p.x, p.z, p.footprint.halfXM, p.footprint.halfZM) >= hw, `seed ${seed}: river through ${p.kind}`);
  }
}

/** Optional side kinds: the points the template draws beyond khutir and fort, each seed. */
const OPTIONAL_KINDS = ['camp', 'woodcut', 'quarry', 'market', 'watchtower'];
/** Object kinds the new points place; each must appear across the seeds. */
const NEW_OBJECT_KINDS = ['oak', 'tent', 'sack', 'wheelbarrow', 'stall', 'market', 'watchtower', 'campfire', 'rock'];

/** Every object stands clear of the road corridor (road half width plus the margin), read here, not from the validator. */
function checkRoadCorridor(spec, seed, { distPointPolyline }) {
  const clear = spec.road.halfWidthM + 1;
  for (const o of spec.objects) {
    const d = distPointPolyline(o, spec.road.points);
    assert.ok(d >= clear, `seed ${seed}: ${o.kind} at (${o.x}, ${o.z}) is ${d.toFixed(2)} m from the road, needs ${clear}`);
  }
}

const vite = await createServer({
  root: appRoot,
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { generateMapSpec, validateMapSpec } = await vite.ssrLoadModule(missionIndex);
  const math = await vite.ssrLoadModule(missionMath);
  const TEMPLATE = 'wild-field';
  const quiet = () => {};

  // 1. 300 seeds: each generates, passes every rule, and is plain JSON.
  const SEEDS = 300;
  const outputs = new Set();
  const regions = new Set();
  let withRiver = 0;
  let retries = 0;
  let noRetry = 0;
  let fordCount = 0;
  let crossingCount = 0;
  const optionalSeeds = Object.fromEntries(OPTIONAL_KINDS.map((k) => [k, 0]));
  const objectSeeds = Object.fromEntries(NEW_OBJECT_KINDS.map((k) => [k, 0]));
  const optionalHist = [0, 0, 0, 0, 0];
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const rejects = [];
    const spec = generateMapSpec(TEMPLATE, seed, (m) => rejects.push(m));
    retries += rejects.length;
    if (rejects.length === 0) noRetry += 1;
    assert.deepEqual(validateMapSpec(spec), [], `seed ${seed} fails validation`);
    assert.deepEqual(JSON.parse(JSON.stringify(spec)), spec, `seed ${seed} is not plain JSON`);
    outputs.add(JSON.stringify(spec));
    regions.add(spec.regionId);
    if (spec.river) withRiver += 1;
    checkRiverRules(spec, seed, math);
    checkRoadCorridor(spec, seed, math);
    const optional = spec.pois.filter((p) => OPTIONAL_KINDS.includes(p.kind));
    optionalHist[optional.length] += 1;
    assert.equal(new Set(optional.map((p) => p.kind)).size, optional.length, `seed ${seed}: optional point repeats a kind`);
    assert.ok(optional.length <= 4, `seed ${seed}: ${optional.length} optional points, max 4`);
    for (const k of OPTIONAL_KINDS) if (optional.some((p) => p.kind === k)) optionalSeeds[k] += 1;
    for (const k of NEW_OBJECT_KINDS) if (spec.objects.some((o) => o.kind === k)) objectSeeds[k] += 1;
    fordCount += spec.pois.filter((p) => p.kind === 'ford').length;
    crossingCount += spec.river ? math.polylineCrossings(spec.road.points, spec.river.centreline).length : 0;
  }

  // 2. Different seeds give different maps.
  assert.equal(outputs.size, SEEDS, 'seeds must produce distinct maps');

  // 3. Same seed gives identical JSON.
  for (const seed of [1, 7, 4242]) {
    assert.equal(
      JSON.stringify(generateMapSpec(TEMPLATE, seed, quiet)),
      JSON.stringify(generateMapSpec(TEMPLATE, seed, quiet)),
      `seed ${seed} not deterministic`,
    );
  }

  // 4. Both regions and the river both occur across seeds.
  assert.equal(regions.size, 2, 'both regions must be drawn');
  assert.ok(withRiver > 0 && withRiver < SEEDS, 'river should appear on some seeds only');
  // Every river crosses the road (checked per seed above), so the crossing share is the river share.
  const share = withRiver / SEEDS;
  assert.ok(share >= 0.6 && share <= 0.8, `river crossing share ${share} outside 0.60..0.80`);
  assert.equal(fordCount, crossingCount, 'one ford per crossing');

  // 4b. Optional points: 2 to 4 per seed, no repeats, each count and each kind drawn at least once, each object kind placed.
  assert.equal(optionalHist[0] + optionalHist[1], 0, `optional points must be 2 to 4 per seed: ${optionalHist}`);
  for (const n of [2, 3, 4]) assert.ok(optionalHist[n] > 0, `${n} optional points must occur: ${optionalHist}`);
  for (const k of OPTIONAL_KINDS) assert.ok(optionalSeeds[k] > 0, `${k} never drawn over ${SEEDS} seeds`);
  for (const k of NEW_OBJECT_KINDS) assert.ok(objectSeeds[k] > 0, `object ${k} never placed over ${SEEDS} seeds`);

  // 4c. The fort-less template (ford-ambush): every seed validates and is plain JSON; no fort; its one ford is
  // the objective gate and holds the garrison from its own posts.
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const spec = generateMapSpec('ford-ambush', seed, quiet);
    assert.deepEqual(validateMapSpec(spec), [], `ford-ambush seed ${seed} fails validation`);
    assert.deepEqual(JSON.parse(JSON.stringify(spec)), spec, `ford-ambush seed ${seed} is not plain JSON`);
    assert.ok(!spec.pois.some((p) => p.kind === 'fort'), `ford-ambush seed ${seed} has a fort`);
    const fords = spec.pois.filter((p) => p.kind === 'ford');
    assert.equal(fords.length, 1, `ford-ambush seed ${seed}: ${fords.length} fords`);
    assert.ok(spec.river, `ford-ambush seed ${seed} has no river`);
    assert.deepEqual({ x: fords[0].x, z: fords[0].z }, spec.objective.gate, `ford-ambush seed ${seed}: gate is not the ford`);
    const postIds = new Set(fords[0].slots.filter((s) => s.role === 'post').map((s) => s.id));
    assert.ok(spec.garrison.length >= 3 && spec.garrison.length <= 6, `ford-ambush seed ${seed}: garrison ${spec.garrison.length}`);
    for (const g of spec.garrison) assert.ok(postIds.has(g.homePostId), `ford-ambush seed ${seed}: ${g.homePostId} is not a ford post`);
    checkRiverRules(spec, seed, math);
  }

  // 5. The validator catches real breaks (guards against a validator that always passes).
  const good = generateMapSpec(TEMPLATE, 1, quiet);
  const outside = structuredClone(good);
  outside.garrison[0].x = 999;
  assert.ok(validateMapSpec(outside).some((f) => f.rule === 'garrison-in-fort'), 'garrison outside fort not caught');
  const onRoad = structuredClone(good);
  onRoad.objects.push({ kind: 'crate', x: 0, z: 10, rotY: 0 });
  assert.ok(validateMapSpec(onRoad).some((f) => f.rule === 'road-corridor'), 'object on road not caught');
  assert.throws(() => generateMapSpec('no-such-template', 1, quiet), /unknown template/);
  // Ford and river negatives: each mutation must trip its rule.
  const riverSeed = [...Array(SEEDS).keys()].map((i) => generateMapSpec(TEMPLATE, i + 1, quiet)).find((sp) => sp.river);
  const noFord = structuredClone(riverSeed);
  noFord.pois = noFord.pois.filter((p) => p.kind !== 'ford');
  assert.ok(validateMapSpec(noFord).some((f) => f.rule === 'ford-per-crossing'), 'missing ford not caught');
  const late = structuredClone(riverSeed);
  late.river.centreline[1].z = late.objective.gate.z + 5;
  assert.ok(validateMapSpec(late).some((f) => f.rule === 'river-crossing'), 'crossing past the gate not caught');
  const cut = structuredClone(riverSeed);
  cut.river.centreline[0].z = -10;
  assert.ok(validateMapSpec(cut).some((f) => f.rule === 'river-edge-to-edge'), 'river short of the edge not caught');
  const crowd = structuredClone(riverSeed);
  const post = crowd.pois.find((p) => p.kind === 'fort').slots.find((s) => s.role === 'post');
  crowd.objects.push({ kind: 'crate', x: post.x + 1, z: post.z, rotY: 0 });
  assert.ok(validateMapSpec(crowd).some((f) => f.rule === 'point-spacing'), 'object 1 m from a post not caught');

  // 5b. Features between the points of interest: each type drawn, seeded, and never on the road, in a yard,
  // on the river bed or near a spec point. Pieces must be shipped kit files on disk.
  const { planFeatures, moodFor, isRoadKind, TRAVELLER_ASSETS, WILDLIFE_ASSETS, LANDMARK_ASSETS } = await vite.ssrLoadModule(missionIndex);
  const { FEATURE_PLANNERS } = await vite.ssrLoadModule(featuresIndex);
  const { CONFIG, MISSION_LIFE } = await vite.ssrLoadModule(gameConfigIndex);
  const fc = CONFIG.missionFeatures;
  const modelsDir = resolve(repoRoot, 'apps/game/public/models');
  const LIFE_ASSETS = { ...TRAVELLER_ASSETS, ...WILDLIFE_ASSETS };
  const mistSeeds = { yes: 0, no: 0 };
  const featureSeeds = Object.fromEntries(Object.keys(FEATURE_PLANNERS).map((k) => [k, 0]));
  let featurePieces = 0;
  const LANDMARK_KINDS = ['burial', 'ruin', 'abandoned_camp'];
  const landmarkSeeds = Object.fromEntries(LANDMARK_KINDS.map((k) => [k, 0]));
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const spec = generateMapSpec(TEMPLATE, seed, quiet);
    const layers = planFeatures(spec);
    if (seed <= 3) assert.equal(JSON.stringify(planFeatures(spec)), JSON.stringify(layers), `seed ${seed} features not deterministic`);
    const points = [spec.start, ...spec.objects, ...spec.garrison, ...spec.pois.flatMap((p) => p.slots)];
    const mood = moodFor(spec);
    assert.equal(mood.lightPreset, spec.lightPreset, `seed ${seed}: mood changes the time of day`);
    mistSeeds[mood.mistInHollows ? 'yes' : 'no'] += 1;
    for (const layer of layers) {
      if (layer.pieces.length > 0) featureSeeds[layer.kind] += 1;
      if (isRoadKind(layer.kind) || layer.kind === 'pond' || layer.kind === 'marsh') continue; // roads 5c, ponds 5d, marsh 5e
      if (LANDMARK_KINDS.includes(layer.kind) && layer.pieces.length > 0) landmarkSeeds[layer.kind] += 1;
      for (const p of layer.pieces) {
        featurePieces += 1;
        const roadD = math.distPointPolyline(p, spec.road.points);
        const hw = spec.road.halfWidthM;
        if (layer.kind === 'travellers') {
          // Beside the road, never on it: at least half a metre clear, within the shoulder and one member gap of it.
          const lifeT = MISSION_LIFE.travellers;
          assert.ok(roadD >= hw + 0.5 - 1e-6 && roadD <= hw + lifeT.shoulderM[1] + 2 * lifeT.memberGapM, `seed ${seed}: traveller ${p.piece} is ${roadD.toFixed(2)} m from the road`);
          // Faces along the road: rotY is the segment bearing, or its reverse. Routed walkers face their loop instead (check-traveller-routes).
          if (!p.route) {
            const dir = math.nearestSegmentDir(spec.road.points, p);
            const diff = (((p.rotY - Math.atan2(dir.x, dir.z)) % Math.PI) + Math.PI) % Math.PI;
            assert.ok(Math.min(diff, Math.PI - diff) < 1e-6, `seed ${seed}: traveller ${p.piece} does not face along the road`);
          }
        } else if (layer.kind === 'wildlife') {
          assert.ok(roadD >= hw + MISSION_LIFE.wildlife.roadClearM, `seed ${seed}: wildlife ${p.piece} is ${roadD.toFixed(2)} m from the road`);
        } else {
          assert.ok(roadD >= hw + 1, `seed ${seed}: ${layer.kind} ${p.piece} is ${roadD.toFixed(2)} m from the road`);
        }
        if (spec.river) {
          const riverD = math.distPointPolyline(p, spec.river.centreline);
          assert.ok(riverD >= spec.river.halfWidthM + 1, `seed ${seed}: ${layer.kind} ${p.piece} is in the river`);
        }
        for (const q of spec.pois) {
          const hx = q.footprint.halfXM + fc.yardMarginM;
          const hz = q.footprint.halfZM + fc.yardMarginM;
          assert.ok(!(Math.abs(p.x - q.x) <= hx && Math.abs(p.z - q.z) <= hz), `seed ${seed}: ${layer.kind} ${p.piece} in the ${q.kind} yard`);
          const reach = Math.hypot(q.footprint.halfXM, q.footprint.halfZM) + fc.settlementPadM;
          assert.ok(math.dist(p, q) >= reach, `seed ${seed}: ${layer.kind} ${p.piece} inside the ${q.kind} settlement radius`);
        }
        for (const q of points) {
          assert.ok(math.dist(p, q) >= fc.pointClearM, `seed ${seed}: ${layer.kind} ${p.piece} within ${fc.pointClearM} m of a spec point`);
        }
        if (LIFE_ASSETS[p.piece]) assert.ok(existsSync(join(modelsDir, LIFE_ASSETS[p.piece])), `${p.piece} model is not on disk`);
        else {
          const file = LANDMARK_ASSETS[p.piece] ?? `nature/${p.piece}.glb`;
          assert.ok(existsSync(join(modelsDir, file)), `${file} is not on disk`);
        }
      }
    }
  }
  for (const [k, n] of Object.entries(featureSeeds)) assert.ok(n > 0, `feature ${k} never drawn over ${SEEDS} seeds`);
  // Each landmark kind appears on some seeds (not only on the odd one).
  for (const k of LANDMARK_KINDS) assert.ok(landmarkSeeds[k] > 0, `landmark ${k} never drawn over ${SEEDS} seeds`);
  assert.ok(mistSeeds.yes > 0 && mistSeeds.no > 0, `mist should occur on some seeds only: ${JSON.stringify(mistSeeds)}`);

  // 5d. Ponds: the disc (radius r) clears the river bed, the road, every yard and settlement, and the spec points;
  // ponds stay apart. Some seeds have ponds (the feature-kind loop above already requires that).
  const wc = CONFIG.missionWater.pond;
  const pondSeeds = { withPond: 0, ponds: 0 };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const spec = generateMapSpec(TEMPLATE, seed, quiet);
    const ponds = planFeatures(spec).find((l) => l.kind === 'pond')?.pieces ?? [];
    if (ponds.length > 0) pondSeeds.withPond += 1;
    pondSeeds.ponds += ponds.length;
    const r = wc.radiusM;
    const points = [spec.start, ...spec.objects, ...spec.garrison, ...spec.pois.flatMap((p) => p.slots)];
    for (const [i, p] of ponds.entries()) {
      assert.equal(p.piece, 'pond', `seed ${seed}: pond piece name`);
      const roadD = math.distPointPolyline(p, spec.road.points);
      assert.ok(roadD >= spec.road.halfWidthM + wc.roadClearM + r - 1e-6, `seed ${seed}: pond ${roadD.toFixed(2)} m from the road centre, disc needs ${spec.road.halfWidthM + wc.roadClearM + r}`);
      if (spec.river) {
        const riverD = math.distPointPolyline(p, spec.river.centreline);
        assert.ok(riverD >= spec.river.halfWidthM + wc.riverClearM + r - 1e-6, `seed ${seed}: pond ${riverD.toFixed(2)} m from the river centre, needs ${spec.river.halfWidthM + wc.riverClearM + r}`);
      }
      for (const q of spec.pois) {
        const hx = q.footprint.halfXM + fc.yardMarginM + r;
        const hz = q.footprint.halfZM + fc.yardMarginM + r;
        assert.ok(!(Math.abs(p.x - q.x) <= hx && Math.abs(p.z - q.z) <= hz), `seed ${seed}: pond in the ${q.kind} yard`);
        assert.ok(math.dist(p, q) >= Math.hypot(q.footprint.halfXM, q.footprint.halfZM) + fc.settlementPadM + r, `seed ${seed}: pond inside the ${q.kind} settlement radius`);
      }
      for (const q of points) assert.ok(math.dist(p, q) >= fc.pointClearM + r, `seed ${seed}: pond within ${fc.pointClearM + r} m of a spec point`);
      for (const o of ponds.slice(i + 1)) assert.ok(math.dist(p, o) >= wc.spacingM, `seed ${seed}: ponds ${math.dist(p, o).toFixed(2)} m apart`);
    }
  }
  assert.ok(pondSeeds.withPond > 0 && pondSeeds.withPond < SEEDS, `ponds should appear on some seeds only: ${JSON.stringify(pondSeeds)}`);

  // 5e. Marsh: lily pads only near a pond (each pad within marsh.radiusM of its nearest pond centre), every
  // marsh has padCount pads, and every pad is off the road and river bed, out of yards and settlements, and clear of spec points.
  // Marsh shows on some seeds only, and on fewer seeds than ponds (it is rarer).
  const mc = CONFIG.missionWater.marsh;
  const marshSeeds = { withMarsh: 0, pads: 0 };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const spec = generateMapSpec(TEMPLATE, seed, quiet);
    const layers = planFeatures(spec);
    const ponds = layers.find((l) => l.kind === 'pond')?.pieces ?? [];
    const pads = layers.find((l) => l.kind === 'marsh')?.pieces ?? [];
    if (pads.length > 0) marshSeeds.withMarsh += 1;
    marshSeeds.pads += pads.length;
    const points = [spec.start, ...spec.objects, ...spec.garrison, ...spec.pois.flatMap((p) => p.slots)];
    const perPond = new Map();
    for (const p of pads) {
      assert.ok(['lily_small', 'lily_large'].includes(p.piece), `seed ${seed}: marsh piece ${p.piece}`);
      assert.ok(existsSync(join(modelsDir, `nature/${p.piece}.glb`)), `${p.piece} model is not on disk`);
      let best = -1;
      let bestD = Infinity;
      ponds.forEach((q, i) => {
        const d = math.dist(p, q);
        if (d < bestD) [best, bestD] = [i, d];
      });
      assert.ok(best >= 0 && bestD <= mc.radiusM + 1e-6, `seed ${seed}: lily pad ${bestD.toFixed(2)} m from the nearest pond, needs <= ${mc.radiusM}`);
      perPond.set(best, (perPond.get(best) ?? 0) + 1);
      assert.ok(math.distPointPolyline(p, spec.road.points) >= spec.road.halfWidthM, `seed ${seed}: lily pad on the road`);
      if (spec.river) {
        assert.ok(math.distPointPolyline(p, spec.river.centreline) >= spec.river.halfWidthM + fc.riverMarginM, `seed ${seed}: lily pad in the river bed`);
      }
      for (const q of spec.pois) {
        const hx = q.footprint.halfXM + fc.yardMarginM;
        const hz = q.footprint.halfZM + fc.yardMarginM;
        assert.ok(!(Math.abs(p.x - q.x) <= hx && Math.abs(p.z - q.z) <= hz), `seed ${seed}: lily pad in the ${q.kind} yard`);
        assert.ok(math.dist(p, q) >= Math.hypot(q.footprint.halfXM, q.footprint.halfZM) + fc.settlementPadM, `seed ${seed}: lily pad inside the ${q.kind} settlement radius`);
      }
      for (const q of points) assert.ok(math.dist(p, q) >= fc.pointClearM, `seed ${seed}: lily pad within ${fc.pointClearM} m of a spec point`);
    }
    for (const [i, n] of perPond) assert.ok(n >= mc.padCount[0] && n <= mc.padCount[1], `seed ${seed}: pond ${i} has ${n} lily pads, needs ${mc.padCount}`);
  }
  assert.ok(marshSeeds.withMarsh > 0, 'marsh never drawn over the seeds');
  assert.ok(marshSeeds.withMarsh < pondSeeds.withPond, `marsh should be rarer than ponds: ${JSON.stringify(marshSeeds)} vs ${JSON.stringify(pondSeeds)}`);

  // 5c. Roads layer: one bridge per ford (centred on it, along the road), one signpost per point of interest
  // 3-5 m off the road edge, loose stones on the road before the gate. Road pieces stay out of the river bed,
  // except the bridge on its ford.
  const gateClearM = (await vite.ssrLoadModule(resolve(repoRoot, 'packages/scenarios/src/mission/gen/constants.ts'))).GATE_CLEAR_M;
  const roadTotals = { bridges: 0, signposts: 0, paved: 0, pavedSeeds: 0 };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const spec = generateMapSpec(TEMPLATE, seed, quiet);
    const layers = planFeatures(spec);
    const piecesOf = (kind) => layers.find((l) => l.kind === kind)?.pieces ?? [];
    const hw = spec.road.halfWidthM;
    const river = spec.river;

    const fords = spec.pois.filter((p) => p.kind === 'ford');
    const bridges = piecesOf('bridge');
    assert.equal(bridges.length, fords.length, `seed ${seed}: ${bridges.length} bridges for ${fords.length} fords`);
    for (const f of fords) {
      assert.ok(bridges.some((b) => math.dist(b, f) < 0.05), `seed ${seed}: no bridge on the ford at (${f.x}, ${f.z})`);
    }
    for (const b of bridges) {
      const dir = math.nearestSegmentDir(spec.road.points, b);
      const diff = (((b.rotY - Math.atan2(dir.x, dir.z)) % Math.PI) + Math.PI) % Math.PI;
      assert.ok(Math.min(diff, Math.PI - diff) < 1e-3, `seed ${seed}: bridge is not aligned to the road`);
    }
    roadTotals.bridges += bridges.length;

    const signs = piecesOf('signpost');
    assert.equal(signs.length, spec.pois.length, `seed ${seed}: ${signs.length} signposts for ${spec.pois.length} points of interest`);
    for (const s of signs) {
      const d = math.distPointPolyline(s, spec.road.points);
      assert.ok(d >= hw + 3 - 1e-6 && d <= hw + 5 + 1e-6, `seed ${seed}: signpost ${d.toFixed(2)} m from the road centre, needs ${hw + 3}..${hw + 5}`);
      if (river) assert.ok(math.distPointPolyline(s, river.centreline) >= river.halfWidthM, `seed ${seed}: signpost in the river`);
    }
    roadTotals.signposts += signs.length;

    const paved = piecesOf('paved');
    for (const s of paved) {
      assert.ok(math.distPointPolyline(s, spec.road.points) <= hw + 1e-6, `seed ${seed}: paved stone off the road`);
      assert.ok(math.dist(s, spec.objective.gate) >= gateClearM, `seed ${seed}: paved stone inside the gate clear space`);
      if (river) assert.ok(math.distPointPolyline(s, river.centreline) >= river.halfWidthM, `seed ${seed}: paved stone in the river bed`);
      assert.ok(existsSync(join(modelsDir, `nature/${s.piece}.glb`)), `${s.piece} model is not on disk`);
    }
    if (paved.length > 0) roadTotals.pavedSeeds += 1;
    roadTotals.paved += paved.length;
  }
  assert.ok(roadTotals.pavedSeeds > 0, 'paved stretch never drawn');

  // 5d. Verge clutter (road fences, barrels, crates from planVerge, placed outside the spec) stays out of each fort's yard and gate.
  const { mapSpecToCoverage } = await vite.ssrLoadModule('/src/mission/build/coverageFromSpec.ts');
  const { mapSeed } = await vite.ssrLoadModule('/src/mission/build/terrain.ts');
  const { planVerge } = await vite.ssrLoadModule('/src/world/generatedCover.ts');
  const { makeRand } = await vite.ssrLoadModule('/src/world/farRing.ts');
  let vergeTotal = 0;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const spec = generateMapSpec(TEMPLATE, seed, quiet);
    const map = mapSpecToCoverage(spec);
    const verge = planVerge(map, makeRand(mapSeed(map)));
    vergeTotal += verge.length;
    for (const st of map.stamps.filter((s) => s.kind === 'fort')) {
      const inYard = verge.filter((v) => Math.hypot(v.x - st.x, v.z - st.z) < st.innerM);
      assert.deepEqual(inYard.map((v) => `${v.kind} (${v.x.toFixed(2)}, ${v.z.toFixed(2)})`), [], `seed ${seed}: verge piece in the fort yard`);
    }
  }

  // 6. No file under mission/gen imports three, Rapier, or anything under apps/.
  const files = readdirSync(genDir).filter((f) => f.endsWith('.ts')).map((f) => join(genDir, f));
  assert.ok(files.length > 0, 'no generator files found');
  const importRe = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;
  const violations = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const [, spec] of text.matchAll(importRe)) {
      const bad =
        spec === 'three' ||
        spec.startsWith('three/') ||
        spec.startsWith('@dimforge/rapier3d-compat') ||
        spec.startsWith('apps/') ||
        (spec.startsWith('.') && resolve(dirname(file), spec).startsWith(appsDir + sep));
      if (bad) violations.push(`${file}: imports '${spec}'`);
    }
  }
  assert.deepEqual(violations, [], 'mission/gen must stay engine-free');

  console.log(`check-mission-spec: roads ${roadTotals.bridges} bridges, ${roadTotals.signposts} signposts, ${roadTotals.paved} paved stones on ${roadTotals.pavedSeeds} seeds`);
  console.log(
    `check-mission-spec: ok (${SEEDS} seeds valid, ${retries} sub-seed retries, ${noRetry} seeds with no retry (${((100 * noRetry) / SEEDS).toFixed(1)}%), ${regions.size} regions, river crossing share ${share.toFixed(3)} (${withRiver}/${SEEDS}), ${fordCount} fords for ${crossingCount} crossings, ${files.length} gen files clean, optional points 2/3/4: ${optionalHist[2]}/${optionalHist[3]}/${optionalHist[4]}, kinds ${JSON.stringify(optionalSeeds)}, features ${JSON.stringify(featureSeeds)} over ${featurePieces} pieces, landmarks ${JSON.stringify(landmarkSeeds)}, verge ${vergeTotal} pieces with none in a fort yard)`,
  );
} finally {
  await vite.close();
}
