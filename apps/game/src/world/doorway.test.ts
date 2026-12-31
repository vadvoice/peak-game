// Doorway colliders: the solid jambs block, the passage between them stays open. Checked with a real
// Rapier trimesh and ray casts (no browser, no GLB): a ray through the gap hits nothing, a ray into a
// jamb hits it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { doorwayTriangles } from './seatSolid';
import { addBodyTrimesh } from './staticColliders';

/** A slab mesh spanning x [x0, x1], y [0, h], z [-t, t], with mid-height segments like the real GLBs. */
function slab(x0: number, x1: number, h: number, t = 0.5): THREE.Mesh {
  const geo = new THREE.BoxGeometry(x1 - x0, h, 2 * t, 4, 8, 2);
  geo.translate((x0 + x1) / 2, h / 2, 0);
  return new THREE.Mesh(geo);
}

/** Two jambs with a 0.8 m passage between them, and a lintel across the top. */
function doorway(): THREE.Group {
  const root = new THREE.Group();
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.2, 1));
  lintel.position.set(-0.8, 1.9, 0);
  root.add(slab(-2, -1.2, 2), slab(-0.4, 0.4, 2), lintel);
  return root;
}

test('triangles cover every mesh, with indices into the merged vertex list', () => {
  const root = doorway();
  const { vertices, indices } = doorwayTriangles(root);
  assert.equal(vertices.length % 3, 0);
  const vertexCount = vertices.length / 3;
  assert.ok(indices.every((i) => i < vertexCount), 'every index points into the vertex list');
  assert.equal(indices.length % 3, 0, 'whole triangles');
});

test('a root moved in the world gives body-frame coordinates (the piece stays put)', () => {
  const root = doorway();
  root.position.set(5, 0, 0);
  root.updateMatrixWorld(true);
  const { vertices } = doorwayTriangles(root);
  let minX = Infinity, maxX = -Infinity;
  for (let i = 0; i < vertices.length; i += 3) {
    minX = Math.min(minX, vertices[i]!);
    maxX = Math.max(maxX, vertices[i]!);
  }
  assert.ok(minX < -1.9 && maxX > 0.3, `body x range is local, not world (${minX}..${maxX})`);
});

test('a ray through the passage passes; a ray into a jamb hits', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.8, z: 0 });
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const { vertices, indices } = doorwayTriangles(doorway());
  addBodyTrimesh({ rapier: RAPIER, world } as never, body, vertices, indices, 'prop' as never);
  world.step();

  const castAlongZ = (x: number) =>
    world.castRay(new RAPIER.Ray({ x, y: 0.5, z: -5 }, { x: 0, y: 0, z: 1 }), 10, true, undefined, undefined, undefined, undefined, undefined);

  assert.equal(castAlongZ(-0.8), null, 'the passage is open at the hero height');
  assert.ok(castAlongZ(-1.6), 'the left jamb blocks');
  assert.ok(castAlongZ(0.2), 'the right jamb blocks');
  world.free();
});
