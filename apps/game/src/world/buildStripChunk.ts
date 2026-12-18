import * as THREE from 'three';
import { CONFIG, Layers, targetHeightFor } from '@peak/game-config';
import { loadGltf } from '../assets/loadGltf';
import type { PhysicsWorld } from '../physics/world';
import { addFortBuildings, addPathVerge } from './dressing';
import type { DebrisPool } from './debrisPool';
import type {
  DestructibleBreakBudget,
  DestructibleProp,
} from './destructibles';
import { addStripEdgeCap } from './edgeCap';
import { addGrassClumps, addNatureKitProps } from './foliage';
import { mountSolid } from './seatSolid';
import type { SoftFoliageSystem } from './softFoliage';
import type { HeightSampler } from './types';

async function addPalisadeGate(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler,
): Promise<void> {
  const [gateGltf, fenceGltf] = await Promise.all([
    loadGltf('/models/environment/fence_wood_straight_gate.gltf'),
    loadGltf('/models/environment/fence_wood_straight.gltf'),
  ]);

  // Hexagon fences authored on the hex edge (X≈-1). Rotate π/2 so the face
  // spans X (path width) and faces the approach (+Z). Heights from CONFIG.world.
  const faceApproach = Math.PI / 2;
  const fenceHeight = targetHeightFor(
    'shipped-fence-wood-straight',
    CONFIG.world,
  );
  const gateHeight = targetHeightFor(
    'shipped-fence-wood-straight-gate',
    CONFIG.world,
  );
  // Scaled fence spans ~6.3 m along X — step segments by that pitch.
  const span = 6.2;
  const { fortYard } = CONFIG.landform.aps;
  // Gate face sits ~2 m south of fort-yard stamp center (approach threshold).
  const gateZ = fortYard.z + 2;

  const place = (
    src: THREE.Object3D,
    x: number,
    z: number,
    rotY: number,
    targetHeight: number,
    openGate = false,
  ): void => {
    const piece = src.clone(true);
    if (openGate) {
      piece.traverse((obj) => {
        if (/door/i.test(obj.name)) obj.visible = false;
      });
    }
    // Long wall: both ends sit on the heightfield. Hidden door meshes stay a throat.
    mountSolid(physics, piece, scene, {
      x,
      z,
      rotY,
      targetHeight,
      sampler,
      membership: Layers.GROUND,
      mode: 'conform',
    });
  };

  // Open gate on the approach axis
  place(gateGltf.scene, 0, gateZ, faceApproach, gateHeight, true);

  // Continuous front palisade wings (left / right of gate)
  for (const side of [-1, 1] as const) {
    for (const step of [1, 2, 3]) {
      place(
        fenceGltf.scene,
        side * step * span,
        gateZ,
        faceApproach,
        fenceHeight,
      );
    }
  }

  // Side walls along the approach corridor (stacked facing the path)
  for (const side of [-1, 1] as const) {
    const yaw = faceApproach + side * 0.1;
    for (const z of [-12, -16, -20, -28, -32]) {
      place(fenceGltf.scene, side * 8.5, z, yaw, fenceHeight);
    }
  }

  // Rear Sich wall behind cabins
  for (const side of [-1, 1] as const) {
    place(fenceGltf.scene, side * span, -34, faceApproach, fenceHeight);
    place(fenceGltf.scene, side * span * 2, -34, faceApproach, fenceHeight);
  }
}

export type BuildStripChunkOptions = {
  softFoliage?: SoftFoliageSystem;
  /**
   * Critical boot: path, palisade, fort, verge, grass.
   * Nature kit + edge cliffs load later via `dressStripBackground`.
   */
  criticalOnly?: boolean;
};

/**
 * Authored V0 strip midground: path dress, fort/palisade, verge, foliage.
 * Ground mesh/physics owned by landform; props use `sampler` feet Y.
 * Called from `dressChunk` after river water (OPEN-WORLD stream D).
 */
export async function buildStripChunk(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  debris: DebrisPool,
  breakBudget: DestructibleBreakBudget,
  sampler: HeightSampler = { sampleHeight: () => 0 },
  opts: BuildStripChunkOptions = {},
): Promise<DestructibleProp[]> {
  const softFoliage = opts.softFoliage;
  const criticalOnly = opts.criticalOnly === true;

  // Visual path strip on the flattened heightfield corridor (no physics — sampler is ground truth).
  const pathY = sampler.sampleHeight(0, 10) + 0.03;
  const path = new THREE.Mesh(
    new THREE.BoxGeometry(4.5, 0.06, 110),
    new THREE.MeshStandardMaterial({
      color: 0xb89858,
      roughness: 1,
      metalness: 0,
    }),
  );
  path.position.set(0, pathY, 10);
  path.receiveShadow = true;
  path.userData.skipCameraCollision = true;
  scene.add(path);

  // Palisade / gate colliders are created with each seated segment (no absolute boxes).
  // No gate-floor slab — heightfield + path stamp own the threshold (P1-02).
  await addPalisadeGate(physics, scene, sampler);
  await addFortBuildings(physics, scene, sampler);
  const { destructibles } = await addPathVerge(
    physics,
    scene,
    debris,
    breakBudget,
    sampler,
  );
  await addGrassClumps(scene, sampler, softFoliage);
  if (!criticalOnly) {
    await addNatureKitProps(physics, scene, sampler);
    // Perimeter mountains + containment walls — finish strip edge, no void fall-off
    await addStripEdgeCap(physics, scene, sampler);
  }
  return destructibles;
}

/** Post-Play background dress: trees/rocks + perimeter edge. */
export async function dressStripBackground(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler,
): Promise<void> {
  await addNatureKitProps(physics, scene, sampler);
  await addStripEdgeCap(physics, scene, sampler);
}
