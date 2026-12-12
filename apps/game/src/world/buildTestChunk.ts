import * as THREE from 'three';
import { enableShadows, loadGltf } from '../assets/loadGltf';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { addFoliagePlaceholders, addNatureKitProps } from './foliage';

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

async function addPalisadeGate(scene: THREE.Scene): Promise<void> {
  const [gateGltf, fenceGltf] = await Promise.all([
    loadGltf('/models/environment/fence_wood_straight_gate.gltf'),
    loadGltf('/models/environment/fence_wood_straight.gltf'),
  ]);

  // Hexagon fences are ~0.55m tall / ~1.15m wide, authored on the hex edge (X≈-1).
  // Rotate π/2 so the face spans X (path width) and faces the approach (+Z).
  const faceApproach = Math.PI / 2;
  const scale = 5.5;
  const _box = new THREE.Box3();
  const _size = new THREE.Vector3();
  const _center = new THREE.Vector3();

  const place = (
    src: THREE.Object3D,
    x: number,
    z: number,
    rotY: number,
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
    root.scale.setScalar(scale);
    root.rotation.y = rotY;
    wrapper.add(root);

    // Center feet on (x, 0, z) after scale/rotate
    _box.setFromObject(wrapper);
    _box.getCenter(_center);
    _box.getSize(_size);
    root.position.x -= _center.x;
    root.position.z -= _center.z;
    root.position.y -= _box.min.y;

    wrapper.position.set(x, 0, z);
    scene.add(wrapper);
  };

  // Gate opening centered on path; wings + side palisade along approach
  place(gateGltf.scene, 0, -24, faceApproach, true);
  place(fenceGltf.scene, -6.2, -24, faceApproach);
  place(fenceGltf.scene, 6.2, -24, faceApproach);
  place(fenceGltf.scene, -7.8, -20.5, faceApproach + 0.12);
  place(fenceGltf.scene, -7.8, -15.5, faceApproach + 0.12);
  place(fenceGltf.scene, 7.8, -20.5, faceApproach - 0.12);
  place(fenceGltf.scene, 7.8, -15.5, faceApproach - 0.12);
}

/** Greybox approach path: ground, ramps, stakes, palisade/gate beat. */
export async function buildTestChunk(
  physics: PhysicsWorld,
  scene: THREE.Scene,
): Promise<void> {
  const { rapier: RAPIER, world } = physics;

  // Ground plane
  const groundBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.25, 0),
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(40, 0.25, 40)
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
    new THREE.BoxGeometry(80, 0.5, 80),
    new THREE.MeshStandardMaterial({
      color: 0x8a7348,
      roughness: 0.95,
      metalness: 0,
    }),
  );
  ground.position.set(0, -0.25, 0);
  ground.receiveShadow = true;
  scene.add(ground);

  // Path strip (visual only)
  const path = new THREE.Mesh(
    new THREE.BoxGeometry(4.5, 0.06, 52),
    new THREE.MeshStandardMaterial({
      color: 0xa89060,
      roughness: 1,
      metalness: 0,
    }),
  );
  path.position.set(0, 0.03, -8);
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
    0x7a6840,
  );
  addRamp(
    physics,
    scene,
    3.2,
    6,
    1.2,
    new THREE.Vector3(-4.2, 0, -9),
    0.35,
    0x6e5c38,
  );

  // Stakes / blocks along path
  for (let i = 0; i < 8; i++) {
    const side = i % 2 === 0 ? -2.8 : 2.8;
    addStaticBox(
      physics,
      scene,
      new THREE.Vector3(0.35, 1.4, 0.35),
      new THREE.Vector3(side, 0.7, -6 - i * 2.2),
      0,
      0x5a4630,
    );
  }

  // Fort / gate: keep Rapier boxes, visuals come from KayKit wood fence
  addStaticCollider(
    physics,
    new THREE.Vector3(2.2, 4, 1.2),
    new THREE.Vector3(-3.2, 2, -24),
    0,
  );
  addStaticCollider(
    physics,
    new THREE.Vector3(2.2, 4, 1.2),
    new THREE.Vector3(3.2, 2, -24),
    0,
  );
  addStaticCollider(
    physics,
    new THREE.Vector3(8.5, 1.2, 1.2),
    new THREE.Vector3(0, 3.8, -24),
    0,
  );
  addStaticCollider(
    physics,
    new THREE.Vector3(3.5, 0.5, 4),
    new THREE.Vector3(0, 0.25, -22),
    0,
  );
  addStaticCollider(
    physics,
    new THREE.Vector3(1.5, 2.5, 8),
    new THREE.Vector3(-7, 1.25, -20),
    0.1,
  );
  addStaticCollider(
    physics,
    new THREE.Vector3(1.5, 2.5, 8),
    new THREE.Vector3(7, 1.25, -20),
    -0.1,
  );

  // Gate floor rise still needs a visible slab
  const gateFloor = new THREE.Mesh(
    new THREE.BoxGeometry(3.5, 0.5, 4),
    new THREE.MeshStandardMaterial({
      color: 0x6a5a40,
      roughness: 0.95,
      metalness: 0,
    }),
  );
  gateFloor.position.set(0, 0.25, -22);
  gateFloor.receiveShadow = true;
  scene.add(gateFloor);

  await addPalisadeGate(scene);

  addFoliagePlaceholders(scene);
  await addNatureKitProps(scene);
}
