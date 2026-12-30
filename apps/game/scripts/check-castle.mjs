// Self-check for the strip castle layout: rings, gates, towers, houses, causeway and the coverage
// map's moat and platform. Pure logic, no browser. Run: `pnpm --filter @peak/game check-castle`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');
  const { buildCastleLayout, inCastleClear, wrapAngle } = await vite.ssrLoadModule('/src/castle/castleLayout.ts');
  const { stripCoverageMap } = await vite.ssrLoadModule('/src/world/coverageMap.ts');

  const c = CONFIG.castle;
  const { x: cx, z: cz } = c.centre;
  const L = buildCastleLayout(0);
  const dist = (p) => Math.hypot(p.x - cx, p.z - cz);
  const ang = (p) => Math.atan2(p.z - cz, p.x - cx);
  const halfW = CONFIG.landform.stripWidthM / 2;
  const halfL = CONFIG.landform.stripLengthM / 2;
  const inBounds = (p, margin) =>
    Math.abs(p.x) <= halfW - margin && Math.abs(p.z - CONFIG.landform.stripCenterZ) <= halfL - margin;

  // Walls: two rings, each segment on one ring, none in the gate sector.
  assert.ok(L.walls.length > 40, `expected many wall segments, got ${L.walls.length}`);
  for (const w of L.walls) {
    const d = dist(w);
    const onRing = Math.abs(d - c.innerWallR) < 1e-6 || Math.abs(d - c.outerWallR) < 1e-6;
    assert.ok(onRing, `wall segment off both rings at r=${d.toFixed(3)}`);
    const gateReach = c.gateHalfM / d + Math.PI / Math.max(8, Math.round((2 * Math.PI * d) / c.wallSegM));
    assert.ok(Math.abs(wrapAngle(ang(w))) >= gateReach - 1e-9, 'wall segment blocks the gate');
    assert.ok(w.lengthM > 0 && w.lengthM < c.wallSegM * 1.2, `segment length ${w.lengthM}`);
  }
  assert.ok(L.walls.some((w) => Math.abs(dist(w) - c.innerWallR) < 1e-6), 'inner ring missing');
  assert.ok(L.walls.some((w) => Math.abs(dist(w) - c.outerWallR) < 1e-6), 'outer ring missing');

  // Towers: four corners on the outer ring, two mid-wall towers, and the keep at the centre.
  const corners = L.towers.filter((t) => Math.abs(dist(t) - c.outerWallR) < 1e-6);
  assert.equal(corners.length, 4, 'four corner towers on the outer ring');
  const keep = L.towers.find((t) => dist(t) < 1e-9);
  assert.ok(keep && keep.heightM === c.keepHeightM, 'keep at the centre, at keep height');
  assert.ok(L.towers.some((t) => t.heightM > c.towerHeightM * 0.7 && t.heightM < c.towerHeightM), 'levels vary');

  // Gatehouses flank the gate; the well and market stand inside the inner ring.
  const gates = L.breakables.filter((p) => p.kind === 'watchtower');
  assert.equal(gates.length, 2, 'two gatehouse watchtowers');
  for (const g of gates) assert.ok(Math.abs(g.z - cz) > c.gateHalfM, 'gatehouse does not block the gate');
  for (const p of L.lab.filter((q) => q.kind === 'well' || q.kind === 'market' || q.kind.endsWith('Apples') || q.kind === 'crate')) {
    assert.ok(dist(p) < c.innerWallR - 1, `${p.kind} inside the inner wall`);
  }

  // Every lab element is placed: decor kinds, scenery, shatter props, breakables, flags, cannons, target, gate.
  const decorKinds = new Set(L.decor.map((d) => d.kind));
  for (const k of ['barrel', 'crate', 'bench', 'cart', 'stall', 'anvil', 'cow', 'horse', 'donkey', 'alpaca']) {
    assert.ok(decorKinds.has(k), `decor kind ${k} placed`);
  }
  assert.ok(L.scenery.some((s) => s.kind === 'campfire') && L.scenery.some((s) => s.kind === 'rock'), 'campfire and rock');
  const ALL_SHATTER = ['crate','barrelApples','stool','chair','table','stall','stallCart','wagon','farmCrateApple','bench','bucket','crateABig','crateASmall','crateBBig','crateBSmall','crateLongA','crateOpen','sack','pallet','wheelbarrow','weaponRack','ladder','bucketEmpty','bucketWater','bucketArrows','tent','barrel','crateLongB','crateLongC','crateLongEmpty','campfireLogs','resourceLumber','resourceStone'];
  for (const k of ALL_SHATTER) {
    assert.ok(L.shatter.some((s) => s.kind === k), `shatter ${k} placed`);
  }
  for (const k of ['watchtower', 'home_A', 'lumbermill']) {
    assert.ok(L.breakables.some((b) => b.kind === k), `breakable ${k} placed`);
  }
  assert.ok(L.towers.some((t) => t.kind === 'keep'), 'breakable keep placed');
  assert.ok(L.flags.some((f) => f.kind === 'flagRed') && L.flags.some((f) => f.kind === 'flagBlue'), 'both flags');
  assert.equal(L.cannons.length, 2, 'two cannons');
  assert.ok(L.target && L.gateDoor, 'archery target and open gate');

  // No two solid pieces overlap: every placed piece keeps at least 2 m from the others.
  const solids = [
    ...L.towers,
    ...L.lab,
    ...L.breakables,
    ...L.houses,
    ...L.decor,
    ...L.shatter,
    ...L.cannons,
    L.target,
  ];
  for (let i = 0; i < solids.length; i++) {
    for (let j = i + 1; j < solids.length; j++) {
      const d = Math.hypot(solids[i].x - solids[j].x, solids[i].z - solids[j].z);
      assert.ok(d >= 2, `pieces ${i} and ${j} overlap (${d.toFixed(2)} m)`);
    }
  }

  // Houses: beyond the moat, inside the flat platform, off the gate sector and the road.
  assert.ok(L.houses.length >= Math.floor(c.houses.count * 0.6), `houses placed: ${L.houses.length}`);
  assert.ok(L.houses.every((h) => Math.hypot(h.x - L.breakables.find((b) => b.kind === 'lumbermill').x, h.z - L.breakables.find((b) => b.kind === 'lumbermill').z) >= 9), 'houses clear of the lumbermill');
  const moatOuter = c.moat.radiusM + c.moat.halfWidthM;
  for (const h of L.houses) {
    const d = dist(h);
    assert.ok(d > moatOuter + 1, `house inside the moat at r=${d.toFixed(2)}`);
    assert.ok(d < c.platform.innerM - 1, `house off the flat platform at r=${d.toFixed(2)}`);
    assert.ok(Math.abs(wrapAngle(ang(h))) >= c.houses.gateSkipRad - 1e-9, 'house in the gate sector');
    assert.ok(h.x < -6, 'house too close to the road');
    assert.ok(inBounds(h, 6), 'house inside the strip');
  }

  // Causeway: straight east-west from the outer gate to the road, on the gate line.
  assert.equal(L.causeway.a.z, cz, 'causeway runs on the gate line');
  assert.equal(L.causeway.b.z, cz, 'causeway runs on the gate line');
  assert.equal(L.causeway.b.x, 0, 'causeway ends on the road centreline');
  assert.ok(L.causeway.a.x < 0 && L.causeway.a.x > cx, 'causeway starts inside the castle, east of the centre');
  assert.ok(L.moatGapRad > 0 && L.moatGapRad < Math.PI / 4, 'moat gap is a sector at the gate');

  // Every piece is on the strip, clear of the rim (16 m).
  for (const p of [...L.walls, ...L.towers, ...L.lab, ...L.breakables, ...L.houses, ...L.decor, ...L.scenery, ...L.shatter]) {
    assert.ok(inBounds(p, 6), `piece outside the strip at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
  }
  assert.ok(cx - c.platform.outerM > -halfW + CONFIG.landform.edgeRaiseWidthM, 'platform clears the west rim');

  // Clearing: the castle footprint is clear of trees and rocks; the open meadow is not.
  assert.equal(inCastleClear(cx, cz), true, 'castle centre is clear');
  assert.equal(inCastleClear(cx + c.clearRadiusM + 2, cz), false, 'beyond the clear disc is open');

  // Coverage map: the strip carries one moat, one causeway and the castle platform and keep terrace.
  const map = stripCoverageMap();
  assert.equal(map.moats.length, 1, 'one moat ring');
  assert.equal(map.moats[0].radiusM, c.moat.radiusM, 'moat radius');
  assert.equal(map.causeways.length, 1, 'one causeway');
  const castleStamps = map.stamps.filter((s) => s.kind === 'castle');
  assert.equal(castleStamps.length, 2, 'castle platform and keep terrace');
  assert.ok(castleStamps.some((s) => s.height === c.keepTerrace.heightM), 'keep terrace height');

  console.log(
    `check-castle: ok — ${L.walls.length} wall segments, ${L.towers.length} towers, ${L.breakables.length} breakables, ${L.decor.length} decor, ${L.houses.length} houses`,
  );
} finally {
  await vite.close();
}
