import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { CONFIG } from '@peak/game-config';
import {
  enableShadows,
  fitHeightFeetOnGround,
  loadGltf,
} from '../assets/loadGltf';
import {
  attachCharacterVisual,
  createProceduralMotion,
  type ProceduralMotion,
} from '../feel/proceduralMotion';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { applyAllyEarthTint } from './mainCharacterAccent';
import {
  createCharacterAnimator,
  type CharacterAnimator,
  type CharacterClips,
} from './characterAnimator';
import type { Ally } from './ally';
import { allyTakeHit } from './allyCombatFeel';
import { resetAllyMelee } from './allyMelee';
import { resetAllyMoveVel } from './allyMove';
import { attachSword, shareTintedMaterial } from './weapon';
import type { HitResult, MeleeHit } from '../combat/melee';

export type VillagerKind = 'rogue' | 'rogueHooded';

export type Villager = {
  kind: VillagerKind;
  mesh: THREE.Group;
  /** Skinned character root (hand socket lives here). */
  visual: THREE.Object3D;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
  yaw: number;
  lastYaw: number;
  groundedY: number;
  horizontalSpeed: number;
  hopCd: number;
  verticalVel: number;
  animator: CharacterAnimator;
  motion: ProceduralMotion;
  flashMaterials: THREE.MeshStandardMaterial[];
  setTranslation: (x: number, y: number, z: number) => void;
  syncMesh: () => void;
};

const KIND_PATH: Record<VillagerKind, string> = {
  rogue: '/models/characters/Rogue.glb',
  rogueHooded: '/models/characters/Rogue_Hooded.glb',
};

const templates = new Map<VillagerKind, THREE.Object3D>();

async function loadTemplate(kind: VillagerKind): Promise<THREE.Object3D> {
  const hit = templates.get(kind);
  if (hit) return hit;
  const gltf = await loadGltf(KIND_PATH[kind]);
  templates.set(kind, gltf.scene);
  return gltf.scene;
}

export async function createVillager(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  spawn: { x: number; y: number; z: number },
  clips: CharacterClips,
  opts: {
    kind: VillagerKind;
    homeX: number;
    homeZ: number;
    tintHue?: number;
    /** When false, skip hire interact outline (ambient life NPCs). Default true. */
    hireable?: boolean;
  },
): Promise<Villager> {
  const { rapier: RAPIER, world } = physics;
  const { capsuleHalfHeight, capsuleRadius } = CONFIG.party;
  const visualHeight = CONFIG.world.allyHeight;
  const capsuleHeight = capsuleHalfHeight * 2 + capsuleRadius * 2;
  const tintHue = opts.tintHue ?? 0.1;

  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      spawn.x,
      spawn.y,
      spawn.z,
    ),
  );
  body.userData = { name: 'villager' };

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

  const controller = world.createCharacterController(
    CONFIG.physics.controllerOffset,
  );
  controller.setUp({ x: 0, y: 1, z: 0 });
  controller.enableAutostep(
    CONFIG.physics.autostepMaxHeight,
    CONFIG.physics.autostepMinWidth,
    true,
  );
  controller.enableSnapToGround(CONFIG.physics.snapToGround);
  controller.setApplyImpulsesToDynamicBodies(true);
  controller.setCharacterMass(CONFIG.physics.characterMass);
  controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
  controller.setMinSlopeSlideAngle((40 * Math.PI) / 180);

  const template = await loadTemplate(opts.kind);
  const visual = SkeletonUtils.clone(template);
  enableShadows(visual);
  fitHeightFeetOnGround(visual, visualHeight);
  visual.position.y -= capsuleHeight / 2;
  const flashMaterials = shareTintedMaterial(visual, tintHue);
  applyAllyEarthTint(flashMaterials);

  const mesh = new THREE.Group();
  const { visualRoot, restScale } = attachCharacterVisual(mesh, visual);
  mesh.traverse((obj) => {
    obj.userData.skipCameraCollision = true;
  });
  scene.add(mesh);

  const animator = createCharacterAnimator(visual, clips, {
    idleB: Math.random() < 0.5,
  });
  const motion = createProceduralMotion(
    visualRoot,
    restScale,
    Math.random(),
  );

  const villager: Villager = {
    kind: opts.kind,
    mesh,
    visual,
    body,
    collider,
    controller,
    yaw: Math.random() * Math.PI * 2,
    lastYaw: 0,
    groundedY: spawn.y,
    horizontalSpeed: 0,
    hopCd: 0,
    verticalVel: 0,
    animator,
    motion,
    flashMaterials,
    setTranslation(x, y, z) {
      body.setNextKinematicTranslation({ x, y, z });
    },
    syncMesh() {
      const t = body.translation();
      mesh.position.set(t.x, t.y, t.z);
      mesh.rotation.y = villager.yaw;
    },
  };

  villager.syncMesh();
  return villager;
}

