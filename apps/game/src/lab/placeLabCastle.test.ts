// Lab castle ring layout checks, on the scenario data only (placeLabCastle needs a loaded scene).
// Assumptions: every piece is a 1.0 m square footprint centred on (x, z) (rotY ignored);
// the cannon lane is the strip |z| < 3 m (cannon at z 0, muzzle +x); the lab ground is +/- groundHalfExtentM.
// Run: `pnpm exec tsx --test src/lab/placeLabCastle.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LAB_SCENES, type LabCastlePiece } from '@peak/scenarios';

const lab = LAB_SCENES.destruction;
const ring: readonly LabCastlePiece[] = lab.castle ?? [];
const FOOTPRINT_M = 1.0;
const LANE_HALF_M = 3;
/** Max allowed overlap area between two footprints (m^2); touching is fine. */
const OVERLAP_TOL_M2 = 0.01;

const kinds = (k: LabCastlePiece['kind']) => ring.filter((p) => p.kind === k);

test('ring has 4 towers, 1 gate and 6 straight walls', () => {
  assert.equal(kinds('tower').length, 4);
  assert.equal(kinds('gate').length, 1);
  assert.equal(kinds('straight').length, 6);
  assert.equal(kinds('corner').length, 0, 'no corner kit pieces in the lab ring');
  assert.equal(ring.length, 11);
});

test('towers sit on the four corners of the 20 m square centred (4, -29)', () => {
  const corners = [
    [-6, -39], [14, -39], [14, -19], [-6, -19],
  ].map(([x, z]) => `${x},${z}`).sort();
  const towers = kinds('tower').map((p) => `${p.x},${p.z}`).sort();
  assert.deepEqual(towers, corners);
});

test('gate sits on the south (hero) side of the ring', () => {
  const gate = kinds('gate')[0]!;
  const maxZ = Math.max(...ring.map((p) => p.z));
  assert.equal(gate.z, maxZ, 'gate is the southernmost piece');
  assert.equal(gate.x, 4, 'gate is centred on the south side');
});

test('every piece stays inside the lab ground, footprint included', () => {
  const half = lab.groundHalfExtentM;
  for (const p of ring) {
    assert.ok(Math.abs(p.x) + FOOTPRINT_M / 2 <= half, `${p.kind} x=${p.x} inside`);
    assert.ok(Math.abs(p.z) + FOOTPRINT_M / 2 <= half, `${p.kind} z=${p.z} inside`);
  }
});

test('no ring piece is in the cannon lane', () => {
  for (const p of ring) {
    assert.ok(Math.abs(p.z) >= LANE_HALF_M + FOOTPRINT_M / 2, `${p.kind} at z=${p.z} clears the lane`);
  }
});

test('ring pieces do not overlap each other beyond the tolerance', () => {
  for (let i = 0; i < ring.length; i++) {
    for (let j = i + 1; j < ring.length; j++) {
      const a = ring[i]!;
      const b = ring[j]!;
      const ox = Math.max(0, FOOTPRINT_M - Math.abs(a.x - b.x));
      const oz = Math.max(0, FOOTPRINT_M - Math.abs(a.z - b.z));
      assert.ok(ox * oz <= OVERLAP_TOL_M2, `${a.kind}(${a.x},${a.z}) overlaps ${b.kind}(${b.x},${b.z})`);
    }
  }
});
