// Self-check for the mission builder (MapSpec -> LabSceneConfig): `node apps/game/scripts/check-mission-build.mjs`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const labSource = fileURLToPath(new URL('../../../packages/scenarios/src/lab.ts', import.meta.url));

/** Union members of `export type <name> =` in the lab's source, read as text so the check needs no bundling. */
function unionMembers(name) {
  const src = readFileSync(labSource, 'utf8');
  const m = src.match(new RegExp(`export type ${name} =([\\s\\S]*?);`));
  assert.ok(m, `${name} not found in lab.ts`);
  return new Set([...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]));
}

const SHATTER_KINDS = unionMembers('LabShatterPropKind');
const TOPPLE_KINDS = unionMembers('LabToppleKind');
const MIN_M = 3;
const ROAD_CLEAR_M = 2.25 + 1;
const NEW_KINDS = ['camp', 'woodcut', 'quarry', 'market', 'watchtower'];
const OPTIONAL_KINDS = ['camp', 'woodcut', 'quarry', 'market', 'watchtower'];
const NEW_OBJECT_KINDS = ['oak', 'tent', 'sack', 'wheelbarrow', 'stall', 'market', 'watchtower', 'campfire', 'rock'];
const SEEDS = 50;

const vite = await createServer({
  root: appRoot,
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const { generateMapSpec } = await vite.ssrLoadModule('@peak/scenarios');
  const { distPointPolyline } = await vite.ssrLoadModule('/Users/vashevchenko/Projects/lab/peak-game/packages/scenarios/src/mission/math.ts');
  const { toLabScene, LAB_POINT_MIN_M } = await vite.ssrLoadModule('/src/mission/build/toLabScene.ts');
  assert.equal(LAB_POINT_MIN_M, MIN_M, 'spacing constant');
  const { planFeatures, TRAVELLER_ASSETS, WILDLIFE_ASSETS } = await vite.ssrLoadModule('@peak/scenarios');
  const { isLifeKind } = await vite.ssrLoadModule('/src/mission/build/life.ts');
  const modelsDir = fileURLToPath(new URL('../public/models', import.meta.url));
  const LIFE_KIND_SEEDS = { travellers: 0, wildlife: 0 };
  // Travellers and wildlife have shipped models and are the only pieces the life builder takes.
  for (const [piece, rel] of Object.entries({ ...TRAVELLER_ASSETS, ...WILDLIFE_ASSETS })) {
    assert.ok(readFileSync(join(modelsDir, rel)).length > 0, `${piece}: ${rel} missing or empty`);
  }

  const quiet = () => {};
  const failures = [];
  const seen = new Set();
  const sceneSeen = new Set();
  const optionalHist = [0, 0, 0, 0, 0];
  const sceneryKinds = new Set();
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const spec = generateMapSpec('wild-field', seed, quiet);
    for (const p of spec.pois) seen.add(p.kind);
    const optional = spec.pois.filter((p) => OPTIONAL_KINDS.includes(p.kind));
    optionalHist[optional.length] += 1;
    assert.equal(new Set(optional.map((p) => p.kind)).size, optional.length, `seed ${seed}: optional point repeats a kind`);
    for (const o of spec.objects) {
      sceneSeen.add(o.kind);
      // Objects stand clear of the road corridor (the builder's input must not put anything on the road).
      const d = distPointPolyline(o, spec.road.points);
      if (d < ROAD_CLEAR_M) failures.push(`seed ${seed}: ${o.kind} is ${d.toFixed(2)} m from the road`);
    }
    let scene;
    try {
      scene = toLabScene(spec);
    } catch (err) {
      // toLabScene asserts spacing itself; collect the message and keep going.
      failures.push(`seed ${seed}: ${err.message}`);
      continue;
    }

    assert.ok(scene.hero, `seed ${seed}: hero`);
    // Life pieces are not lab objects: none of them sits on a breakable, hostile or hero point.
    const labPts = [scene.hero, ...scene.oaks, ...scene.barrels, ...scene.kegs, ...scene.shatterProps, ...scene.hostiles];
    for (const layer of planFeatures(spec)) {
      if (!isLifeKind(layer.kind)) continue;
      LIFE_KIND_SEEDS[layer.kind] += layer.pieces.length > 0 ? 1 : 0;
      for (const p of layer.pieces) {
        for (const q of labPts) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 1, `seed ${seed}: ${p.piece} on a lab point`);
      }
    }
    for (const p of scene.oaks) sceneSeen.add('oak');
    for (const p of scene.shatterProps) sceneSeen.add(p.kind);
    for (const p of scene.scenery ?? []) sceneryKinds.add(p.kind);
    for (const p of scene.markets ?? []) sceneSeen.add('market');
    for (const p of scene.towers) sceneSeen.add('watchtower');
    assert.ok(scene.hostiles.length >= 1, `seed ${seed}: no hostiles`);

    for (const p of scene.shatterProps) {
      assert.ok(SHATTER_KINDS.has(p.kind), `seed ${seed}: shatter kind ${p.kind} unknown to the lab`);
    }
    for (const t of scene.topples ?? []) {
      assert.ok(TOPPLE_KINDS.has(t.kind), `seed ${seed}: topple kind ${t.kind} unknown to the lab`);
    }

    // Every hostile's home post exists and is unique.
    const postIds = scene.hostiles[0].posts.map((p) => p.id);
    assert.equal(new Set(postIds).size, postIds.length, `seed ${seed}: duplicate post ids`);
    const homes = scene.hostiles.map((h) => h.homePostId);
    assert.equal(new Set(homes).size, homes.length, `seed ${seed}: two hostiles share a post`);
    for (const h of homes) assert.ok(postIds.includes(h), `seed ${seed}: unknown post ${h}`);

    // Points: unique positions, and nothing closer than the minimum spacing.
    const pts = [
      { label: 'hero', x: scene.hero.x, z: scene.hero.z },
      ...scene.oaks.map((p) => ({ label: 'oak', ...p })),
      ...scene.barrels.map((p) => ({ label: 'barrel', ...p })),
      ...scene.kegs.map((p) => ({ label: 'keg', ...p })),
      ...scene.shatterProps.map((p) => ({ label: p.kind, ...p })),
      ...scene.houses.map((p) => ({ label: 'house', ...p })),
      ...scene.towers.map((p) => ({ label: 'tower', ...p })),
      ...scene.walls.map((p) => ({ label: 'wall', ...p })),
      ...(scene.wells ?? []).map((p) => ({ label: 'well', ...p })),
      ...(scene.markets ?? []).map((p) => ({ label: 'market', ...p })),
      ...(scene.scenery ?? []).map((p) => ({ label: p.kind, ...p })),
      ...(scene.topples ?? []).map((p) => ({ label: `topple ${p.kind}`, ...p })),
      ...(scene.fences ?? []).map((p) => ({ label: 'fence', ...p })),
      ...scene.hostiles.map((p) => ({ label: `hostile ${p.homePostId}`, ...p })),
    ];
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const d = Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z);
        if (d < MIN_M) {
          failures.push(`seed ${seed}: ${pts[i].label} and ${pts[j].label} are ${d.toFixed(2)} m apart`);
        }
      }
    }
  }

  // Each new point and object kind appears somewhere in the seeds, and is built into the scene.
  for (const k of NEW_KINDS) assert.ok(seen.has(k), `point ${k} never generated over ${SEEDS} seeds`);
  for (const k of NEW_OBJECT_KINDS) {
    if (k === 'campfire' || k === 'rock') assert.ok(sceneryKinds.has(k), `scenery ${k} never built over ${SEEDS} seeds`);
    else assert.ok(sceneSeen.has(k), `object ${k} never built over ${SEEDS} seeds`);
  }
  // Travellers and wildlife appear on some seeds, and the builder wires them in (features.ts calls dressGeneratedLife).
  for (const [k, n] of Object.entries(LIFE_KIND_SEEDS)) assert.ok(n > 0, `${k} never placed over ${SEEDS} seeds`);
  const featuresSrc = readFileSync(fileURLToPath(new URL('../src/mission/build/features.ts', import.meta.url)), 'utf8');
  assert.ok(/await dressGeneratedLife\(scene, sampler, spec\);/.test(featuresSrc), 'features.ts does not call dressGeneratedLife');
  assert.ok(featuresSrc.includes('!isLifeKind(layer.kind)'), 'features.ts loads life kinds as nature pieces');
  // 2 to 4 optional points per seed, every count drawn at least once.
  assert.equal(optionalHist[0] + optionalHist[1], 0, `optional points must be 2 to 4 per seed: ${optionalHist}`);
  for (const n of [2, 3, 4]) assert.ok(optionalHist[n] > 0, `${n} optional points never drawn: ${optionalHist}`);

  // Spacing failures are reported, not hidden.
  if (failures.length > 0) {
    console.error(`${failures.length} spacing failure(s) across ${SEEDS} seeds, first 5:\n  ${failures.slice(0, 5).join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`check-mission-build: ${SEEDS} seeds ok, optional points 2/3/4: ${optionalHist[2]}/${optionalHist[3]}/${optionalHist[4]}`);
  }
} finally {
  await vite.close();
}