/**
 * Arm a villager and wrap as a squad Ally (keeps Rogue mesh + KCC).
 * Brain hook: the hub brain (villages/npcActivity attachVillagerBrain) is left on the
 * body the caller drops from the pool. A squad brain attaches here when squad code owns it.
 */
export async function promoteVillagerToAlly(
  villager: Villager,
  opts: {
    speedScale?: number;
    slotLag?: number;
    slotIndex?: number;
  } = {},
): Promise<Ally> {
  await attachSword(villager.visual);

  const maxHp = CONFIG.combat.squadRoles.fighter.maxHp;
  let alive = true;

  const ally: Ally = {
    team: 'party',
    mesh: villager.mesh,
    body: villager.body,
    collider: villager.collider,
    controller: villager.controller,
    yaw: villager.yaw,
    lastYaw: villager.lastYaw,
    speedScale: opts.speedScale ?? 1,
    slotLag: opts.slotLag ?? 0,
    slotIndex: opts.slotIndex ?? 0,
    role: 'fighter',
    hired: true,
    rangedReleasing: false,
    rangedTarget: null,
    hp: maxHp,
    maxHp,
    iFrames: 0,
    corpseTimer: 0,
    groundedY: villager.groundedY,
    horizontalSpeed: 0,
    locoLocalX: 0,
    locoLocalZ: 0,
    attackCd: 0.2 + Math.random() * 0.4,
    meleeStep: 0,
    meleePoolIndex: -1,
    swingSeq: 0,
    meleeIdleLeft: 0,
    pushVx: 0,
    pushVz: 0,
    isGuarding: true,
    chargeTarget: null,
    chargeRetargetCd: 0,
    chargeSprintTime: 0,
    chargeMomentum: 0,
    chargeContactCd: 0,
    hopCd: 0,
    verticalVel: 0,
    animator: villager.animator,
    motion: villager.motion,
    flashMaterials: villager.flashMaterials,
    get alive() {
      return alive;
    },
    set alive(v: boolean) {
      alive = v;
    },
    position: () => villager.body.translation(),
    takeHit(hit: MeleeHit): HitResult {
      return allyTakeHit(ally, hit, clearCombatOnDeath);
    },
    setTranslation(x, y, z) {
      villager.body.setNextKinematicTranslation({ x, y, z });
    },
    clearChargeState() {
      ally.chargeTarget = null;
      ally.chargeRetargetCd = 0;
      ally.chargeSprintTime = 0;
      ally.chargeMomentum = 0;
    },
    setFloorSit(on) {
      if (!alive) return;
      ally.animator.setActivity(on ? 'sitFloorIdle' : null);
    },
    standFromFloorSit() {
      if (!alive) return;
      ally.animator.setActivity(null);
      ally.animator.playFull('sitFloorStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
    },
    snapTo(x, y, z, yaw) {
      villager.body.setNextKinematicTranslation({ x, y, z });
      villager.body.setTranslation({ x, y, z }, true);
      ally.yaw = yaw;
      ally.lastYaw = yaw;
      ally.motion.reset();
      ally.groundedY = y;
      ally.pushVx = 0;
      ally.pushVz = 0;
      ally.horizontalSpeed = 0;
      ally.locoLocalX = 0;
      ally.locoLocalZ = 0;
      resetAllyMoveVel(ally);
      resetAllyMelee(ally);
      ally.attackCd = 0.2 + Math.random() * 0.5;
      ally.meleeStep = 0;
      ally.meleePoolIndex = -1;
      ally.meleeIdleLeft = 0;
      ally.rangedReleasing = false;
      ally.rangedTarget = null;
      ally.isGuarding = true;
      ally.clearChargeState();
      ally.reviveAtFullHp();
      villager.mesh.position.set(x, y, z);
      villager.mesh.rotation.y = yaw;
    },
    syncMesh() {
      const t = villager.body.translation();
      villager.mesh.position.set(t.x, t.y, t.z);
      villager.mesh.rotation.y = ally.yaw;
    },
    reviveAtFullHp() {
      alive = true;
      ally.hp = ally.maxHp;
      ally.iFrames = 0;
      ally.corpseTimer = 0;
      ally.collider.setEnabled(true);
      ally.animator.stopOneShots();
      ally.animator.setActivity(null);
    },
  };

  const clearCombatOnDeath = (): void => {
    resetAllyMelee(ally);
    ally.attackCd = 0;
    ally.meleeStep = 0;
    ally.meleePoolIndex = -1;
    ally.meleeIdleLeft = 0;
    ally.pushVx = 0;
    ally.pushVz = 0;
    ally.rangedReleasing = false;
    ally.rangedTarget = null;
    ally.clearChargeState();
    ally.animator.stopOneShots();
  };

  return ally;
}
