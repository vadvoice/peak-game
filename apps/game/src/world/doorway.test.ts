// The lab gate's passage, on the real castle GLB: a ray along the thickness goes through it where the
// hero and the widest unit can fit, and is blocked either side. Rapier trimesh, no browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '@peak/game-config';
import * as THREE from 'three';
import { addBodyTrimesh } from './staticColliders';

const GATE_GLB = new URL('../../public/models/environment/castle/wall_gate.glb', import.meta.url);
const GATE_SCALE = 3.2061; // scale-table shipped-castle-wall-gate runtimeScale
const WIDEST_RADIUS = Math.max(
  CONFIG.player.capsuleRadius,
  ...Object.values(CONFIG.fauna.species).map((s) => s.capsuleRadius),
);
/** Clearance each side of the widest body, m. */
const CLEARANCE_M = 0.05;

/** The gate's triangles, placed as the lab places it: rotY PI/2 at the scale above. */
function placedGate(): { vertices: Float32Array; indices: Uint32Array } {
  const buf = readFileSync(GATE_GLB);
  const jl = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jl).toString());
  const bin = buf.subarray(20 + jl + 8);
  const verts: number[] = [];
  const idx: number[] = [];
  for (const mesh of json.meshes) for (const p of mesh.primitives) {
    const a = json.accessors[p.attributes.POSITION];
    const bv = json.bufferViews[a.bufferView];
    const off = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const stride = bv.byteStride ?? 12;
    const base = verts.length / 3;
    for (let i = 0; i < a.count; i++) verts.push(bin.readFloatLE(off + i * stride), bin.readFloatLE(off + i * stride + 4), bin.readFloatLE(off + i * stride + 8));
    const ia = json.accessors[p.indices];
    const ibv = json.bufferViews[ia.bufferView];
    const io = (ibv.byteOffset ?? 0) + (ia.byteOffset ?? 0);
    for (let i = 0; i < ia.count; i++) idx.push(base + (ia.componentType === 5125 ? bin.readUInt32LE(io + i * 4) : bin.readUInt16LE(io + i * 2)));
  }
  const m = new THREE.Matrix4().makeRotationY(Math.PI / 2).multiply(new THREE.Matrix4().makeScale(GATE_SCALE, GATE_SCALE, GATE_SCALE));
  const v = new THREE.Vector3();
  const out = new Float32Array(verts.length);
  for (let i = 0; i < verts.length; i += 3) {
    v.set(verts[i]!, verts[i + 1]!, verts[i + 2]!).applyMatrix4(m);
    out.set([v.x, v.y, v.z], i);
  }
  return { vertices: out, indices: new Uint32Array(idx) };
}

await RAPIER.init();

test('the gate model is read as a closed triangle mesh (sanity)', () => {
  const { indices } = placedGate();
  assert.ok(indices.length > 300, 'the gate has triangles');
});

test('the passage is at least the widest body wide, with clearance', async () => {
  const world = new RAPIER.World({ x: 0, y: -9.8, z: 0 });
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const { vertices, indices } = placedGate();
  addBodyTrimesh({ rapier: RAPIER, world } as never, body, vertices, indices, 'prop' as never);
  world.step();
  const need = 2 * WIDEST_RADIUS + 2 * CLEARANCE_M;
  for (const y of [0.5, 1.0]) {
    const open: number[] = [];
    for (let x = -1.2; x <= 1.2; x += 0.01) {
      if (!world.castRay(new RAPIER.Ray({ x, y, z: -4 }, { x: 0, y: 0, z: 1 }), 8, true)) open.push(x);
    }
    assert.ok(open.length > 0, `there is a passage at height ${y}`);
    const width = open[open.length - 1]! - open[0]!;
    assert.ok(width >= need, `passage ${width.toFixed(2)} m >= ${need.toFixed(2)} m (widest radius ${WIDEST_RADIUS} m) at height ${y}`);
  }
  world.free();
});

test('the jambs block either side of the passage', async () => {
  const world = new RAPIER.World({ x: 0, y: -9.8, z: 0 });
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const { vertices, indices } = placedGate();
  addBodyTrimesh({ rapier: RAPIER, world } as never, body, vertices, indices, 'prop' as never);
  world.step();
  const cast = (x: number) => world.castRay(new RAPIER.Ray({ x, y: 0.5, z: -4 }, { x: 0, y: 0, z: 1 }), 8, true);
  assert.ok(cast(-1.2), 'left of the passage is solid');
  assert.ok(cast(1.2), 'right of the passage is solid');
  world.free();
});
