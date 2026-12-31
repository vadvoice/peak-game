// Pure fell-tree helpers (no scene). The onShake / onLand hooks sit inside createFellTree, which needs
// a Rapier world and a loaded GLB, so they are not covered here. Run: `pnpm exec tsx --test src/world/fellTree.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { hingeAxisFromFallDir, normalizeFallDir } from './fellTree';

test('normalizeFallDir returns a unit XZ direction', () => {
  const [x, z] = normalizeFallDir(3, 4);
  assert.ok(Math.abs(x - 0.6) < 1e-9);
  assert.ok(Math.abs(z - 0.8) < 1e-9);
  assert.ok(Math.abs(Math.hypot(x, z) - 1) < 1e-9);
});

test('normalizeFallDir falls back to +z for a zero blow', () => {
  assert.deepEqual(normalizeFallDir(0, 0), [0, 1]);
});

test('hinge axis is up x fallDir, unit length', () => {
  for (const [dx, dz] of [[1, 0], [0, 1], [0.6, -0.8], [-1, 0.2]] as const) {
    const axis = hingeAxisFromFallDir(dx, dz);
    const up = new THREE.Vector3(0, 1, 0);
    const expected = up.clone().cross(new THREE.Vector3(dx, 0, dz)).normalize();
    assert.ok(axis.distanceTo(expected) < 1e-9, `axis for (${dx}, ${dz}) is up x dir`);
    assert.ok(Math.abs(axis.length() - 1) < 1e-9);
    assert.ok(Math.abs(axis.y) < 1e-12, 'hinge lies flat');
  }
});

test('hinge axis for a fall toward +x is -z (right-handed topple)', () => {
  const axis = hingeAxisFromFallDir(1, 0);
  assert.ok(axis.distanceTo(new THREE.Vector3(0, 0, -1)) < 1e-9);
});
