import type { ObjectId } from '@peak/game-config';
import { Layers } from '@peak/game-config';
import type { LabCastleKind, LabCastlePiece } from '@peak/scenarios';
import * as THREE from 'three';
import { placeObject, type PlaceObjectDeps, type PlacedObject } from '../objects/placeObject';
import { groups } from '../physics/layers';

/** Black stain for the back door: darkens every standard material on the model. */
function blackStain(model: THREE.Object3D): void {
  model.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      mat.color.multiplyScalar(0.18);
      mat.roughness = Math.max(mat.roughness, 0.9);
    }
  });
}

/** Castle kit unit per piece kind (library ids in structures.ts). */
const CASTLE_OBJECT = {
  straight: 'castle_wall_straight',
  corner: 'castle_wall_corner',
  gate: 'castle_wall_gate',
  tower: 'castle_tower_square',
} satisfies Record<LabCastleKind, ObjectId>;

/** Wall piece half-footprint (the kit piece is 3.2 m square). */
const WALL_HALF_M = 1.6;
/** Back steps: each one this much lower than the last, this deep (metres). */
const STEP_RISE_M = 0.2;
const STEP_DEPTH_M = 0.6;
const STEP_COUNT = 3;

/** Lab castle ring: non-breakable solids placed through the library (no debris, no breakage). */
export async function placeLabCastle(deps: PlaceObjectDeps, pieces: readonly LabCastlePiece[]): Promise<PlacedObject[]> {
  const out: PlacedObject[] = [];
  const ground = deps.sampler ?? { sampleHeight: () => 0 };
  for (const p of pieces) {
    // A lifted piece stands on the ground under it plus its plinth lift.
    const seat = p.lift ? { ...deps, sampler: { sampleHeight: (x: number, z: number) => ground.sampleHeight(x, z) + p.lift! } } : deps;
    // A gate's jambs block; the passage between them stays open for the hero.
    out.push(
      await placeObject(seat, CASTLE_OBJECT[p.kind], p, {
        breakable: false,
        colliderBounds: p.kind === 'gate' ? 'doorway' : undefined,
        dress: p.dark ? blackStain : undefined,
      }),
    );
  }
  placeBackTerrace(deps, pieces);
  return out;
}

/**
 * The raised back wall: a stone plinth under its lifted pieces, and steps climbing to it from outside,
 * centred on the back gate. Each step is a fixed box, with the same collider as its mesh.
 */
function placeBackTerrace(deps: PlaceObjectDeps, pieces: readonly LabCastlePiece[]): void {
  const lifted = pieces.filter((p) => (p.lift ?? 0) > 0);
  const gate = lifted.find((p) => p.kind === 'gate');
  if (!lifted.length || !gate) return;
  const lift = lifted[0]!.lift!;
  const z = lifted[0]!.z;
  // The terrace stands on the ground under the gate, so the plinth and steps follow the hill's base there.
  const base = (deps.sampler ?? { sampleHeight: () => 0 }).sampleHeight(gate.x, z);
  const xs = lifted.map((p) => p.x);
  const x0 = Math.min(...xs) - WALL_HALF_M;
  const x1 = Math.max(...xs) + WALL_HALF_M;

  // The plinth runs under the wall run, between the towers, and its top is the passage floor.
  addStoneBox(deps, (x0 + x1) / 2, base + lift / 2, z, (x1 - x0) / 2, lift / 2, WALL_HALF_M);
  // Steps outside the back wall, lowest furthest out, each the width of the gate.
  for (let k = 0; k < STEP_COUNT; k++) {
    const top = lift - STEP_RISE_M * (k + 1);
    const stepZ = z - WALL_HALF_M - STEP_DEPTH_M / 2 - STEP_DEPTH_M * k;
    addStoneBox(deps, gate.x, base + top / 2, stepZ, WALL_HALF_M, top / 2, STEP_DEPTH_M / 2);
  }
}

/** One static stone box: a mesh in the parent, and a fixed collider the hero stands on. */
function addStoneBox(deps: PlaceObjectDeps, cx: number, cy: number, cz: number, hx: number, hy: number, hz: number): void {
  const { rapier: RAPIER, world } = deps.physics;
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation(cx, cy, cz)
      .setFriction(1)
      .setCollisionGroups(groups(Layers.GROUND, Layers.PLAYER | Layers.DUMMY | Layers.PROP | Layers.ALLY | Layers.DEBRIS)),
    body,
  );
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2),
    new THREE.MeshStandardMaterial({ color: 0x6b6358, roughness: 0.95, metalness: 0.02 }),
  );
  mesh.position.set(cx, cy, cz);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'castle-back-stone';
  deps.parent.add(mesh);
}
