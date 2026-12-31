import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { CONFIG, type SquadRole } from '@peak/game-config';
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
import {
  type Damageable,
  type HitResult,
  type MeleeHit,
} from '../combat/melee';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import {
  createCharacterAnimator,
  type CharacterAnimator,
  type CharacterClips,
} from './characterAnimator';
import { allyTakeHit } from './allyCombatFeel';
import { cancelAllyMelee, resetAllyMelee } from './allyMelee';
import { resetAllyMoveVel } from './allyMove';
import { applyAllyEarthTint } from './mainCharacterAccent';
import { applyWarmRim } from '../rendering/warmRim';
import {
  attachBow,
  attachNockArrow,
  attachShield,
  attachStaff,
  attachSword,
  shareTintedMaterial,
} from './weapon';

export type Ally = Damageable & {
  mesh: THREE.Group;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
  yaw: number;
  lastYaw: number;
  speedScale: number;
  slotLag: number;
  /** Formation / kick-punch variety index. */
  slotIndex: number;
  role: SquadRole;
  /** Hired Rogue — full 1H pool, no shield. */
  hired: boolean;
  /** Cloned bow arrow, hidden until draw. Hired fighters omit this. */
  nockArrow?: THREE.Object3D | null;
  bow?: THREE.Object3D | null;
  staff?: THREE.Object3D | null;
  /** True while the release/shoot clip is playing after a ranged windup. */
  rangedReleasing: boolean;
  /** Locked ranged target for the in-flight shot. */
  rangedTarget: Damageable | null;
  hp: number;
  maxHp: number;
  iFrames: number;
  /** Seconds until corpse removed from squad (≤0 while alive). */
  corpseTimer: number;
  groundedY: number;
  horizontalSpeed: number;
  /** Body-relative loco axes for Hold/Form strafe/back (mixer). */
  locoLocalX: number;
  locoLocalZ: number;
  /** Seconds until the next ally saber tick. */
  attackCd: number;
  /** Swing count since idle reset; Hold uses 0 for the block riposte. */
  meleeStep: number;
  /** Last random pool index, or −1 before the first swing. */
  meleePoolIndex: number;
  /** Swings started by this ally; keys the seeded hit-variant pick. */
  swingSeq: number;
  /** Idle time since last swing; resets cycle when past meleeCycle.resetSec. */
  meleeIdleLeft: number;
  /** Decaying pushback from enemy hits (m/s). */
  pushVx: number;
  pushVz: number;
  /** Defensive posture; cleared on Charge, restored on Follow/Hold. */
  isGuarding: boolean;
  /** Locked Charge foe (object identity). */
  chargeTarget: Damageable | null;
  /** Countdown to next Charge target re-score (s). */
  chargeRetargetCd: number;
  /** Seconds sprinting toward a Charge target (builds momentum). */
  chargeSprintTime: number;
  /** 0–1; armed opening-strike window after sprint build. */
  chargeMomentum: number;
  /** Cooldown before next Charge body-contact prop hit (s). */
  chargeContactCd: number;
  /** Cooldown before next PROP hop (s). */
  hopCd: number;
  /** Vertical velocity for short hops (m/s); gravity applied in moveAlly. */
  verticalVel: number;
  animator: CharacterAnimator;
  motion: ProceduralMotion;
  flashMaterials: THREE.MeshStandardMaterial[];
  setTranslation: (x: number, y: number, z: number) => void;
  syncMesh: () => void;
  /** Snap to a world pose (respawn / encounter restart). */
  snapTo: (x: number, y: number, z: number, yaw: number) => void;
  /** Opening camp: loop Sit_Floor_Idle (already seated). */
  setFloorSit: (on: boolean) => void;
  /** Rise from floor sit; leaves loco to resume after the clip. */
  standFromFloorSit: () => void;
  /** Full HP + collider on (Hetman respawn / reform). */
  reviveAtFullHp: () => void;
  /** Clear Charge-only AI fields (order exit / reform). */
  clearChargeState: () => void;
};

