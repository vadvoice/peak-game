import * as THREE from 'three';
import { CONFIG, SCALE_TABLE, targetHeightFor } from '@peak/game-config';
import { enableShadows, loadGltf, placeProp } from '../assets/loadGltf';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { addFortBuildings, addPathVerge } from './dressing';
import { addGrassClumps, addNatureKitProps } from './foliage';

const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

function addStaticCollider(
  physics: PhysicsWorld,
  size: THREE.Vector3,
  position: THREE.Vector3,
  rotationY: number,
  rotationX = 0,
): void {
  _euler.set(rotationX, rotationY, 0);
  _quat.setFromEuler(_euler);

  const { rapier: RAPIER, world } = physics;
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed()
      .setTranslation(position.x, position.y, position.z)
      .setRotation({ x: _quat.x, y: _quat.y, z: _quat.z, w: _quat.w }),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
      .setFriction(0.9)
      .setCollisionGroups(
        groups(
          Layers.GROUND,
          Layers.PLAYER | Layers.DUMMY | Layers.PROP | Layers.ALLY,
        ),
      ),
    body,
  );
}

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
  addStaticCollider(physics, size, position, rotationY, rotationX);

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

/** Soft raised banks — break flat elongated strip without streaming. */
function addPathBanks(
  physics: PhysicsWorld,
  scene: THREE.Scene,
): void {
  // Left bank mid-approach
  addStaticBox(
    physics,
    scene,
    new THREE.Vector3(10, 1.1, 6),
    new THREE.Vector3(-11, 0.4, 8),
    0.18,
    0x7a6340,
  );
  // Right mid-path cut / berm
  addStaticBox(
    physics,
    scene,
    new THREE.Vector3(8, 0.9, 5.5),
    new THREE.Vector3(10.5, 0.3, -6),
    -0.22,
    0x6e5a38,
  );
  // Hub clearing berm (south)
  addStaticBox(
    physics,
    scene,
    new THREE.Vector3(9, 0.85, 5),
    new THREE.Vector3(-10, 0.28, 42),
    0.12,
    0x746038,
  );
}

async function addPalisadeGate(scene: THREE.Scene): Promise<void> {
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
    placeProp(root, { targetHeight });
    wrapper.add(root);
    wrapper.position.set(x, 0, z);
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

/** Apply a scale-table collider (half-extents → full size for addStaticCollider). */
function addTableCollider(physics: PhysicsWorld, id: string): void {
  const entry = SCALE_TABLE.colliders[id];
  if (!entry) throw new Error(`Missing scale-table collider "${id}"`);
  const hx = entry.halfExtents[0] ?? 0;
  const hy = entry.halfExtents[1] ?? 0;
  const hz = entry.halfExtents[2] ?? 0;
  const px = entry.position[0] ?? 0;
  const py = entry.position[1] ?? 0;
  const pz = entry.position[2] ?? 0;
  addStaticCollider(
    physics,
    new THREE.Vector3(hx * 2, hy * 2, hz * 2),
    new THREE.Vector3(px, py, pz),
    entry.rotationY,
  );
}

/**
 * Elongated dressed strip (~80×160): south hire hub → path → fort gate.
 * Always loaded; streaming deferred (OPEN-WORLD-REGIONS W1).
 */
export async function buildTestChunk(
  physics: PhysicsWorld,
  scene: THREE.Scene,
): Promise<void> {
  const { rapier: RAPIER, world } = physics;

  // Ground plane — warmer autumn earth (80 × 160 along Z)
  const groundBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.25, 10),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(40, 0.25, 80)
      .setFriction(1)
      .setCollisionGroups(
        groups(
          Layers.GROUND,
          Layers.PLAYER | Layers.DUMMY | Layers.PROP | Layers.ALLY,
        ),
      ),
    groundBody,
  );

  const ground = new THREE.Mesh(
    new THREE.BoxGeometry(80, 0.5, 160),
    new THREE.MeshStandardMaterial({
      color: 0x9a7a48,
      roughness: 0.95,
      metalness: 0,
    }),
  );
  ground.position.set(0, -0.25, 10);
  ground.receiveShadow = true;
  scene.add(ground);

  // Path strip: hub (south) through gate threshold into fort
  const path = new THREE.Mesh(
    new THREE.BoxGeometry(4.5, 0.06, 110),
    new THREE.MeshStandardMaterial({
      color: 0xb89858,
      roughness: 1,
      metalness: 0,
    }),
  );
  path.position.set(0, 0.03, 10);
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

  addPathBanks(physics, scene);

  // Fort / gate: Rapier boxes from scale-table (aligned to placed fence AABB)
  addTableCollider(physics, 'gate-wing-left');
  addTableCollider(physics, 'gate-wing-right');
  addTableCollider(physics, 'gate-lintel');
  addTableCollider(physics, 'gate-floor');
  addTableCollider(physics, 'palisade-left');
  addTableCollider(physics, 'palisade-right');
  addTableCollider(physics, 'palisade-rear-left');
  addTableCollider(physics, 'palisade-rear-right');

  await addPalisadeGate(scene);
  await addFortBuildings(scene);
  await addPathVerge(scene);
  await addGrassClumps(scene);
  await addNatureKitProps(scene);
}
