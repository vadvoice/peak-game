// Lab castle ring layout checks, on the scenario data only (placeLabCastle needs a loaded scene).
// Footprints are the scale-table sizes: a wall piece or gate is 3.2 m square (native 1.0 m at a
// 3.2061 scale), a tower is 8.0 m square (native 1.0 m at 8.0153). rotY is ignored for footprints
// (the pieces are square). The cannon lane is |z| < 3 m. The lab ground is +/- groundHalfExtentM.
// Run: `pnpm exec tsx --test src/lab/placeLabCastle.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LAB_SCENES, type LabCastlePiece } from '@peak/scenarios';

const lab = LAB_SCENES.destruction;
const ring: readonly LabCastlePiece[] = lab.castle ?? [];
const WALL_M = 3.2;
const TOWER_M = 8.0;
const LANE_HALF_M = 3;
const OVERLAP_TOL_M2 = 0.01;

const kinds = (k: LabCastlePiece['kind']) => ring.filter((p) => p.kind === k);
const footprint = (p: LabCastlePiece) => (p.kind === 'tower' ? TOWER_M : WALL_M);

test('ring has 4 towers, 1 gate and 19 straight walls (5 pieces per side, 20 in all between towers)', () => {
  assert.equal(kinds('tower').length, 4);
  assert.equal(kinds('gate').length, 1);
  assert.equal(kinds('straight').length, 19);
  assert.equal(kinds('corner').length, 0, 'no corner kit pieces in the lab ring');
  assert.equal(ring.length, 24);
});

test('towers sit on the corners of a 24 m square centred (3, -35)', () => {
  const corners = [[-9, -47], [15, -47], [15, -23], [-9, -23]].map(([x, z]) => `${x},${z}`).sort();
  const towers = kinds('tower').map((p) => `${p.x},${p.z}`).sort();
  assert.deepEqual(towers, corners);
});

test('each side has five pieces between its two tower squares, the south side holding the gate', () => {
  const towers = kinds('tower');
  const xs = towers.map((t) => t.x);
  const zs = towers.map((t) => t.z);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  // Pieces strictly between the tower edges on each run (a tower's half-width is TOWER_M / 2).
  const edgeMinX = minX + TOWER_M / 2, edgeMaxX = maxX - TOWER_M / 2;
  const edgeMinZ = minZ + TOWER_M / 2, edgeMaxZ = maxZ - TOWER_M / 2;
  const north = ring.filter((p) => p.z === minZ && p.x > edgeMinX && p.x < edgeMaxX);
  const south = ring.filter((p) => p.z === maxZ && p.x > edgeMinX && p.x < edgeMaxX);
  const west = ring.filter((p) => p.x === minX && p.z > edgeMinZ && p.z < edgeMaxZ);
  const east = ring.filter((p) => p.x === maxX && p.z > edgeMinZ && p.z < edgeMaxZ);
  for (const [name, side] of [['north', north], ['south', south], ['west', west], ['east', east]] as const) {
    assert.equal(side.length, 5, `${name} side has five pieces`);
  }
  assert.equal(south.filter((p) => p.kind === 'gate').length, 1, 'the gate is on the south side');
  assert.equal(south.filter((p) => p.kind === 'straight').length, 4);
});

test('the gate is the middle piece of the south side', () => {
  const gate = kinds('gate')[0]!;
  const southZ = Math.max(...kinds('tower').map((t) => t.z));
  assert.equal(gate.z, southZ, 'gate sits on the south tower line');
  const towerXs = kinds('tower').map((t) => t.x);
  assert.equal(gate.x, (Math.min(...towerXs) + Math.max(...towerXs)) / 2, 'gate is centred between the south towers');
});

test('every piece stays inside the lab ground, footprint included', () => {
  const half = lab.groundHalfExtentM;
  for (const p of ring) {
    const f = footprint(p) / 2;
    assert.ok(Math.abs(p.x) + f <= half, `${p.kind} x=${p.x} inside`);
    assert.ok(Math.abs(p.z) + f <= half, `${p.kind} z=${p.z} inside`);
  }
});

test('no ring piece is in the cannon lane', () => {
  for (const p of ring) {
    assert.ok(Math.abs(p.z) >= LANE_HALF_M + footprint(p) / 2, `${p.kind} at z=${p.z} clears the lane`);
  }
});

test('ring pieces do not overlap each other beyond the tolerance', () => {
  for (let i = 0; i < ring.length; i++) {
    for (let j = i + 1; j < ring.length; j++) {
      const a = ring[i]!;
      const b = ring[j]!;
      const reach = (footprint(a) + footprint(b)) / 2;
      const ox = Math.max(0, reach - Math.abs(a.x - b.x));
      const oz = Math.max(0, reach - Math.abs(a.z - b.z));
      assert.ok(ox * oz <= OVERLAP_TOL_M2, `${a.kind}(${a.x},${a.z}) overlaps ${b.kind}(${b.x},${b.z})`);
    }
  }
});

// A wall piece's front is local -x (the south run at rotY PI/2 faces the hero, +z). So its facing is
// (-cos rotY, sin rotY). Every straight piece must face away from the ring centre on its side.
test('every straight wall faces outward from the ring centre on its side', () => {
  const towers = kinds('tower');
  const cx = (Math.min(...towers.map((t) => t.x)) + Math.max(...towers.map((t) => t.x))) / 2;
  const cz = (Math.min(...towers.map((t) => t.z)) + Math.max(...towers.map((t) => t.z))) / 2;
  for (const p of kinds('straight')) {
    const rot = p.rotY ?? 0;
    const facing = { x: -Math.cos(rot), z: Math.sin(rot) };
    const outward = { x: Math.sign(p.x - cx) * (Math.abs(p.x - cx) > Math.abs(p.z - cz) ? 1 : 0), z: Math.sign(p.z - cz) * (Math.abs(p.z - cz) >= Math.abs(p.x - cx) ? 1 : 0) };
    const dot = facing.x * outward.x + facing.z * outward.z;
    assert.ok(dot > 0.99, `wall at (${p.x},${p.z}) faces (${facing.x.toFixed(2)},${facing.z.toFixed(2)}), outward (${outward.x},${outward.z})`);
  }
});

// Every castle is a ring with its keep section at the ring centre (the centre of its tower corners).
test('each castle ring has its keep section at its centre', () => {
  const towers = kinds('tower');
  const cx = (Math.min(...towers.map((t) => t.x)) + Math.max(...towers.map((t) => t.x))) / 2;
  const cz = (Math.min(...towers.map((t) => t.z)) + Math.max(...towers.map((t) => t.z))) / 2;
  const keeps = lab.castleTowers ?? [];
  assert.ok(keeps.some((k) => k.x === cx && k.z === cz), `keep section at ring centre (${cx}, ${cz})`);
});
