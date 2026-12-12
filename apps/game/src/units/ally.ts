import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { CONFIG } from '@peak/game-config';
import {
  enableShadows,
  fitHeightFeetOnGround,
  loadGltf,
} from '../assets/loadGltf';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import {
  createCharacterAnimator,
  type CharacterAnimator,
  type LocomotionClips,
} from './characterAnimator';

export type Ally = {
  mesh: THREE.Group;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  yaw: number;
  /** Multiplier on follow/charge horizontal speed. */
  speedScale: number;
  /** Extra meters behind ideal Follow slot. */
  slotLag: number;
  /** Last grounded capsule-center Y (independent of Hetman jump). */
  groundedY: number;
  /** Last XZ speed applied this fixed step (m/s). */
  horizontalSpeed: number;
  animator: CharacterAnimator;
  setTranslation: (x: number, y: number, z: number) => void;
  syncMesh: () => void;
};

let knightTemplate: THREE.Object3D | null = null;

async function loadKnightTemplate(): Promise<THREE.Object3D> {
  if (knightTemplate) return knightTemplate;
  const gltf = await loadGltf('/models/characters/Knight.glb');
  knightTemplate = gltf.scene;
  return knightTemplate;
}

export async function createAlly(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  spawn: { x: number; y: number; z: number },
  clips: LocomotionClips,
  opts: { tintHue?: number; speedScale?: number; slotLag?: number } = {},
): Promise<Ally> {
  const { rapier: RAPIER, world } = physics;
  const { capsuleHalfHeight, capsuleRadius } = CONFIG.party;
  const visualHeight = CONFIG.world.allyHeight;
  const capsuleHeight = capsuleHalfHeight * 2 + capsuleRadius * 2;
  const tintHue = opts.tintHue ?? 0.08;

  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      spawn.x,
      spawn.y,
      spawn.z,
    ),
  );

  const collider = world.createCollider(
    RAPIER.ColliderDesc.capsule(capsuleHalfHeight, capsuleRadius)
      .setFriction(0.7)
      .setCollisionGroups(
        groups(
          Layers.ALLY,
          Layers.GROUND | Layers.DUMMY | Layers.PROP,
        ),
      ),
    body,
  );

  const template = await loadKnightTemplate();
  const visual = SkeletonUtils.clone(template);
  enableShadows(visual);
  fitHeightFeetOnGround(visual, visualHeight);
  visual.position.y -= capsuleHeight / 2;

  // Per-ally material tint so clones do not share one color.
  visual.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map((m) => tintMaterial(m, tintHue));
    } else {
      obj.material = tintMaterial(obj.material, tintHue);
    }
  });

  const mesh = new THREE.Group();
  mesh.add(visual);
  mesh.traverse((obj) => {
    obj.userData.skipCameraCollision = true;
  });
  scene.add(mesh);

  const animator = createCharacterAnimator(visual, clips);

  const ally: Ally = {
    mesh,
    body,
    collider,
    yaw: 0,
    speedScale: opts.speedScale ?? 1,
    slotLag: opts.slotLag ?? 0,
    groundedY: spawn.y,
    horizontalSpeed: 0,
    animator,
    setTranslation(x, y, z) {
      body.setNextKinematicTranslation({ x, y, z });
    },
    syncMesh() {
      const t = body.translation();
      mesh.position.set(t.x, t.y, t.z);
      mesh.rotation.y = ally.yaw;
    },
  };

  return ally;
}

function tintMaterial(mat: THREE.Material, tintHue: number): THREE.Material {
  const cloned = mat.clone();
  if ('color' in cloned && cloned.color instanceof THREE.Color) {
    cloned.color.offsetHSL(tintHue - 0.08, 0.05, 0);
  }
  return cloned;
}
