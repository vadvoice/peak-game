import * as THREE from 'three';
import { CONFIG, Layers, targetHeightFor } from '@peak/game-config';
import { enableShadows, loadGltf, placeProp } from '../assets/loadGltf';
import type { PhysicsWorld } from '../physics/world';
import { addFortBuildings, addPathVerge } from './dressing';
import type { DebrisPool } from './debrisPool';
import type {
  DestructibleBreakBudget,
  DestructibleProp,
} from './destructibles';
import { addGrassClumps, addNatureKitProps } from './foliage';
import {
  addFixedCuboid,
  addWorldTableCollider,
} from './staticColliders';
import type { HeightSampler } from './types';

function addStaticBox(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  size: THREE.Vector3,
  position: THREE.Vector3,
  rotationY: number,
  color: number,
  receiveShadow = true,
  rotationX = 0,
): void {
  addFixedCuboid(physics, size, position, rotationY, Layers.GROUND, rotationX);

  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(size.x, size.y, size.z),
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.85,
      metalness: 0.05,
    }),
  );
  mesh.position.copy(position);
  mesh.rotation.set(rotationX, rotationY, 0, 'YXZ');
  mesh.castShadow = true;
  mesh.receiveShadow = receiveShadow;
  scene.add(mesh);
}

/**
 * Continuous climbable ramp (rotated box). Pitch kept under character max slope (~50°).
 * Ascends toward -local Z (into the approach path when rotationY ≈ 0).
 */
function addRamp(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  width: number,
  run: number,
  rise: number,
  baseCenter: THREE.Vector3,
  rotationY: number,
  color: number,
): void {
  const pitch = Math.atan2(rise, run);
  const length = Math.hypot(run, rise);
  const thickness = 0.35;
  const midY = thickness / 2 + rise / 2;
  const midZLocal = -run / 2;
  const cosY = Math.cos(rotationY);
  const sinY = Math.sin(rotationY);
  const position = new THREE.Vector3(
    baseCenter.x + sinY * midZLocal,
    baseCenter.y + midY,
    baseCenter.z + cosY * midZLocal,
  );
  addStaticBox(
    physics,
    scene,
    new THREE.Vector3(width, thickness, length),
    position,
    rotationY,
    color,
    true,
    -pitch,
  );
}

/** Soft raised banks — sit on landform feet so flanks don't float. */
function addPathBanks(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler,
): void {
  const place = (
    size: THREE.Vector3,
    x: number,
    localY: number,
    z: number,
    rotY: number,
    color: number,
  ): void => {
    const y = sampler.sampleHeight(x, z) + localY;
    addStaticBox(physics, scene, size, new THREE.Vector3(x, y, z), rotY, color);
  };
  // Left bank mid-approach
  place(new THREE.Vector3(10, 1.1, 6), -11, 0.4, 8, 0.18, 0x7a6340);
  // Right mid-path cut / berm
  place(new THREE.Vector3(8, 0.9, 5.5), 10.5, 0.3, -6, -0.22, 0x6e5a38);
  // Hub clearing berm (south)
  place(new THREE.Vector3(9, 0.85, 5), -10, 0.28, 42, 0.12, 0x746038);
}

async function addPalisadeGate(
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

  const place = (
    src: THREE.Object3D,
    x: number,
    z: number,
    rotY: number,
    targetHeight: number,
    openGate = false,
  ): void => {
    const wrapper = new THREE.Group();
    const root = src.clone(true);
    enableShadows(root);
    if (openGate) {
      root.traverse((obj) => {
        if (/door/i.test(obj.name)) obj.visible = false;
      });
    }
    root.rotation.y = rotY;
    const feetY = sampler.sampleHeight(x, z);
    placeProp(root, { targetHeight, feetY: 0 });
    wrapper.add(root);
    wrapper.position.set(x, feetY, z);
    scene.add(wrapper);
  };

  // Open gate on the approach axis
  place(gateGltf.scene, 0, -24, faceApproach, gateHeight, true);

  // Continuous front palisade wings (left / right of gate)
  for (const side of [-1, 1] as const) {
    for (const step of [1, 2, 3]) {
      place(
        fenceGltf.scene,
        side * step * span,
        -24,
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

/**
 * Elongated dressed strip (~80×160): south hire hub → path → fort gate.
 * Always loaded; streaming deferred (OPEN-WORLD-REGIONS W1).
 * Ground mesh/physics owned by landform; midground props use `sampler` feet Y.
 */
export async function buildTestChunk(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  debris: DebrisPool,
  breakBudget: DestructibleBreakBudget,
  sampler: HeightSampler = { sampleHeight: () => 0 },
): Promise<DestructibleProp[]> {
  // Path strip overlay on the flattened heightfield corridor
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

  addRamp(
    physics,
    scene,
    4,
    7,
    1.35,
    new THREE.Vector3(0, 0, 0),
    0,
    0x8a7340,
  );
  addRamp(
    physics,
    scene,
    3.2,
    6,
    1.2,
    new THREE.Vector3(-4.2, 0, -9),
    0.35,
    0x7e6538,
  );

  addPathBanks(physics, scene, sampler);

  // Fort / gate: Rapier boxes from scale-table (aligned to placed fence AABB)
  addWorldTableCollider(physics, 'gate-wing-left');
  addWorldTableCollider(physics, 'gate-wing-right');
  addWorldTableCollider(physics, 'gate-lintel');
  addWorldTableCollider(physics, 'gate-floor');
  addWorldTableCollider(physics, 'palisade-left');
  addWorldTableCollider(physics, 'palisade-right');
  addWorldTableCollider(physics, 'palisade-rear-left');
  addWorldTableCollider(physics, 'palisade-rear-right');

  await addPalisadeGate(scene, sampler);
  await addFortBuildings(physics, scene, sampler);
  const { destructibles } = await addPathVerge(
    physics,
    scene,
    debris,
    breakBudget,
    sampler,
  );
  await addGrassClumps(scene, sampler);
  await addNatureKitProps(physics, scene, sampler);
  return destructibles;
}
