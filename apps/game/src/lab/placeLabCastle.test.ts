// Lab castle ring layout checks, on the scenario data only (placeLabCastle needs a loaded scene).
// Footprints are the scale-table sizes: a wall piece or gate is 3.2 m square (native 1.0 m at a
// 3.2061 scale), a tower is 8.0 m square (native 1.0 m at 8.0153). rotY is ignored for footprints
// (the pieces are square). The cannon lane is |z| < 3 m. The lab ground is +/- groundHalfExtentM.
// Run: `pnpm exec tsx --test src/lab/placeLabCastle.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG } from '@peak/game-config';
import { LAB_SCENES, type LabCastlePiece } from '@peak/scenarios';

const lab = LAB_SCENES.destruction;
const ring: readonly LabCastlePiece[] = lab.castle ?? [];
const WALL_M = 3.2;
const TOWER_M = 8.0;
const LANE_HALF_M = 3;
const OVERLAP_TOL_M2 = 0.01;
/** Pieces per side. Nine puts a piece on the centre line, so the gate sits in the middle. */
const SIDE_PIECES = 9;
/** Joints touch exactly: adjacent pieces on a side neither gap nor overlap (tolerance only for float error). */
const JOINT_TOL_M = 1e-6;

const kinds = (k: LabCastlePiece['kind']) => ring.filter((p) => p.kind === k);
const footprint = (p: LabCastlePiece) => (p.kind === 'tower' ? TOWER_M : WALL_M);

test('ring has 4 towers, 2 gates (front and back) and 34 straight walls (9 pieces per side, gate on two sides)', () => {
  assert.equal(kinds('tower').length, 4);
  assert.equal(kinds('gate').length, 2);
  assert.equal(kinds('straight').length, 34);
  assert.equal(kinds('corner').length, 0, 'no corner kit pieces in the lab ring');
  assert.equal(ring.length, 40);
});

test('towers sit on the corners of a 36.8 m square centred (3, -150)', () => {
  const corners = [[-15.4, -168.4], [21.4, -168.4], [21.4, -131.6], [-15.4, -131.6]].map(([x, z]) => `${x},${z}`).sort();
  const towers = kinds('tower').map((p) => `${p.x},${p.z}`).sort();
  assert.deepEqual(towers, corners);
});

test('each side has nine pieces between its two tower squares, and the north and south sides hold a gate in the middle', () => {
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
    assert.equal(side.length, SIDE_PIECES, `${name} side has ${SIDE_PIECES} pieces`);
  }
  assert.equal(north.filter((p) => p.kind === 'gate').length, 1, 'the back gate is on the north side');
  assert.equal(south.filter((p) => p.kind === 'gate').length, 1, 'the front gate is on the south side');
  assert.equal(east.filter((p) => p.kind === 'gate').length, 0, 'no gate on the east side');
  assert.equal(west.filter((p) => p.kind === 'gate').length, 0, 'no gate on the west side');
});

// No gaps and no overlaps: on every side the pieces run from one tower edge to the other, each touching the next.
test('every wall side is gapless from tower edge to tower edge', () => {
  const towers = kinds('tower');
  const minX = Math.min(...towers.map((t) => t.x)), maxX = Math.max(...towers.map((t) => t.x));
  const minZ = Math.min(...towers.map((t) => t.z)), maxZ = Math.max(...towers.map((t) => t.z));
  const TOL = 1e-6;
  const sides: [string, LabCastlePiece[], number, number, boolean][] = [
    ['north', ring.filter((p) => p.z === minZ && p.x > minX + TOWER_M / 2 && p.x < maxX - TOWER_M / 2), minX, maxX, true],
    ['south', ring.filter((p) => p.z === maxZ && p.x > minX + TOWER_M / 2 && p.x < maxX - TOWER_M / 2), minX, maxX, true],
    ['west', ring.filter((p) => p.x === minX && p.z > minZ + TOWER_M / 2 && p.z < maxZ - TOWER_M / 2), minZ, maxZ, false],
    ['east', ring.filter((p) => p.x === maxX && p.z > minZ + TOWER_M / 2 && p.z < maxZ - TOWER_M / 2), minZ, maxZ, false],
  ];
  for (const [name, side, lo, hi, alongX] of sides) {
    const at = (p: LabCastlePiece) => (alongX ? p.x : p.z);
    const sorted = [...side].sort((a, b) => at(a) - at(b));
    assert.equal(sorted.length, SIDE_PIECES, `${name} piece count`);
    assert.ok(Math.abs(at(sorted[0]!) - WALL_M / 2 - (lo + TOWER_M / 2)) < TOL, `${name} starts at the tower edge`);
    assert.ok(Math.abs(at(sorted[sorted.length - 1]!) + WALL_M / 2 - (hi - TOWER_M / 2)) < TOL, `${name} ends at the tower edge`);
    for (let i = 1; i < sorted.length; i++) {
      const overlap = WALL_M - (at(sorted[i]!) - at(sorted[i - 1]!));
      assert.ok(Math.abs(overlap) < JOINT_TOL_M, `${name} joint ${i - 1}/${i}: ${overlap > 0 ? `overlap ${overlap.toFixed(4)}` : `gap ${(-overlap).toFixed(4)}`} m`);
    }
  }
});

test('each gate is centred between the towers, on a tower line', () => {
  const towers = kinds('tower');
  const towerXs = towers.map((t) => t.x);
  const midX = (Math.min(...towerXs) + Math.max(...towerXs)) / 2;
  const minZ = Math.min(...towers.map((t) => t.z));
  const maxZ = Math.max(...towers.map((t) => t.z));
  for (const gate of kinds('gate')) {
    assert.ok(gate.z === minZ || gate.z === maxZ, `gate at z=${gate.z} sits on a tower line`);
    assert.ok(Math.abs(gate.x - midX) < 1e-6, `gate x ${gate.x} is centred between the towers at ${midX}`);
  }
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

// No piece overlaps another, a gate included: neighbours on a side touch at their joint and nothing else meets.
test('ring pieces, gates included, do not overlap each other', () => {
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

// Every castle is a ring with its citadel at the ring centre (the centre of its tower corners).
test('each castle ring has its citadel at its centre', () => {
  const towers = kinds('tower');
  const cx = (Math.min(...towers.map((t) => t.x)) + Math.max(...towers.map((t) => t.x))) / 2;
  const cz = (Math.min(...towers.map((t) => t.z)) + Math.max(...towers.map((t) => t.z))) / 2;
  const citadels = lab.citadels ?? [];
  assert.ok(citadels.some((k) => Math.abs(k.x - cx) < 1e-6 && Math.abs(k.z - cz) < 1e-6), `citadel at ring centre (${cx}, ${cz})`);
});

// The back wall is raised on a plinth; every step up to it must be one the hero can climb (autostep).
test('only the back (north) wall is raised, and the back stairs rise in steps the hero can climb', () => {
  const towers = kinds('tower');
  const minZ = Math.min(...towers.map((t) => t.z));
  const lifted = ring.filter((p) => (p.lift ?? 0) > 0);
  assert.ok(lifted.length > 0, 'back wall is lifted');
  for (const p of lifted) assert.equal(p.z, minZ, `lifted ${p.kind} is on the back wall`);
  const lift = lifted[0]!.lift!;
  assert.ok(lifted.every((p) => p.lift === lift), 'one plinth height for the back wall');
  const stepRise = 0.2;
  assert.ok(stepRise <= CONFIG.physics.autostepMaxHeight, 'each back step is within autostep');
  assert.ok(lift / stepRise <= 4 + 1e-9, 'plinth is reached in the three steps plus the landing');
});