/** Abort in-flight melee without touching full-body order clips (e.g. Charge dodge). */
export function cancelAllySwing(ally: Ally): void {
  cancelAllyMelee(ally);
}

const bodyTemplates = new Map<string, THREE.Object3D>();

async function loadBodyTemplate(path: string): Promise<THREE.Object3D> {
  const hit = bodyTemplates.get(path);
  if (hit) return hit;
  const gltf = await loadGltf(path);
  bodyTemplates.set(path, gltf.scene);
  return gltf.scene;
}

const ROLE_BODY: Record<SquadRole, string> = {
  fighter: '/models/characters/Knight.glb',
  archer: '/models/characters/Ranger.glb',
  mage: '/models/characters/Mage.glb',
};

export async function createAlly(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  spawn: { x: number; y: number; z: number },
  clips: CharacterClips,
  opts: {
    tintHue?: number;
    speedScale?: number;
    slotLag?: number;
    slotIndex?: number;
    role?: SquadRole;
  } = {},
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
  body.userData = { name: 'ally' };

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

  const role = opts.role ?? 'fighter';
  const template = await loadBodyTemplate(ROLE_BODY[role]);
  const visual = SkeletonUtils.clone(template);
  enableShadows(visual);
  fitHeightFeetOnGround(visual, visualHeight);
  visual.position.y -= capsuleHeight / 2;
  const flashMaterials = shareTintedMaterial(visual, tintHue);
  applyAllyEarthTint(flashMaterials);
  applyWarmRim(flashMaterials);

  const mesh = new THREE.Group();
  const { visualRoot, restScale } = attachCharacterVisual(mesh, visual);
  mesh.traverse((obj) => {
    obj.userData.skipCameraCollision = true;
  });
  scene.add(mesh);

  let bow: THREE.Object3D | null = null;
  let nockArrow: THREE.Object3D | null = null;
  let staff: THREE.Object3D | null = null;
  if (role === 'archer') {
    bow = await attachBow(visual);
    if (bow) nockArrow = await attachNockArrow(bow);
  } else if (role === 'mage') staff = await attachStaff(visual);
  else {
    await attachSword(visual);
    await attachShield(visual);
  }
  const animator = createCharacterAnimator(visual, clips, {
    idleB: Math.random() < 0.5,
  });
  animator.setBowGait(role === 'archer');
  const motion = createProceduralMotion(
    visualRoot,
    restScale,
    Math.random(),
  );

  const maxHp = CONFIG.combat.squadRoles[role].maxHp;
  let alive = true;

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

  const ally: Ally = {
    team: 'party',
    mesh,
    body,
    collider,
    controller,
    yaw: 0,
    lastYaw: 0,
    speedScale: opts.speedScale ?? 1,
    slotLag: opts.slotLag ?? 0,
    slotIndex: opts.slotIndex ?? 0,
    role,
    hired: false,
    nockArrow,
    bow,
    staff,
    rangedReleasing: false,
    rangedTarget: null,
    hp: maxHp,
    maxHp,
    iFrames: 0,
    corpseTimer: 0,
    groundedY: spawn.y,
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
    animator,
    motion,
    flashMaterials,
    get alive() {
      return alive;
    },
    set alive(v: boolean) {
      alive = v;
    },
    position: () => body.translation(),
    takeHit(hit: MeleeHit): HitResult {
      return allyTakeHit(ally, hit, clearCombatOnDeath);
    },
    setTranslation(x, y, z) {
      body.setNextKinematicTranslation({ x, y, z });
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
      body.setNextKinematicTranslation({ x, y, z });
      body.setTranslation({ x, y, z }, true);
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
      mesh.position.set(x, y, z);
      mesh.rotation.y = yaw;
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
    syncMesh() {
      const t = body.translation();
      mesh.position.set(t.x, t.y, t.z);
      mesh.rotation.y = ally.yaw;
    },
  };

  return ally;
}
