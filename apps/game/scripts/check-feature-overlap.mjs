// Overlap self-check for generated feature pieces: `node apps/game/scripts/check-feature-overlap.mjs`.
// Seeds 1..300 of two templates. Each piece has a real shape: a disc (CONFIG.missionFeatures.footprintM radius) or,
// for a fence panel, an oriented box (half length footprintM.fence along the panel, half thickness
// missionFeatures.fenceHalfThickM across it, turned by rotY as the builder turns it). Ground cover is walked through.
// Checks, per map: no two solid shapes intersect; every shape keeps heroClearM from the spawn; no shape crosses
// the road edge; no tree or landmark sits among a field's crop rows.
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = resolve(appRoot, '../..');
const missionIndex = resolve(repoRoot, 'packages/scenarios/src/mission/index.ts');
const gameConfigIndex = resolve(repoRoot, 'packages/game-config/src/index.ts');

const SEEDS = 300;
const TEMPLATES = ['wild-field', 'ford-ambush'];

const vite = await createServer({
  root: appRoot,
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

// Gap between two shapes (negative = they intersect). Disc: centre + radius. Box: centre, rotY, half sizes.
const toLocal = (s, p) => {
  const dx = p.x - s.x;
  const dz = p.z - s.z;
  const c = Math.cos(s.rotY);
  const sn = Math.sin(s.rotY);
  // three.js rotation.y = t maps local x to (cos t, -sin t) in (x, z): the inverse maps world to local.
  return { u: dx * c - dz * sn, v: dx * sn + dz * c };
};
const boxDisc = (box, disc) => {
  const q = toLocal(box, disc);
  const cu = Math.max(-box.hx, Math.min(box.hx, q.u));
  const cv = Math.max(-box.hz, Math.min(box.hz, q.v));
  const du = q.u - cu;
  const dv = q.v - cv;
  const outside = Math.hypot(du, dv);
  if (outside > 0) return outside - disc.r;
  return -Math.min(box.hx - Math.abs(q.u), box.hz - Math.abs(q.v)) - disc.r;
};
// Box axes in world (x, z): U along local x (the panel's run), V across it. Same frame as toLocal.
const axisU = (s) => ({ x: Math.cos(s.rotY), z: -Math.sin(s.rotY) });
const axisV = (s) => ({ x: Math.sin(s.rotY), z: Math.cos(s.rotY) });
// Half extent of a box projected on unit axis n.
const reachOn = (s, n) => s.hx * Math.abs(axisU(s).x * n.x + axisU(s).z * n.z) + s.hz * Math.abs(axisV(s).x * n.x + axisV(s).z * n.z);
const gapOf = (a, b) => {
  if (a.r !== undefined && b.r !== undefined) return Math.hypot(a.x - b.x, a.z - b.z) - a.r - b.r;
  if (a.r !== undefined || b.r !== undefined) return a.r === undefined ? boxDisc(a, b) : boxDisc(b, a);
  // Two boxes: separating axes are the four box axes. The largest separation on any one is a lower bound on the gap.
  let best = -Infinity;
  for (const s of [a, b]) {
    for (const n of [axisU(s), axisV(s)]) {
      const d = Math.abs((b.x - a.x) * n.x + (b.z - a.z) * n.z);
      best = Math.max(best, d - reachOn(a, n) - reachOn(b, n));
    }
  }
  return best;
};

try {
  const { generateMapSpec, planFeatures } = await vite.ssrLoadModule(missionIndex);
  const { CONFIG, MISSION_LIFE } = await vite.ssrLoadModule(gameConfigIndex);
  const quiet = () => {};
  const f = CONFIG.missionFeatures.footprintM;
  const HERO_CLEAR = CONFIG.missionFeatures.heroClearM;
  const FENCE_THICK = CONFIG.missionFeatures.fenceHalfThickM;
  const GROUND = ['crops_', 'grass', 'plant_'];
  const CROP_KEEP = CONFIG.missionFeatures.cropKeepOutM;
  const ROAD_OK = ['bridge', 'signpost', 'paved', 'travellers'];

  // Independent shape table (not imported from the planners). Ground cover is walked through: no shape.
  const shapeOf = (p) => {
    const piece = p.piece;
    if (GROUND.some((g) => piece.startsWith(g))) return null;
    if (piece.startsWith('fence_')) return { x: p.x, z: p.z, rotY: p.rotY, hx: f.fence, hz: FENCE_THICK };
    let r;
    if (piece === 'pond') r = CONFIG.missionWater.pond.radiusM;
    else if (piece.startsWith('tree_')) r = f.tree;
    else if (piece.startsWith('rock_small')) r = f.paved;
    else if (piece.startsWith('lily_')) r = f.pad;
    else if (piece.startsWith('bridge_')) r = f.bridge;
    else if (piece in CONFIG.fauna.species) r = f.animal;
    else if (piece in MISSION_LIFE.travellers.heightsM) r = piece === 'peddler_cart' ? f.peddler_cart : f.traveller;
    else if (piece in f) r = f[piece];
    else throw new Error(`no footprint for piece "${piece}"`);
    return { x: p.x, z: p.z, r };
  };

  const pairCounts = new Map();
  const problems = { heroClear: 0, road: 0, cropRow: 0 };
  const roadBy = new Map();
  let overlaps = 0;
  let pieceTotal = 0;
  const badMaps = new Set();
  for (const t of TEMPLATES) {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const base = generateMapSpec(t, seed, quiet);
      const spec = { ...base, features: planFeatures(base) };
      const items = [];
      const crops = [];
      for (const layer of spec.features) {
        for (const p of layer.pieces) {
          pieceTotal += 1;
          if (p.piece.startsWith('crops_')) crops.push(p);
          const s = shapeOf(p);
          if (s) items.push({ kind: layer.kind, piece: p.piece, ...s });
        }
      }
      const hw = spec.road.halfWidthM;
      for (const it of items) {
        if (gapOf(it, { x: spec.start.x, z: spec.start.z, r: HERO_CLEAR }) < 0) problems.heroClear += 1;
      }
      for (const i of items) {
        // Stones, bridges and travellers stand on or by the road on purpose. Every other solid keeps off the road edge.
        if (ROAD_OK.some((k) => i.kind === k)) continue;
        // The road: the shape's nearest reach to the centreline must stay beyond the road's half width.
        const reach = i.r ?? Math.max(i.hx, i.hz);
        const dRoad = distToRoad(spec.road.points, i);
        if (dRoad - reach < hw) {
          problems.road += 1;
          roadBy.set(`${i.kind}/${i.piece}`, (roadBy.get(`${i.kind}/${i.piece}`) ?? 0) + 1);
        }
      }
      for (let a = 0; a < items.length; a++) {
        for (let b = a + 1; b < items.length; b++) {
          const A = items[a];
          const B = items[b];
          if (A.piece.startsWith('lily_') && B.piece === 'pond') continue;
          if (B.piece.startsWith('lily_') && A.piece === 'pond') continue;
          if (gapOf(A, B) >= 0) continue;
          const key = [A.kind, B.kind].sort().join(' x ');
          pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
          overlaps += 1;
          badMaps.add(`${t}:${seed}`);
        }
      }
      // A solid keeps the crop keep-out ring clear: no tree or landmark among a field's rows.
      // Fence panels sit on the field edge by design, so only the other solids are checked.
      for (const it of items) {
        if (it.kind === 'farmland') continue;
        if (crops.some((c) => gapOf(it, { x: c.x, z: c.z, r: CROP_KEEP }) < 0)) problems.cropRow += 1;
      }
    }
  }

  console.log(`pieces checked: ${pieceTotal} over ${SEEDS * TEMPLATES.length} maps (${TEMPLATES.join(', ')})`);
  if (pairCounts.size === 0) console.log('overlapping pairs: none');
  for (const [key, n] of [...pairCounts].sort((a, b) => b[1] - a[1])) console.log(`  ${key}: ${n}`);
  console.log(`overlapping pairs total: ${overlaps} on ${badMaps.size} maps`);
  console.log(`spawn clearance under ${HERO_CLEAR} m: ${problems.heroClear}`);
  console.log(`road intrusions: ${problems.road}`);
  for (const [k, n] of [...roadBy].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ${k}: ${n}`);
  console.log(`trees or landmarks among crop rows: ${problems.cropRow}`);
  const ok = overlaps === 0 && problems.heroClear === 0 && problems.road === 0 && problems.cropRow === 0;
  if (ok) {
    console.log('CHECK-FEATURE-OVERLAP ok');
  } else {
    console.log('CHECK-FEATURE-OVERLAP FAIL');
    process.exitCode = 1;
  }
} finally {
  await vite.close();
}

function distToRoad(pts, s) {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((s.x - a.x) * dx + (s.z - a.z) * dz) / len2));
    best = Math.min(best, Math.hypot(s.x - (a.x + t * dx), s.z - (a.z + t * dz)));
  }
  return best;
}
