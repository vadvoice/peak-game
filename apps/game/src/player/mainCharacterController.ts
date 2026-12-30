import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import {
  COMBAT_TUNING,
  CONFIG,
  type CombatContext,
  type CombatHealth,
  type CombatState,
  type ComboMoveId,
  type GroundForce,
  type HeroGestureKind,
  type WeaponSocketTune,
} from '@peak/game-config';
import {
  DEFAULT_COSSACK_RANK,
  type CossackRank,
} from '@peak/contracts';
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
import { createCombatSystem } from '../combat/CombatSystem';
import type { CombatEvents } from '../combat/events';
import {
  NO_HIT,
  type Damageable,
  type HitResult,
  type MeleeHit,
} from '../combat/melee';
import type { InputActions } from '../input/actions';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { createCombatAnimator, isSwordMove } from './CombatAnimator';
import { createHeroBlend } from './heroBlend';
import { Spring3D } from '../feel/springUtils';
import {
  revengeMove,
  canPlant,
  canRecall,
  createRevengeState,
  damageMul,
  interruptPlant,
  isRevenge,
  speedMul,
  startPlant,
  startReturn,
  tickRevenge,
  type RevengePhase,
  type RevengeState,
} from './revengeState';
import { createCombatPhysics } from './CombatPhysics';
import { pickHeroSpeed } from './heroSpeed';
import { CANNON_BLEND_SEC, CANNON_LEAD_IN_SEC, cannonGait, createHeavyPose } from './heavyPose';
import { createAirTuck } from './airTuck';
import { createVaultGhosts } from '../feel/vaultGhosts';
import type { CannonPose, HeroDrive } from './heroCarry';
import {
  createHeroDash,
  dodgeClipForDash,
  type DashCameraLead,
} from './dash';
import { createHeroJump } from './jump';
import {
  createStylizedLocomotionController,
  type LocoFeelSample,
} from './StylizedLocomotionController';
import { createClaySpringRig, type ClaySpringRig } from './ClaySpringRig';
import { createStamina, type Stamina } from './stamina';
import { createHeroCommandVerb } from './commandVerb';
import {
  createCharacterAnimator,
  type ActivityAnimName,
  type CharacterAnimator,
  type CharacterClips,
  type LocoRelative,
  type OneShotName,
} from '../units/characterAnimator';
import { applyMainCharacterIdentity } from '../units/mainCharacterAccent';
import {
  attachSword,
  cacheWeaponBlade,
  equipMainCharacterWeapon,
  shareTintedMaterial,
  type MainCharacterWeaponKind,
  type WeaponBlade,
} from '../units/weapon';
import { applyWarmRim } from '../rendering/warmRim';
import { playFlipCue, playMoveCue, playMoveWindupCue } from '../audio/moveSfx';

type RestActivity = Extract<
  ActivityAnimName,
  'lieIdle' | 'sitIdle' | 'sitFloorIdle'
>;

export type { DashCameraLead };

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function shortestYawDelta(from: number, to: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

export type { HeroDrive };

/** Scratch for `handsPoint`: no per-frame allocation. */
const _handA = new THREE.Vector3();
const _handB = new THREE.Vector3();
const _handMid = new THREE.Vector3();

/** Revenge view for the aura, weapon and HUD. Logic lives in `revengeState.ts`. */
export type RevengeView = {
  readonly phase: RevengePhase;
  /** Seconds until the spirit can be summoned again (0 = ready). */
  readonly cooldown: number;
  /** True while unarmed: bare hands, aura, multipliers. */
  active: () => boolean;
  /** Outgoing damage multiplier (1 when not revenge). */
  damageMul: () => number;
  /** Locomotion speed multiplier (1 when not revenge). */
  speedMul: () => number;
  /** World xz where the saber was planted, or null. Caller may override. */
  plantedAt: () => { x: number; z: number } | null;
  setPlantedAt: (p: { x: number; z: number } | null) => void;
  /** Would a summon start now (armed, off cooldown, grounded, not busy). The wheel greys the revenge slice when false. */
  canPlant: () => boolean;
  /** Hero busy with a dash, jump, command gesture, combat or hitstun (the summon is refused). */
  busy: () => boolean;
  /** Same guards as the wheel's summon (armed, off cooldown, grounded). False when refused. */
  requestPlant: () => boolean;
  requestRecall: () => boolean;
  /** DEV hook: clear the cooldown so the next summon is allowed. */
  devReady: () => void;
};

/** One obstacle the hero's last KCC sweep touched (dev read-out for the playthrough's stuck log). */
export type HeroContact = { body: number; shape: number; x: number; y: number; z: number; nx: number; nz: number };

export type MainCharacter = Damageable & CombatHealth & {
  /** Plant the saber / fight bare-handed / recall. */
  revenge: RevengeView;
  mesh: THREE.Group;
  visualRoot: THREE.Group;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
  /** Enemy targeting prefers the main character. */
  isMainCharacter: true;
  /** Brotherhood rank (starts Kozak; Hetman is highest). */
  rank: CossackRank;
  setRank: (rank: CossackRank) => void;
  yaw: () => number;
  horizontalSpeed: () => number;
  /** Move vs body facing for directional loco (+Z forward, +X right). */
  locoRelative: () => LocoRelative;
  hp: number;
  maxHp: number;
  alive: boolean;
  downed: boolean;
  /** Knocked down by a finisher: cannot act until back on the feet (not death). */
  knockedDown: boolean;
  /** Game seconds since the knockdown began (fall, lie). */
  knockAge: number;
  /** Pack opening: knocked down, or in the recovery of a combat move. */
  openToStrike: boolean;
  animator: CharacterAnimator;
  clayRig: ClaySpringRig;
  /** Sprint stamina pool (read-only view). `exhausted` = no sprint until the pool recovers. */
  stamina: Pick<Stamina, 'value' | 'exhausted'>;
  locoFeel: () => LocoFeelSample;
  motion: ProceduralMotion;
  flashMaterials: THREE.MeshStandardMaterial[];
  /** Fixed-step: move + planted melee verb. Pass hostiles for aim-assist / saber. */
  update: (
    dt: number,
    input: InputActions,
    cameraYaw: number,
    hostiles: readonly Damageable[],
    events: CombatEvents,
    frozen?: boolean,
  ) => void;
  takeHit: (hit: MeleeHit) => HitResult;
  /** Soft-fail rise at spawn. */
  respawn: (spawn: { x: number; y: number; z: number }) => void;
  /** Drop a hero killed mid-air to the ground; the fixed step stops on death. */
  tickDowned: (dt: number) => void;
  /** Out-of-combat regen tick (render frame). Returns true while regenerating. */
  tickRegen: (dt: number) => boolean;
  /** Last damage age (seconds); used by HUD vignette callers. */
  timeSinceHurt: () => number;
  /** Follow cam look-at lead while dashing (0 strength when inactive). */
  dashCameraLead: () => DashCameraLead;
  /** Remaining dash cooldown seconds (0 = ready). */
  dashCooldownRemaining: () => number;
  /** Current hand loadout (default KayKit / light bronze saber / heavy bronze axe). */
  weaponKind: () => MainCharacterWeaponKind;
  /** Swap hand mesh + combat scales from loot (§1.8). */
  equipWeapon: (kind: MainCharacterWeaponKind) => Promise<void>;
  /** Cached live weapon grip/tip; null if the socket mesh is missing. */
  weaponBlade: () => WeaponBlade | null;
  /** Hopak kick machine (`IDLE` when no kick / vault is live). */
  combatState: () => CombatState;
  /** Live kick move id, null when idle. Revenge spirit mirrors attacks from it. */
  combatMoveId: () => ComboMoveId | null;
  /** Obstacles the last movement sweep hit (dev read-out; empty when free). */
  contacts: () => HeroContact[];
  /** 0..1 through the live kick move (drives the revenge spirit's clip time). */
  combatProgress: () => number;
  /** Limb or blade a kick swings, from late windup to its last hit frame. */
  strikeBlade: () => WeaponBlade | null;
  /**
   * Plant → KayKit command clip → recover. `onPeak` fires once at the gesture
   * peak (squad hear / juice / SFX). Returns false if a committed verb is live.
   */
  beginCommandGesture: (
    kind: HeroGestureKind,
    onPeak: () => void,
  ) => boolean;
  /** Drop a live gesture. `firePeak` keeps a pending order/horn from vanishing. */
  cancelCommandGesture: (firePeak?: boolean) => void;
  commandGestureActive: () => boolean;
  /** Floor loot `E` — full-body PickUp. */
  playPickup: () => void;
  /** Chest / use `E` — full-body Interact. */
  playInteract: () => void;
  /**
   * Hub rest: `lieIdle` sleep loop, `sitIdle` bench, `sitFloorIdle` camp,
   * or null to stand. Floor sit skips Sit_Floor_Down and plays Sit_Floor_StandUp on exit.
   */
  setRestActivity: (name: RestActivity | null) => void;
  /** Lock facing (camp sit toward the fire). */
  setYaw: (yaw: number) => void;
  /** Scales locomotion speed (1 = normal). Lab cannon carry uses it. */
  setSpeedScale: (scale: number) => void;
  /** Lab cannon: walk to `drive` and face `drive.yaw`, ignoring the stick. null releases. */
  setDrive: (drive: HeroDrive | null) => void;
  /** Lab cannon: hide the sword while both hands carry a ball. */
  setWeaponVisible: (on: boolean) => void;
  /** Lab cannon: stoop, carry, load, push, pull, grip or pickup pose for the hero this step. */
  setCarryPose: (pose: CannonPose, progress: number, dir?: number) => void;
  /** Lab cannon: world point midway between both hands (valid until the next call), or null. */
  handsPoint: () => THREE.Vector3 | null;
  /** Sit on a chair or stool at `pose` (after `canSit()`). The hold lives in the lab. */
  sit: (pose: SeatPose) => void;
  canSit: () => boolean;
  seated: () => boolean;
  /** Seated and not yet standing up: the replicated `sit` action. */
  sitting: () => boolean;
  dashActive: () => boolean;
  /** Stand up from a seat (the seat broke or moved). */
  standUp: () => void;
  /** True while floor-sitting or standing up from the opening camp. */
  campSitLocked: () => boolean;
  /** Begin Sit_Floor_StandUp and plant until the clip finishes. */
  beginCampStandUp: () => void;
  /** Advance stand-up plant (seconds). */
  tickCampStandUp: (dt: number) => void;
  /** Place the mesh at the hero position lerped from the previous physics step (alpha 0..1; 1 = latest step). */
  syncMesh: (alpha?: number) => void;
  /** Same interpolated hero position as `syncMesh(alpha)`, for the camera target. Returns a new vector. */
  interpPosition: (alpha: number) => THREE.Vector3;
};

/** Hip point and facing of a seat, in world space. `y` is the mesh origin (capsule centre). */
export type SeatPose = { x: number; y: number; z: number; yaw: number };

/** Optional body swap via `?body=` (see `resolveBodyGlb.ts`). */
export type MainCharacterOptions = {
  bodyGlb?: string;
  weaponSocket?: WeaponSocketTune;
  /** Skip Barbarian warm-earth tint (flat-palette lab meshes). */
  skipIdentity?: boolean;
};

function contactsOf(c: RAPIER.KinematicCharacterController): HeroContact[] {
  const out: HeroContact[] = [];
  for (let i = 0; i < c.numComputedCollisions(); i++) {
    const hit = c.computedCollision(i);
    const col = hit?.collider;
    if (!hit || !col) continue;
    const t = col.translation();
    out.push({
      body: col.parent()?.bodyType() ?? -1,
      shape: col.shape.type,
      x: t.x,
      y: t.y,
      z: t.z,
      nx: hit.normal1.x,
      nz: hit.normal1.z,
    });
  }
  return out;
}

export async function createMainCharacter(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  spawn: THREE.Vector3 = new THREE.Vector3(0, 2, 8),
  clips: CharacterClips,
  options: MainCharacterOptions = {},
): Promise<MainCharacter> {
  const { rapier: RAPIER, world } = physics;
  const { capsuleHalfHeight, capsuleRadius } = CONFIG.player;
  const visualHeight = CONFIG.world.humanHeight;
  const capsuleHeight = capsuleHalfHeight * 2 + capsuleRadius * 2;
  const bodyGlb = options.bodyGlb ?? '/models/characters/Barbarian.glb';
  const skipIdentity = options.skipIdentity ?? Boolean(options.bodyGlb);
  const weaponSocket = options.weaponSocket;

  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      spawn.x,
      spawn.y,
      spawn.z,
    ),
  );

  const collider = world.createCollider(
    RAPIER.ColliderDesc.capsule(capsuleHalfHeight, capsuleRadius)
      .setFriction(0.8)
      .setCollisionGroups(
        groups(Layers.PLAYER, Layers.GROUND | Layers.DUMMY | Layers.PROP),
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

  const mesh = new THREE.Group();

  const gltf = await loadGltf(bodyGlb);
  const barbarian = gltf.scene;
  enableShadows(barbarian);
  fitHeightFeetOnGround(barbarian, visualHeight);
  barbarian.position.y -= capsuleHeight / 2;
  const flashMaterials = shareTintedMaterial(barbarian);
  if (!skipIdentity) {
    applyMainCharacterIdentity(barbarian, flashMaterials);
  }
  applyWarmRim(flashMaterials);
  const { visualRoot, restScale } = attachCharacterVisual(mesh, barbarian);
  // Pool is built once; the ghosts stay hidden until a vault spawns them.
  const vaultGhosts = createVaultGhosts(scene, visualRoot, {
    count: COMBAT_TUNING.vaultGhost.count,
    fadeSec: COMBAT_TUNING.vaultGhost.fadeSec,
    opacity: COMBAT_TUNING.vaultGhost.opacity,
  });
  const _vaultGhostPos = new THREE.Vector3();
  const motion = createProceduralMotion(visualRoot, restScale, 0.17, {
    tactile: true,
    footOffsetM: capsuleHeight / 2,
  });
  const loco = createStylizedLocomotionController(motion);
  const reducedMotion = prefersReducedMotion();
  let weaponBlade = cacheWeaponBlade(
    barbarian,
    await attachSword(barbarian, 'default', weaponSocket),
  );

  const foot = barbarian.getObjectByName('footr');
  /** Heel to just past the toes of the kicking foot. */
  const kickBlade: WeaponBlade | null = foot
    ? {
        weapon: foot,
        gripLocal: new THREE.Vector3(0, -0.05, 0),
        tipLocal: new THREE.Vector3(0, 0.28, 0),
      }
    : null;

  const rawAnimator = createCharacterAnimator(barbarian, clips, { sprint: true });
  const heavy = createHeavyPose(barbarian);
  const airTuck = createAirTuck(barbarian);
  // Layers run after the mixer and are undone before the next one, in reverse order (see heavyPose.ts).
  const animator: CharacterAnimator = {
    ...rawAnimator,
    update(dt, horizontalSpeed, relative) {
      airTuck.undo();
      heavy.undo();
      rawAnimator.update(dt, horizontalSpeed, relative);
      heavy.lateUpdate(dt);
      airTuck.lateUpdate(dt);
      weaponHoldSec = Math.max(0, weaponHoldSec - dt);
      leadInSec = Math.max(0, leadInSec - dt);
    },
  };
  const handL = barbarian.getObjectByName('handslotl') ?? null;
  const handR = barbarian.getObjectByName('handslotr') ?? null;
  let carryPose: CannonPose = 'none';
  /** Seconds the sword stays hidden after load (crossfade window); cannon.ts asks for it back at once. */
  let weaponHoldSec = 0;
  /** Seconds of grip hold left before the aim pose (lead-in after load). */
  let leadInSec = 0;
  scene.add(mesh);

  let rank: CossackRank = DEFAULT_COSSACK_RANK;

  let weaponKind: MainCharacterWeaponKind = 'default';
  let weaponDamageScale = 1;
  let weaponDurationScale = 1;

  let yaw = 0;
  let prevYaw = 0;
  let wasGrounded = true;
  let verticalVelocity = 0;
  /** Last grounded spot: where a fall off the map (a sprint past an edge) puts the hero back. */
  let safeSpot: { x: number; y: number; z: number } | null = null;
  let jumpCutArmed = false;
  /** Set while a combo or stunt is airborne; the next touchdown reads as a heavy landing. */
  let comboFlight = false;
  let speedScale = 1;
  let drive: HeroDrive | null = null;
  let horizontalSpeed = 0;
  let forwardAccel = 0;
  let locoLocalX = 0;
  let locoLocalZ = 0;
  let hp: number = CONFIG.hp.max;
  let lastContacts: HeroContact[] = [];
  const maxHp: number = CONFIG.hp.max;
  let alive = true;
  let downed = false;
  let knockedDown = false;
  let knockLeft = 0;
  let knockLanded = false;
  let fallPeak = 0;
  let knockAge = 0;
  let iFrames = 0;
  let hitstun = 0;
  let knockVx = 0;
  let knockVz = 0;
  let bumpCooldown = 0;
  let lastMoveX = 0;
  let lastMoveZ = 0;
  let sinceHurt = 999;
  /** Regenerated HP not yet shown as a number. */
  let healShown = 0;
  const dash = createHeroDash();
  const stamina = createStamina({
    max: CONFIG.player.staminaMax,
    drainPerSec: CONFIG.player.staminaDrainPerSec,
    regenPerSec: CONFIG.player.staminaRegenPerSec,
    regenDelaySec: CONFIG.player.staminaRegenDelaySec,
    recoverAt: CONFIG.player.staminaRecoverAt,
  });
  let revengeState: RevengeState = createRevengeState();
  let plantedAt: { x: number; z: number } | null = null;
  const jump = createHeroJump();
  const command = createHeroCommandVerb();
  const combat = createCombatAnimator(animator);
  const heroBlend = createHeroBlend(animator, clips.revengeTaunt.duration);
  /**
   * Decoupled visual root: the mesh follows the capsule through this spring. A lunge kicks it
   * backwards, so the body visibly lags and settles. The capsule, KCC and hit tests never read it.
   */
  const visualLag = new Spring3D(0, 0, 0, COMBAT_TUNING.visualRoot.omega);
  /** Body translation before the latest physics step (render interpolation source). */
  const prevPos = new THREE.Vector3(spawn.x, spawn.y, spawn.z);
  /** Hysteresis for the revenge walk cap: true while the move reads as backwards. */
  let revengeReversing = false;
  const combatPhysics = createCombatPhysics(
    controller,
    visualRoot,
    reducedMotion,
  );
  /** Dims the hero's shared body material while the vault is invulnerable. */
  const tintIFrames = (dt: number, on: boolean): void => {
    const mat = flashMaterials[0];
    if (!mat) return;
    if (!on) {
      if (heroDimmed) mat.color.copy(heroBaseColor);
      heroDimmed = false;
      return;
    }
    const v = COMBAT_TUNING.juice.vault;
    iFrameFlickT += dt;
    const wave = 0.5 + 0.5 * Math.sin(Math.PI * 2 * v.iFrameFlickHz * iFrameFlickT);
    mat.color.copy(heroBaseColor).multiplyScalar(1 - (1 - v.iFrameDim) * wave);
    heroDimmed = true;
  };
  const clayRig = createClaySpringRig(barbarian, combatPhysics.spinRate);
  const combatSystem = createCombatSystem(physics);
  const combatCtx: CombatContext = { grounded: true, canStart: false };
  let vaultClip: OneShotName = 'dodgeForward';
  /** World dodge direction, captured at the press. */
  let vaultX = 0;
  let vaultZ = 1;
  /** Vault bookkeeping: live flag, metres since the last dust, touchdown owed. */
  let vaultMove = false;
  let vaultRunM = 0;
  let vaultLanding = false;
  let ghostRunM = 0;
  const heroBaseColor = flashMaterials[0]?.color.clone() ?? new THREE.Color();
  let heroDimmed = false;
  let iFrameFlickT = 0;
  let restActivity: RestActivity | null = null;
  let campStandUpLeft = 0;
  /** Sitting: `down` plays the sit-down clip, `idle` loops, `up` plays the stand-up clip. */
  let seat: { phase: 'down' | 'idle' | 'up'; left: number } | null = null;
  let seatTarget: SeatPose | null = null;
  /** 0 on the feet, 1 on the seat: the mesh eases onto the seat and back. */
  let seatBlend = 0;
  const _seatAt = new THREE.Vector3();
  const startStandUp = (): void => {
    if (!seat || seat.phase === 'up') return;
    seat.phase = 'up';
    seat.left = clips.sitChairStandUp.duration;
    animator.setActivity(null);
    animator.playFull('sitChairStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
  };
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const moveDir = new THREE.Vector3();
  const desired = { x: 0, y: 0, z: 0 };

  // Shared scratch: every caller reads x/z immediately, so no per-call object.
  const facingOut = { x: 0, z: 0 };
  const facing = (): { x: number; z: number } => {
    facingOut.x = Math.sin(yaw);
    facingOut.z = Math.cos(yaw);
    return facingOut;
  };

  const easeYawToward = (targetYaw: number, dt: number, rate: number): void => {
    let delta = targetYaw - yaw;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    yaw += delta * Math.min(1, rate * dt);
  };

  const feetY = (bodyY: number): number =>
    bodyY - (capsuleHalfHeight + capsuleRadius);

  const pushGroundBurst = (
    events: CombatEvents,
    force: GroundForce,
    dirX?: number,
    dirZ?: number,
    power?: number,
  ): void => {
    const t = body.translation();
    events.push({
      kind: 'groundBurst',
      force,
      x: t.x,
      y: feetY(t.y),
      z: t.z,
      dirX,
      dirZ,
      power,
    });
  };

  const pushDashSkid = (events: CombatEvents): void => {
    if (!controller.computedGrounded()) return;
    const d = dash.dir();
    pushGroundBurst(events, 'skid', d.x, d.z);
  };

  const pushFootDust = (
    events: CombatEvents,
    count: 1 | 2,
  ): void => {
    const t = body.translation();
    events.push({
      kind: 'footDust',
      x: t.x,
      y: feetY(t.y),
      z: t.z,
      count,
    });
  };

  const cancelCombat = (): void => {
    combat.cancel();
    combatPhysics.end();
    combatPhysics.stopImpulse();
  };

  const resetCombat = (): void => {
    combat.cancel();
    combatPhysics.reset();
  };

  /** Hit-landed bookkeeping for the live swing: a sword whiff plays one miss cue. */
  let swingHit = false;
  let swingMissed = false;

  /** Summon guard shared by the wheel edge and `revenge.requestPlant`. */
  const busyForPlant = (): boolean =>
    dash.active() ||
    jump.blocksMove() ||
    command.active() ||
    combat.active() ||
    hitstun > 0;
  const distToPlanted = (): number | null => {
    if (!plantedAt) return null;
    const t = body.translation();
    return Math.hypot(t.x - plantedAt.x, t.z - plantedAt.z);
  };
  const requestPlant = (): boolean => {
    if (!canPlant(revengeState, controller.computedGrounded(), busyForPlant())) {
      return false;
    }
    revengeState = startPlant(revengeState);
    heroBlend.enterTaunt();
    const t = body.translation();
    const f = facing();
    const d = COMBAT_TUNING.revenge.plantForwardM;
    plantedAt = { x: t.x + f.x * d, z: t.z + f.z * d };
    return true;
  };
  const requestRecall = (): boolean => {
    if (!canRecall(revengeState, distToPlanted())) return false;
    revengeState = startReturn(revengeState);
    return true;
  };
  const revengeView: RevengeView = {
    get phase() {
      return revengeState.phase;
    },
    get cooldown() {
      return revengeState.cooldown;
    },
    active: () => isRevenge(revengeState),
    damageMul: () => damageMul(revengeState),
    speedMul: () => speedMul(revengeState),
    plantedAt: () => plantedAt,
    setPlantedAt(p) {
      plantedAt = p ? { x: p.x, z: p.z } : null;
    },
    canPlant: () => canPlant(revengeState, controller.computedGrounded(), busyForPlant()),
    busy: () => busyForPlant(),
    requestPlant,
    requestRecall,
    devReady() {
      revengeState = { ...revengeState, cooldown: 0 };
    },
  };

  /** alpha 1 returns the body translation exactly (no float drift from prevPos). */
  function interpPosition(alpha: number): THREE.Vector3 {
    const t = body.translation();
    const k = 1 - Math.min(1, Math.max(0, alpha));
    return new THREE.Vector3(
      t.x + (prevPos.x - t.x) * k,
      t.y + (prevPos.y - t.y) * k,
      t.z + (prevPos.z - t.z) * k,
    );
  }

  const mainCharacter: MainCharacter = {
    team: 'party',
    isMainCharacter: true,
    get rank() {
      return rank;
    },
    setRank(next) {
      rank = next;
    },
    mesh,
    visualRoot,
    body,
    collider,
    controller,
    yaw: () => yaw,
    horizontalSpeed: () => horizontalSpeed,
    locoRelative: () => ({ localX: locoLocalX, localZ: locoLocalZ }),
    get hp() {
      return hp;
    },
    set hp(v: number) {
      hp = v;
    },
    maxHp,
    get isDead() {
      return !alive;
    },
    get hitstunTimer() {
      return hitstun;
    },
    get invulnerableTimer() {
      return iFrames;
    },
    motion,
    get alive() {
      return alive;
    },
    set alive(v: boolean) {
      alive = v;
    },
    get downed() {
      return downed;
    },
    get knockedDown() {
      return knockedDown;
    },
    get knockAge() {
      return knockAge;
    },
    get openToStrike() {
      const move = combat.move();
      return knockedDown || (!!move && combat.progress() >= move.strikeEnd);
    },
    set downed(v: boolean) {
      downed = v;
    },
    animator,
    clayRig,
    stamina,
    locoFeel: () => loco.sample(),
    flashMaterials,
    position: () => body.translation(),
    revenge: revengeView,
    takeHit(hit: MeleeHit): HitResult {
      const dashIFrames =
        dash.phase() === 'windup' || dash.phase() === 'burst';
      if (!alive || downed || hit.damage <= 0 || iFrames > 0 || dashIFrames || combat.invulnerable()) {
        return NO_HIT;
      }
      hp = Math.max(0, hp - hit.damage);
      iFrames = CONFIG.combat.mainCharacterIFramesMs / 1000;
      hitstun = COMBAT_TUNING.heroHitstunSec;
      sinceHurt = 0;
      if (seat) {
        seat = null;
        seatBlend = 0;
        animator.setActivity(null);
      }
      // A knockdown blow, or any blow landing while already down, slides the hero further.
      // Once landed the hero lies where they fell: no slide until they are back up.
      const slide = knockedDown
        ? (knockLanded ? 0 : COMBAT_TUNING.heroKnockdown.slideMul)
        : hit.knockdown ? COMBAT_TUNING.heroKnockdown.slideMul : 1;
      const speed = CONFIG.combat.mainCharacterKnockback * slide;
      knockVx = hit.dirX * speed;
      knockVz = hit.dirZ * speed;
      const heavy = hit.damage >= CONFIG.combat.saberDamage * 0.85;
      if (!knockedDown) {
        animator.playFull(heavy ? 'hitHeavy' : 'hit', {
          fadeIn: 0.04,
          fadeOut: 0.12,
          endAt: heavy ? 0.55 : 0.45,
        });
      }
      if (hp <= 0) {
        alive = false;
        downed = true;
        knockedDown = false;
        knockLeft = 0;
        hp = 0;
        restActivity = null;
        campStandUpLeft = 0;
        animator.setActivity(null);
        dash.reset();
        jump.reset();
        loco.reset();
        command.interrupt(true);
        resetCombat();
        revengeState = createRevengeState();
        plantedAt = null;
        motion.setDashOverlay('idle');
        const deathClip = Math.random() < 0.5 ? 'death' : 'deathB';
        animator.playFull(deathClip, { hold: true, fadeIn: 0.08 });
        return { hit: true, killed: true, damage: hit.damage };
      }
      if (revengeState.phase === 'planting' || revengeState.phase === 'summoning') plantedAt = null;
      if (revengeState.phase === 'summoning') {
        // The taunt is still holding: let it go before locomotion takes the legs back.
        heroBlend.leave();
        animator.releaseFullBodyOneShot(COMBAT_TUNING.exitBlendSec);
      }
      revengeState = interruptPlant(revengeState);
      if (dash.active()) {
        dash.interrupt();
        motion.setDashOverlay('idle');
      }
      if (combat.active()) cancelCombat();
      if (jump.active()) jump.reset();
      if (command.active()) {
        command.interrupt(true);
        animator.releaseFullBodyOneShot(0.1);
      }
      // Last: the resets above rewrite the `visualRoot` pose.
      motion.impulseRecoil(hit.dirX, hit.dirZ, yaw);
      const fell = hit.knockdown === true && !knockedDown;
      if (fell) {
        const kd = COMBAT_TUNING.heroKnockdown;
        knockedDown = true;
        knockLanded = false;
        fallPeak = 0;
        knockAge = 0;
        knockLeft = kd.lieSec;
        verticalVelocity = Math.max(verticalVelocity, kd.launchVy);
        animator.playFull('lieDown', { hold: true, fadeIn: 0.08, timeScale: kd.fallTimeScale });
      }
      return { hit: true, killed: false, damage: hit.damage, knockedDown: fell };
    },
    update(dt, input, cameraYaw, hostiles, events, frozen = false) {
      // Body is still at the previous step's translation here; the step below moves it.
      const stepStart = body.translation();
      prevPos.set(stepStart.x, stepStart.y, stepStart.z);
      if (knockedDown) {
        // Knocked down: no input, no attacks. The body flies on the blow's slide until it lands,
        // squashes on touchdown, lies for a short beat, then gets up fast.
        horizontalSpeed = 0;
        locoLocalX = 0;
        locoLocalZ = 0;
        jump.reset();
        command.reset();
        resetCombat();
        loco.reset();
        clayRig.reset();
        visualLag.snap(0, 0, 0);
        if (!frozen) {
          knockAge += dt;
          const decay = Math.exp(-8 * dt);
          knockVx *= decay;
          knockVz *= decay;
          // A fall that never grounds (void, ledge) still ends: force the touchdown after a cap.
          if (!knockLanded && knockAge > COMBAT_TUNING.heroKnockdown.maxFallSec) knockLanded = true;
          if (!knockLanded) {
            verticalVelocity += CONFIG.physics.gravity * COMBAT_TUNING.heroKnockdown.fallGravityMul * dt;
            fallPeak = Math.max(fallPeak, -verticalVelocity);
          }
          const fallStep = { x: knockVx * dt, y: verticalVelocity * dt, z: knockVz * dt };
          controller.computeColliderMovement(collider, fallStep);
          const mv = controller.computedMovement();
          const p = body.translation();
          body.setNextKinematicTranslation({ x: p.x + mv.x, y: p.y + mv.y, z: p.z + mv.z });
          if (!knockLanded && controller.computedGrounded()) {
            knockLanded = true;
            verticalVelocity = 0;
            // Touchdown stops the slide dead: no ice skate, and the get-up happens where the hero landed.
            knockVx = 0;
            knockVz = 0;
            motion.impulseLand(fallPeak);
            events.push({ kind: 'land', impactSpeed: fallPeak });
          }
          if (knockLanded) knockLeft -= dt;
          if (knockLanded && knockLeft <= 0) {
            knockedDown = false;
            animator.playFull('lieStandUp', {
              fadeIn: 0.04,
              fadeOut: 0.14,
              timeScale: COMBAT_TUNING.heroKnockdown.getUpTimeScale,
            });
            events.push({ kind: 'mainCharacterGetUp' });
          }
        }
        return;
      }
      if (downed) {
        horizontalSpeed = 0;
        locoLocalX = 0;
        locoLocalZ = 0;
        if (dash.active()) {
          dash.reset();
          motion.setDashOverlay('idle');
        }
        jump.reset();
        command.reset();
        resetCombat();
        loco.reset();
        clayRig.reset();
        visualLag.snap(0, 0, 0);
        return;
      }

      if (frozen) {
        if (input.consumeShove() && !dash.active()) combat.press('attack');
        return;
      }
      if (
        healShown >= COMBAT_TUNING.text.healChunk ||
        (healShown >= 1 && hp >= maxHp)
      ) {
        const at = body.translation();
        events.push({
          kind: 'heal',
          amount: healShown,
          x: at.x,
          y: at.y + capsuleHeight / 2,
          z: at.z,
        });
        healShown = 0;
      }

      // Read the wheel's revenge edge before any early return so a trace during sit/stand-up is dropped, not kept stale.
      const revengeEdge = input.consumeRevenge();
      if (restActivity === 'sitFloorIdle' || campStandUpLeft > 0) {
        horizontalSpeed = 0;
        locoLocalX = 0;
        locoLocalZ = 0;
        mesh.rotation.y = yaw;
        command.reset();
        return;
      }

      iFrames = Math.max(0, iFrames - dt);
      hitstun = Math.max(0, hitstun - dt);
      sinceHurt += dt;
      dash.tickIdle(dt);
      const revengeBefore = revengeState.phase;
      revengeState = tickRevenge(revengeState, dt);
      if (revengeBefore === 'summoning' && revengeState.phase === 'planting') {
        // The slam starts when the summon ends, so the taunt's raise comes first.
        heroBlend.leave();
        animator.playFull('chop', {
          fadeIn: 0.05,
          fadeOut: 0.12,
          timeScale: clips.chop.duration / COMBAT_TUNING.revenge.plantSec,
        });
      }
      if (revengeEdge) {
        if (revengeState.phase === 'unarmed') requestRecall();
        else requestPlant();
      }
      if (revengeBefore !== 'returning' && revengeState.phase === 'returning') {
        // The return: the reverse taunt starts, and the visual shoves away from the spirit (it sits ahead).
        if (combat.active()) cancelCombat();
        heroBlend.enterReturn();
        const f = facing();
        visualLag.velocity.x -= f.x * COMBAT_TUNING.revenge.returnShoveMps;
        visualLag.velocity.z -= f.z * COMBAT_TUNING.revenge.returnShoveMps;
      } else if (revengeBefore === 'returning' && revengeState.phase === 'armed') {
        heroBlend.leave();
        animator.releaseUpperOneShot(COMBAT_TUNING.exitBlendSec);
      }
      combat.setRevenge(isRevenge(revengeState));
      const revengePlanting = revengeState.phase === 'planting' || revengeState.phase === 'summoning';
      // Revenge hero is a slow giant: no sprint, dash or jump while it is on.
      const revengeOn = isRevenge(revengeState);
      const sprintOn = input.sprint && !revengeOn && stamina.sprintAllowed();
      // Drain only while the sprint is real: a cannon carry or a standing Shift does not cost stamina.
      const staminaMove = input.getMove();
      const staminaEvent = stamina.update(
        dt,
        sprintOn && speedScale === 1,
        Math.hypot(staminaMove.x, staminaMove.z) > 0.2,
      );
      clayRig.setExhausted(stamina.exhausted);
      if (staminaEvent) {
        const at = body.translation();
        const head = at.y + capsuleHeight / 2;
        if (staminaEvent === 'exhausted') {
          events.push({ kind: 'staminaExhausted', x: at.x, y: head, z: at.z });
        } else {
          events.push({ kind: 'staminaRecovered', x: at.x, y: head, z: at.z });
          pushGroundBurst(events, 'jump', undefined, undefined, CONFIG.player.staminaRecoverDustPower);
        }
      }

      // Decay knockback (walls still block via character controller).
      const knockDecay = Math.exp(-8 * dt);
      knockVx *= knockDecay;
      knockVz *= knockDecay;
      if (Math.hypot(knockVx, knockVz) < 0.05) {
        knockVx = 0;
        knockVz = 0;
      }

      if (revengeOn) {
        input.consumeDash();
      } else if (combat.active()) {
        const axes = input.consumeDash();
        if (axes) {
          vaultX = Math.cos(cameraYaw) * axes.x + Math.sin(cameraYaw) * axes.z;
          vaultZ = -Math.sin(cameraYaw) * axes.x + Math.cos(cameraYaw) * axes.z;
          vaultClip = dodgeClipForDash(yaw, vaultX, vaultZ);
          combat.press('dodge');
        }
      } else if (!dash.active()) {
        const canDash =
          dash.cooldownRemaining() <= 0 &&
          !jump.blocksDash() &&
          !command.blocksDash() &&
          controller.computedGrounded();
        if (canDash) {
          const axes = input.consumeDash();
          if (axes) {
            const began = dash.tryBegin(
              axes,
              cameraYaw,
              (name) => clips[name].duration,
            );
            if (began) {
              yaw = began.yaw;
              motion.setDashOverlay('windup');
              horizontalSpeed = 0;
              animator.playFull(began.clip, {
                timeScale: began.timeScale,
                fadeIn: 0.04,
                fadeOut: CONFIG.player.dash.recoverMs / 1000,
              });
            }
          }
        } else if (jump.blocksDash() || command.blocksDash()) {
          input.consumeDash();
        } else if (
          !controller.computedGrounded() &&
          loco.airDashReady() &&
          !command.blocksDash() &&
          jump.phase() !== 'land'
        ) {
          const axes = input.consumeDash();
          if (axes) {
            if (
              loco.tryBeginAirDash(axes, cameraYaw, body.translation(), events)
            ) {
              const ad = loco.airDashDir();
              pushGroundBurst(events, 'airDash', -ad.x, -ad.z);
            }
          }
        }
      }

      const commandTick = command.tick(dt);
      if (
        commandTick.enteredRecover &&
        command.kind() !== 'horn'
      ) {
        animator.releaseFullBodyOneShot(
          CONFIG.orders.heroGesture.recoverMs / 1000,
        );
      }
      if (commandTick.ended) {
        animator.releaseFullBodyOneShot(
          command.kind() === 'horn'
            ? 0.14
            : CONFIG.orders.heroGesture.recoverMs / 1000,
        );
      }

      const dashBefore = dash.phase();
      const tDash = body.translation();
      const dashTick = dash.tick(dt, tDash, events);
      const dashSeg = dashTick.segment;
      const dashPhase = dash.phase();
      const dashStarted = dashBefore === 'windup' && dashPhase === 'burst';
      if ((dashStarted || dashTick.wake) && controller.computedGrounded()) {
        const d = dash.dir();
        pushGroundBurst(events, dashStarted ? 'dash' : 'wake', -d.x, -d.z);
      }
      if (dashPhase !== 'idle' || dashBefore !== 'idle') {
        motion.setDashOverlay(dashPhase);
      }
      if (dashBefore === 'burst' && dashPhase === 'recover') {
        pushDashSkid(events);
        animator.releaseFullBodyOneShot(CONFIG.player.dash.recoverMs / 1000);
      }
      if (dashPhase === 'windup' || dashPhase === 'recover') {
        horizontalSpeed = 0;
      } else if (dashPhase === 'burst') {
        horizontalSpeed = dashSeg / Math.max(dt, 1e-5);
      }

      seatBlend = seat
        ? Math.min(1, seatBlend + dt / CONFIG.seat.blendSec)
        : Math.max(0, seatBlend - dt / CONFIG.seat.blendSec);
      if (seat) {
        // Any move, action or E stands up; presses during the sit-down are drained and ignored.
        const exit = input.consumeSeatExit();
        if (seat.phase === 'down') {
          seat.left -= dt;
          if (seat.left <= 0) {
            seat.phase = 'idle';
            animator.setActivity('sitIdle');
          }
        } else if (seat.phase === 'idle') {
          if (exit) startStandUp();
        } else {
          seat.left -= dt;
          if (seat.left <= 0) seat = null;
        }
        if (seat) {
          horizontalSpeed = 0;
          locoLocalX = 0;
          locoLocalZ = 0;
          mesh.rotation.y = yaw;
          command.reset();
          return;
        }
      }

      const stickNow = input.getMove();
      if (input.consumeShove() && !dash.active() && !revengePlanting) {
        combat.press('attack');
      }

      const dashing = dash.active();
      const dashDir = dash.dir();
      const airDashTick = loco.tickAirDash(dt);
      const airDashing = airDashTick.active;

      if (
        combat.state() === 'GROUND_COMBO' &&
        !revengeOn &&
        controller.computedGrounded() &&
        input.consumeJump()
      ) {
        combat.press('jump');
      }
      combatCtx.grounded = controller.computedGrounded();
      const fallen = body.translation();
      if (combatCtx.grounded) {
        safeSpot = { x: fallen.x, y: fallen.y, z: fallen.z };
      } else if (fallen.y < CONFIG.player.voidY && safeSpot) {
        // shortcut: returns to the last grounded spot, which can be the edge itself; a sprint still aimed at the void falls again.
        body.setTranslation({ x: safeSpot.x, y: safeSpot.y + 0.5, z: safeSpot.z }, true);
        verticalVelocity = 0;
        knockVx = 0;
        knockVz = 0;
      }
      combatCtx.canStart =
        revengeState.phase !== 'returning' &&
        !dashing &&
        !airDashing &&
        !command.active() &&
        !jump.blocksDash() &&
        hitstun <= 0;
      const combatTick = combat.tick(dt, combatCtx, vaultClip);
      if (combatTick.ended) {
        // Touchdown fires once the feet are back on the ground (see below).
        if (vaultMove) vaultLanding = true;
        vaultMove = false;
        combatPhysics.end();
        heroBlend.leave();
      }
      const hopak = combat.move();
      const hopakU = combat.progress();
      if (hopak && combatTick.began) {
        combatSystem.beginSwing();
        playMoveCue(combatTick.began);
        playMoveWindupCue(combatTick.began);
        playFlipCue(combatTick.began);
        swingHit = false;
        swingMissed = false;
        const vaulting = hopak.state === 'VAULT';
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        combatPhysics.begin(
          hopak,
          vaulting ? vaultX * fz - vaultZ * fx : 0,
          vaulting ? vaultX * fx + vaultZ * fz : 1,
          combatCtx.grounded,
        );
        vaultMove = vaulting;
        vaultRunM = 0;
        ghostRunM = 0;
        vaultLanding = false;
        if (vaulting) {
          const t = body.translation();
          events.push({
            kind: 'dashStart',
            x: t.x,
            y: feetY(t.y),
            z: t.z,
            dirX: vaultX,
            dirZ: vaultZ,
          });
          if (combatCtx.grounded) {
            pushGroundBurst(events, 'launch', undefined, undefined, COMBAT_TUNING.juice.vault.takeoffPower);
          }
        }
        if (hopak.impulse) {
          // Facing direction, as the curve lunge used during the strike.
          combatPhysics.launchImpulse(hopak, fx, fz);
          heroBlend.noteAttack();
          // The mesh lags the kick: its spring starts opposite the impulse and settles back.
          const gain = COMBAT_TUNING.visualRoot.impulseLagGain;
          visualLag.velocity.x -= combatPhysics.impulse.x * gain;
          visualLag.velocity.z -= combatPhysics.impulse.y * gain;
        }
        // Kill carried run speed so the lunge distance is the authored one.
        loco.tickPlanar({
          dt,
          desiredX: 0,
          desiredZ: 0,
          maxSpeed: 0,
          sprint: false,
          grounded: combatCtx.grounded,
          locked: true,
        });
        lastMoveX = 0;
        lastMoveZ = 0;
        if (hopak.state === 'AIR_COMBO') {
          jumpCutArmed = false;
          verticalVelocity = combatPhysics.hoverEntryVy(verticalVelocity);
        }
      }
      const hopakLaunch = !!hopak?.launchesAirborne && combatTick.strikeBegan;
      if (hopak?.slam && combatTick.strikeBegan && !combatCtx.grounded) {
        verticalVelocity = -COMBAT_TUNING.slamVelocity;
      }
      if (hopak && combatTick.strikeBegan && !isRevenge(revengeState)) {
        // Strike start: whoosh for every string; heavy blows stomp when grounded.
        // The double-Shift vault has its own move cue; a generic swing whoosh on top would stack swings.
        if (hopak.state !== 'VAULT') events.push({ kind: 'swing', source: 'mainCharacter', role: 'hero' });
        if (controller.computedGrounded()) {
          // Heavy chops and the double-Shift vault kick full dust; other strings use the tuned power.
          const full = hopak.state === 'VAULT' || hopak.hit?.weight === 'heavy';
          pushGroundBurst(events, 'impact', undefined, undefined, full ? 1 : COMBAT_TUNING.juice.strikeDustPower);
        }
        // Sword strikes part soft foliage (main.ts), as the saber always did.
        if (isSwordMove(combat.moveId())) {
          events.push({ kind: 'slashActive', source: 'mainCharacter' });
        }
        if (hopak.hit?.weight === 'heavy' && controller.computedGrounded()) {
          const t = body.translation();
          const f = facing();
          events.push({
            kind: 'groundBurst',
            force: 'stomp',
            x: t.x + f.x * capsuleRadius,
            y: feetY(t.y),
            z: t.z + f.z * capsuleRadius,
            dirX: f.x,
            dirZ: f.z,
          });
        }
      }
      if (hopak) {
        const at = body.translation();
        const sword = isSwordMove(combat.moveId());
        const landed = combatSystem.sweep(
          isRevenge(revengeState)
            ? revengeMove(hopak)
            : hopak,
          combat.prevProgress(),
          hopakU,
          at.x,
          at.y,
          at.z,
          yaw,
          hostiles,
          events,
          // Loot weapon damage applies to the sword strings only; kicks are barefoot.
          sword ? weaponDamageScale : 1,
        );
        if (landed > 0) swingHit = true;
        else if (sword && !swingHit && !swingMissed && hopak.hit && hopakU >= hopak.hit.activeWindow[1]) {
          swingMissed = true;
          events.push({ kind: 'miss', source: 'mainCharacter' });
        }
        if (landed > 0 && hopak.hit?.stall) {
          combatPhysics.stall();
          verticalVelocity = combatPhysics.hoverEntryVy(verticalVelocity);
        }
      }
      const jumpPlanted = jump.blocksMove();
      const commandPlanted = command.blocksMove();
      const move =
        dashing ||
        airDashing ||
        jumpPlanted ||
        commandPlanted ||
        revengePlanting ||
        hitstun > 0 ||
        hopak || drive
          ? { x: 0, z: 0 }
          : input.getMove();
      forward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
      right.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
      let speed = pickHeroSpeed(
        sprintOn,
        speedScale,
        CONFIG.player.sprintSpeed,
        CONFIG.player.walkSpeed,
      ) * speedMul(revengeState);
      if (revengeOn) {
        // Cap from the move's component along facing (sin yaw, cos yaw). Near-zero (strafe) keeps the last pick, so it does not flicker.
        const mx = -forward.x * move.z + right.x * move.x;
        const mz = -forward.z * move.z + right.z * move.x;
        const along = mx * Math.sin(yaw) + mz * Math.cos(yaw);
        if (Math.abs(along) > 0.25) revengeReversing = along < 0;
        speed = revengeReversing ? COMBAT_TUNING.revenge.backWalkMps : COMBAT_TUNING.revenge.walkMps;
      }
      // Body faces camera (strafe/back/dodge read); hold yaw on damage beats.
      if (hopak) {
        // Aim the kick during windup only; the strike commits its line.
        if (hopak.state !== 'VAULT' && hopakU < hopak.anticipationEnd) {
          moveDir
            .set(0, 0, 0)
            .addScaledVector(forward, -stickNow.z)
            .addScaledVector(right, stickNow.x);
          if (moveDir.lengthSq() <= 1e-6) {
            // No stick: turn to the nearest live hostile in the swing's reach (any bearing), else camera forward.
            moveDir.copy(forward);
            const reach = hopak.hit
              ? hopak.hit.reachM + hopak.hit.radiusM + CONFIG.combat.swingAimSlackM
              : 0;
            const at = body.translation();
            let nearest = Infinity;
            for (const t of hostiles) {
              if (!t.alive) continue;
              const p = t.position();
              const dx = p.x - at.x;
              const dz = p.z - at.z;
              const dist = Math.hypot(dx, dz);
              if (dist < 1e-6 || dist > reach || dist >= nearest) continue;
              if ((dx * forward.x + dz * forward.z) / dist < CONFIG.combat.swingAimConeDot) continue;
              nearest = dist;
              moveDir.set(dx, 0, dz);
            }
          }
          easeYawToward(
            Math.atan2(moveDir.x, moveDir.z),
            dt,
            COMBAT_TUNING.turnRate,
          );
        }
      } else {
        easeYawToward(
          Math.atan2(forward.x, forward.z),
          dt,
          CONFIG.player.yawLerp,
        );
      }

      if (drive) yaw = drive.yaw;
      let hopakX = 0;
      let hopakZ = 0;
      if (hopak || airDashing || dashing || commandPlanted) {
        loco.breakSprint();
      }
      if (hopak) {
        const lunge = combatPhysics.lunge(
          hopak,
          combat.prevProgress(),
          hopakU,
        );
        const vaulting = hopak.state === 'VAULT';
        moveDir.set(
          vaulting ? vaultX : Math.sin(yaw),
          0,
          vaulting ? vaultZ : Math.cos(yaw),
        );
        hopakX = moveDir.x * lunge;
        hopakZ = moveDir.z * lunge;
        if (vaulting && controller.computedGrounded()) {
          // Dust every `dustEveryM` of lunge traces the route, behind the hero.
          vaultRunM += Math.abs(lunge);
          const every = COMBAT_TUNING.juice.vault.dustEveryM;
          if (vaultRunM >= every) {
            vaultRunM -= every;
            pushGroundBurst(events, 'impact', -moveDir.x, -moveDir.z, COMBAT_TUNING.juice.vault.dustPower);
          }
        }
        if (vaulting) {
          // Afterimages spread along the lunge, in the air too, so the flip reads.
          ghostRunM += Math.abs(lunge);
          const spacing = COMBAT_TUNING.vaultGhost.spacingM;
          if (ghostRunM >= spacing) {
            ghostRunM -= spacing;
            visualRoot.getWorldPosition(_vaultGhostPos);
            vaultGhosts.spawn(_vaultGhostPos, yaw);
          }
        }
        horizontalSpeed = hopak.impulse
          ? combatPhysics.impulse.length()
          : lunge / Math.max(dt, 1e-5);
        locoLocalX = 0;
        locoLocalZ = 0;
        forwardAccel = 0;
      } else if (airDashing) {
        const ad = loco.airDashDir();
        moveDir.set(ad.x, 0, ad.z);
        horizontalSpeed = airDashTick.speed;
        lastMoveX = ad.x * airDashTick.speed;
        lastMoveZ = ad.z * airDashTick.speed;
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        const rx = Math.cos(yaw);
        const rz = -Math.sin(yaw);
        locoLocalZ = ad.x * fx + ad.z * fz;
        locoLocalX = ad.x * rx + ad.z * rz;
        forwardAccel = 0;
      } else if (!dashing && !commandPlanted) {
        moveDir.set(0, 0, 0);
        moveDir.addScaledVector(forward, -move.z);
        moveDir.addScaledVector(right, move.x);
        if (moveDir.lengthSq() > 1e-6) moveDir.normalize();
        const planar = loco.tickPlanar({
          dt,
          desiredX: moveDir.x,
          desiredZ: moveDir.z,
          maxSpeed: speed,
          sprint: sprintOn,
          grounded: controller.computedGrounded(),
          locked: jumpPlanted,
        });
        horizontalSpeed = planar.speed;
        if (planar.cue === 'sprint') {
          const inv = 1 / planar.speed;
          pushGroundBurst(events, 'sprint', -planar.vx * inv, -planar.vz * inv);
        } else if (planar.cue === 'skid') {
          // A pivot has already zeroed the velocity; last tick's still points.
          const was = Math.hypot(lastMoveX, lastMoveZ);
          if (was > 1e-4) {
            pushGroundBurst(
              events,
              'skid',
              lastMoveX / was,
              lastMoveZ / was,
              Math.min(1, was / CONFIG.player.sprintSpeed),
            );
          }
        }
        lastMoveX = planar.vx;
        lastMoveZ = planar.vz;
        forwardAccel = planar.accel;
        if (planar.pivoted) {
          loco.emitPivot(body.translation(), events);
        }
        if (horizontalSpeed > 1e-4) {
          const inv = 1 / horizontalSpeed;
          const fx = Math.sin(yaw);
          const fz = Math.cos(yaw);
          const rx = Math.cos(yaw);
          const rz = -Math.sin(yaw);
          locoLocalZ = planar.vx * inv * fx + planar.vz * inv * fz;
          locoLocalX = planar.vx * inv * rx + planar.vz * inv * rz;
        } else {
          locoLocalX = 0;
          locoLocalZ = 0;
        }
      } else if (commandPlanted) {
        horizontalSpeed = 0;
        lastMoveX = 0;
        lastMoveZ = 0;
        locoLocalX = 0;
        locoLocalZ = 0;
        moveDir.set(0, 0, 0);
      } else {
        // Under full-body Dodge_*; local axes still match dash vs facing.
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        const rx = Math.cos(yaw);
        const rz = -Math.sin(yaw);
        locoLocalZ = dashDir.x * fx + dashDir.z * fz;
        locoLocalX = dashDir.x * rx + dashDir.z * rz;
      }

      if (
        !revengeOn &&
        !dashing &&
        !airDashing &&
        !command.blocksMove() &&
        input.consumeJump()
      ) {
        loco.queueJump();
      } else if (revengeOn || command.blocksMove()) {
        input.consumeJump();
      }
      loco.tickBuffer(dt, jump.phase() === 'land');

      const grounded = controller.computedGrounded();
      const prevVy = verticalVelocity;
      motion.setJumpPlant(jump.phase() === 'plant');
      const canGroundJump =
        !dashing &&
        !airDashing &&
        !command.active() &&
        !hopak &&
        loco.jumpBuffer() > 0;
      if (canGroundJump && jump.phase() === 'idle' && grounded) {
        const began = jump.tryBegin(clips.jumpStart.duration);
        if (began) {
          loco.consumeJumpBuffer();
          animator.playFull('jumpStart', {
            timeScale: began.timeScale,
            fadeIn: 0.04,
            fadeOut: 0.1,
            hold: true,
          });
        }
      } else if (
        canGroundJump &&
        !grounded &&
        loco.coyoteRemaining() > 0 &&
        loco.airHops() === 0
      ) {
        const began = jump.beginAirLaunch(clips.jumpStart.duration);
        if (began) {
          loco.consumeJumpBuffer();
          loco.markJumped();
          jumpCutArmed = true;
          verticalVelocity = CONFIG.player.jumpVelocity;
          motion.impulseJump();
          loco.emitJump(false, events);
          pushFootDust(events, 2);
          animator.playFull('jumpStart', {
            timeScale: began.timeScale,
            fadeIn: 0.04,
            fadeOut: 0.1,
            hold: true,
          });
        }
      } else if (
        canGroundJump &&
        !grounded &&
        loco.airHops() === 1 &&
        jump.phase() === 'air'
      ) {
        const began = jump.beginAirLaunch(clips.jumpStart.duration);
        if (began) {
          loco.consumeJumpBuffer();
          loco.markJumped();
          jumpCutArmed = true;
          verticalVelocity = CONFIG.player.tactile.doubleJumpVelocity;
          loco.emitJump(true, events);
          pushGroundBurst(events, 'airHop');
          animator.playFull('jumpStart', {
            timeScale: began.timeScale,
            fadeIn: 0.04,
            fadeOut: 0.1,
            hold: true,
          });
        }
      }

      const jumpTick = jump.tick(dt, grounded, verticalVelocity);
      if (jumpTick.launch) {
        verticalVelocity = CONFIG.player.jumpVelocity;
        loco.markJumped();
        jumpCutArmed = true;
        motion.impulseJump();
        loco.emitJump(false, events);
        pushGroundBurst(events, 'jump');
        pushFootDust(events, 2);
      }
      if (hopakLaunch) {
        jump.enterAir();
        loco.markJumped();
        jumpCutArmed = false;
        verticalVelocity = COMBAT_TUNING.launchVelocity;
        motion.impulseJump();
        pushGroundBurst(events, 'launch');
      }
      if (jumpCutArmed && verticalVelocity > 0 && !input.jumpHeld) {
        verticalVelocity *= CONFIG.player.tactile.jumpCutMul;
        jumpCutArmed = false;
      }
      if (jumpTick.enteredAir && !hopak) {
        animator.setActivity('jumpIdle');
      }
      if (jumpTick.enteredLand) {
        animator.playFull('jumpLand', {
          fadeIn: 0.05,
          fadeOut: 0.12,
        });
      }
      if (jumpTick.endedLand) {
        animator.releaseFullBodyOneShot(0.12);
      }

      // A physical vault hop drives vertical speed directly; gravity waits.
      const vaultLift = hopak ? combatPhysics.lift(hopak, combat.prevProgress(), hopakU, dt) : null;
      if (vaultLift !== null) {
        verticalVelocity = vaultLift;
      } else if (airDashing && !airDashTick.braking) {
        // Suspend vertical gravity for the air-dodge burst.
      } else if (grounded && !jump.airborne()) {
        verticalVelocity = Math.min(verticalVelocity, 0);
      } else if (
        (!grounded || jump.airborne()) &&
        !jumpTick.launch &&
        !hopakLaunch
      ) {
        const rise = CONFIG.player.jump.airGravity;
        const g = combatPhysics.hovering(hopak, hopakU)
          ? rise * COMBAT_TUNING.hoverGravityMul
          : verticalVelocity < 0
            ? rise *
              (comboFlight
                ? COMBAT_TUNING.landing.comboFallMul
                : CONFIG.player.tactile.fallGravityMul)
            : rise;
        verticalVelocity += g * dt;
      }

      if (dashing) {
        desired.x = dashDir.x * dashSeg + knockVx * dt;
        desired.y = verticalVelocity * dt;
        desired.z = dashDir.z * dashSeg + knockVz * dt;
      } else if (airDashing) {
        const ad = loco.airDashDir();
        desired.x = ad.x * airDashTick.speed * dt + knockVx * dt;
        desired.y = verticalVelocity * dt;
        desired.z = ad.z * airDashTick.speed * dt + knockVz * dt;
      } else if (hopak) {
        desired.x = hopakX + knockVx * dt;
        desired.y = verticalVelocity * dt;
        desired.z = hopakZ + knockVz * dt;
      } else if (jump.blocksMove()) {
        desired.x = knockVx * dt;
        desired.y = verticalVelocity * dt;
        desired.z = knockVz * dt;
      } else if (commandPlanted) {
        desired.x = knockVx * dt;
        desired.y = verticalVelocity * dt;
        desired.z = knockVz * dt;
      } else {
        desired.x = lastMoveX * dt + knockVx * dt;
        desired.y = verticalVelocity * dt;
        desired.z = lastMoveZ * dt + knockVz * dt;
      }

      if (drive) {
        const p = body.translation();
        const dx = drive.x - p.x;
        const dz = drive.z - p.z;
        const d = Math.hypot(dx, dz);
        const step = drive.speedMps * dt;
        const k = d > step ? step / d : 1;
        desired.x = dx * k + knockVx * dt;
        desired.z = dz * k + knockVz * dt;
      }
      // Impulse from a revenge swing rides on top of whatever the branch chose, then decays.
      const kick = combatPhysics.stepImpulse(dt);
      desired.x += kick.x;
      desired.z += kick.y;
      controller.computeColliderMovement(collider, desired);
      lastContacts = contactsOf(controller);
      const mv = controller.computedMovement();
      // Sprinting into a wall: a bouncy bump. The hero rebounds off the wall, hops, and staggers.
      bumpCooldown = Math.max(0, bumpCooldown - dt);
      const wanted = Math.hypot(desired.x, desired.z);
      const moved = Math.hypot(mv.x, mv.z);
      const bump = COMBAT_TUNING.sprintBump;
      if (sprintOn && bumpCooldown <= 0 && hitstun <= 0 && wanted > 0.5 * CONFIG.player.sprintSpeed * dt && moved < wanted * bump.blockedRatio) {
        const bx = desired.x / wanted;
        const bz = desired.z / wanted;
        knockVx = -bx * bump.bounceSpeed;
        knockVz = -bz * bump.bounceSpeed;
        if (controller.computedGrounded()) verticalVelocity = bump.hopSpeed;
        hitstun = Math.max(hitstun, bump.stunSec);
        bumpCooldown = bump.cooldownSec;
        animator.playFull('hit', { fadeIn: 0.03, fadeOut: 0.12, endAt: 0.45 });
        pushGroundBurst(events, 'sprint', -bx, -bz);
      }
      if (drive) {
        // Legs follow the measured drive, so a blocked hero stops stepping.
        horizontalSpeed = dt > 0 ? Math.hypot(mv.x, mv.z) / dt : 0;
        locoLocalX = 0;
        locoLocalZ = drive.backwards ? -1 : 1;
      }
      const pos = body.translation();
      body.setNextKinematicTranslation({
        x: pos.x + mv.x,
        y: pos.y + mv.y,
        z: pos.z + mv.z,
      });
      const phaseBeforeTravel = dash.phase();
      dash.noteTravel(mv.x, mv.z, pos, events);
      if (phaseBeforeTravel === 'burst' && dash.phase() === 'recover') {
        pushDashSkid(events);
        motion.setDashOverlay('recover');
        animator.releaseFullBodyOneShot(CONFIG.player.dash.recoverMs / 1000);
        horizontalSpeed = 0;
      }

      const groundedNow = controller.computedGrounded();
      // One slam burst per touchdown frame: the slam move and the heavy landing below can both fire.
      let slamPushed = false;
      if (vaultLanding && groundedNow) {
        vaultLanding = false;
        pushGroundBurst(events, 'impact', undefined, undefined, 1);
        events.push({ kind: 'land' });
      }
      if (
        groundedNow &&
        hopak?.slam &&
        (combatTick.strikeBegan ||
          (jump.airborne() && hopakU >= hopak.anticipationEnd))
      ) {
        pushGroundBurst(events, 'slam');
        slamPushed = true;
      }
      if (!groundedNow && combat.active()) comboFlight = true;
      if (groundedNow && hopak && jump.airborne()) {
        // Slams and rolls ride through touchdown; air kicks yield to Jump_Land.
        if (combat.noteLanded()) jump.reset();
        else combatPhysics.end();
      }
      const landTick = jump.noteGrounded(groundedNow);
      if (landTick.enteredLand) {
        animator.playFull('jumpLand', {
          fadeIn: 0.05,
          fadeOut: 0.12,
        });
      }
      if (wasGrounded && !groundedNow && jump.phase() === 'idle') {
        jump.enterAir();
        loco.noteLeftGround(false);
        if (!hopak) animator.setActivity('jumpIdle');
      }
      let landedNow = false;
      let impactSpeed = 0;
      if (!wasGrounded && groundedNow) {
        loco.noteLanded();
        const heavyLanding = comboFlight;
        comboFlight = false;
        impactSpeed = Math.max(0, -prevVy);
        if (heavyLanding) {
          impactSpeed *= COMBAT_TUNING.landing.comboImpactMul;
          if (!slamPushed) pushGroundBurst(events, 'slam');
        }
        motion.impulseLand(impactSpeed);
        pushFootDust(events, 2);
        if (prevVy < -CONFIG.juice.motion.landVyMin) {
          loco.emitLand(impactSpeed, events);
          // Hard landing kicks dust up; a harder hit throws more of it.
          pushGroundBurst(events, 'impact', undefined, undefined, Math.min(1, impactSpeed / CONFIG.player.tactile.landImpactMax));
        }
        landedNow = true;
        jumpCutArmed = false;
      }
      if (groundedNow && verticalVelocity < 0) {
        verticalVelocity = 0;
      }
      wasGrounded = groundedNow;
      loco.tickFootsteps(
        dt,
        groundedNow && !dashing && !airDashing,
        {
          x: pos.x,
          y: feetY(pos.y + mv.y),
          z: pos.z,
        },
        events,
      );
      loco.storeFeel({
        vx: lastMoveX,
        vz: lastMoveZ,
        vy: verticalVelocity,
        yaw,
        moveDirX: moveDir.x,
        moveDirZ: moveDir.z,
        grounded: groundedNow,
        accel: forwardAccel,
        launched: jumpTick.launch,
        landed: landedNow,
        impactSpeed,
      });

      if (jump.phase() === 'air' && !combat.active()) {
        animator.setActivity('jumpIdle');
      }

      mesh.rotation.y = yaw;

      const yawRate = shortestYawDelta(prevYaw, yaw) / Math.max(dt, 1e-5);
      prevYaw = yaw;
      motion.update(dt, {
        speed: horizontalSpeed,
        // Kicks bank in `combatPhysics`, airborne included.
        yawRate: hopak ? 0 : yawRate,
        grounded: groundedNow,
        sprinting:
          !dashing &&
          !airDashing &&
          !jump.blocksMove() &&
          !command.active() &&
          !hopak &&
          sprintOn &&
          horizontalSpeed > 0.5,
        stance: 'follow',
        accel: forwardAccel,
        vy: verticalVelocity,
      });
      airTuck.setTarget(combat.move()?.stunt && !combatCtx.grounded ? 1 : 0);
      combatPhysics.applyStunt(dt, combat.move(), hopakU, yawRate);
      tintIFrames(dt, !reducedMotion && combat.move()?.state === 'VAULT' && combat.invulnerable());
      vaultGhosts.update(dt);
      visualLag.update(dt);
      const turnDust = motion.consumeDust();
      if (turnDust !== 0) pushFootDust(events, turnDust);
    },
    tickDowned(dt) {
      if (!downed) return;
      visualLag.snap(0, 0, 0);
      const t = body.translation();
      const half =
        capsuleHalfHeight + capsuleRadius + CONFIG.physics.controllerOffset;
      const floor = world.castRay(
        new RAPIER.Ray(t, { x: 0, y: -1, z: 0 }),
        20,
        true,
        undefined,
        groups(Layers.PLAYER, Layers.GROUND | Layers.PROP),
        undefined,
        body,
      );
      const drop = floor ? floor.timeOfImpact - half : 0;
      if (drop <= 0.02) return;
      verticalVelocity =
        Math.min(verticalVelocity, 0) + CONFIG.physics.gravity * dt;
      const y = t.y - Math.min(drop, -verticalVelocity * dt);
      body.setTranslation({ x: t.x, y, z: t.z }, true);
      body.setNextKinematicTranslation({ x: t.x, y, z: t.z });
    },
    tickRegen(dt) {
      if (downed || !alive || hp >= maxHp) return false;
      if (sinceHurt < CONFIG.hp.regenDelaySec) return false;
      const before = hp;
      hp = Math.min(maxHp, hp + CONFIG.hp.regenPerSec * dt);
      healShown += hp - before;
      return true;
    },
    timeSinceHurt: () => sinceHurt,
    dashCameraLead: () => dash.cameraLead(),
    dashCooldownRemaining: () => dash.cooldownRemaining(),
    weaponKind: () => weaponKind,
    weaponBlade: () => weaponBlade,
    combatState: () => combat.state(),
    combatMoveId: () => combat.moveId(),
    contacts: () => lastContacts,
    combatProgress: () => combat.progress(),
    strikeBlade: () => {
      const move = combat.move();
      const u = combat.progress();
      if (downed || !move?.hit) return null;
      // Revenge: the saber is planted, so no blade trail; the spirit carries the strikes.
      if (isRevenge(revengeState)) return null;
      // The limb whips in before it can connect; trail that part too.
      if (u < move.anticipationEnd * 0.6 || u > move.hit.activeWindow[1]) {
        return null;
      }
      return move.clip === 'kick' ? kickBlade : weaponBlade;
    },
    beginCommandGesture(kind, onPeak) {
      if (!alive || downed) return false;
      if (restActivity === 'sitFloorIdle' || campStandUpLeft > 0) return false;
      if (dash.active() || jump.active() || command.active() || combat.active()) {
        return false;
      }
      if (!controller.computedGrounded()) return false;
      const began = command.tryBegin(kind, onPeak, reducedMotion);
      if (!began) return false;
      motion.impulseBark();
      animator.playFull(began.clip, {
        startAt: 0,
        timeScale: began.timeScale,
        fadeIn: 0.05,
        fadeOut: began.kind === 'horn' ? 0.14 : 0.12,
        endAt: began.endAt,
        hold: began.kind === 'horn',
      });
      return true;
    },
    cancelCommandGesture(firePeak = false) {
      if (!command.active()) return;
      command.interrupt(firePeak);
      animator.releaseFullBodyOneShot(0.1);
    },
    commandGestureActive: () => command.active(),
    playPickup() {
      if (!alive || downed || command.active() || combat.active()) return;
      animator.playFull('pickup', { fadeIn: 0.05, fadeOut: 0.12 });
    },
    playInteract() {
      if (!alive || downed || command.active() || combat.active()) return;
      animator.playFull('interact', { fadeIn: 0.05, fadeOut: 0.12 });
    },
    setRestActivity(name) {
      if (!alive || downed) return;
      if (name === restActivity) return;
      const prev = restActivity;
      restActivity = name;
      if (prev === 'lieIdle' && name !== 'lieIdle') {
        animator.setActivity(null);
        animator.playFull('lieStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
      } else if (prev === 'sitIdle' && name !== 'sitIdle') {
        animator.setActivity(null);
        animator.playFull('sitChairStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
      } else if (prev === 'sitFloorIdle' && name !== 'sitFloorIdle') {
        animator.setActivity(null);
        animator.playFull('sitFloorStandUp', { fadeIn: 0.06, fadeOut: 0.14 });
      }
      if (!name) {
        if (prev == null) animator.setActivity(null);
        return;
      }
      // Enter rest: loop activity (Lie_Down / Sit_Chair_Down available via playFull).
      // Camp floor sit starts already seated — skip Sit_Floor_Down.
      animator.setActivity(name);
    },
    setYaw(next) {
      yaw = next;
      prevYaw = next;
      mesh.rotation.y = next;
    },
    setDrive(next) {
      drive = next;
    },
    setWeaponVisible(on) {
      // Hidden through the load → grip crossfade even if cannon.ts asks for it back earlier.
      if (weaponBlade) weaponBlade.weapon.visible = on && weaponHoldSec <= 0;
    },
    setCarryPose(pose, progress, dir = 0) {
      if (pose !== carryPose) {
        const wasOneShot = carryPose === 'pickup' || carryPose === 'load';
        if (pose === 'pickup' || pose === 'load') {
          // Stretch the PickUp clip over the phase: pickupSec for the pile, loadSec for seating.
          const sec = pose === 'pickup' ? CONFIG.cannon.pickupSec : CONFIG.cannon.loadSec;
          animator.playFull('pickup', {
            fadeIn: 0.05,
            fadeOut: CANNON_BLEND_SEC,
            timeScale: clips.pickup.duration / sec,
          });
        } else if (wasOneShot) {
          animator.releaseFullBodyOneShot(CANNON_BLEND_SEC);
          if (carryPose === 'load') weaponHoldSec = CANNON_BLEND_SEC;
        }
        // Aim lead-in: after load the grip holds briefly before the aim (no-pose) state.
        leadInSec = carryPose === 'load' && pose === 'none' ? CANNON_LEAD_IN_SEC : 0;
        carryPose = pose;
      }
      const shown: CannonPose = leadInSec > 0 && pose === 'none' ? 'grip' : pose;
      animator.setGait(cannonGait(shown));
      if (shown === 'carry') animator.setBrace(true, 'holdingC');
      else if (shown === 'push' || shown === 'pull' || shown === 'grip') animator.setBrace(true, 'holding');
      else animator.setBrace(false);
      heavy.set(shown, progress, dir);
    },
    handsPoint() {
      if (!handL || !handR) return null;
      handL.getWorldPosition(_handA);
      handR.getWorldPosition(_handB);
      return _handMid.addVectors(_handA, _handB).multiplyScalar(0.5);
    },
    setSpeedScale(next) {
      speedScale = next;
    },
    canSit: () =>
      alive &&
      !downed &&
      !knockedDown &&
      seat === null &&
      hitstun <= 0 &&
      restActivity === null &&
      campStandUpLeft <= 0 &&
      revengeState.phase === 'armed' &&
      !dash.active() &&
      !jump.active() &&
      !command.active() &&
      !combat.active() &&
      controller.computedGrounded(),
    seated: () => seat !== null,
    sitting: () => seat !== null && seat.phase !== 'up',
    dashActive: () => dash.active(),
    standUp: startStandUp,
    sit(pose) {
      if (!mainCharacter.canSit()) return;
      seat = { phase: 'down', left: clips.sitChairDown.duration };
      seatTarget = pose;
      yaw = pose.yaw;
      prevYaw = yaw;
      animator.setActivity(null);
      animator.playFull('sitChairDown', { fadeIn: 0.06, fadeOut: 0.14 });
    },
    campSitLocked: () => restActivity === 'sitFloorIdle' || campStandUpLeft > 0,
    beginCampStandUp() {
      if (!alive || downed) return;
      if (campStandUpLeft > 0) return;
      if (restActivity !== 'sitFloorIdle') return;
      mainCharacter.setRestActivity(null);
      campStandUpLeft = Math.max(clips.sitFloorStandUp.duration, 0.35);
    },
    tickCampStandUp(dt) {
      if (campStandUpLeft <= 0) return;
      campStandUpLeft = Math.max(0, campStandUpLeft - dt);
    },
    async equipWeapon(kind) {
      weaponKind = kind;
      if (kind === 'light') {
        weaponDamageScale = CONFIG.loot.weapons.light.damageScale;
        weaponDurationScale = CONFIG.loot.weapons.light.durationScale;
      } else if (kind === 'heavy') {
        weaponDamageScale = CONFIG.loot.weapons.heavy.damageScale;
        weaponDurationScale = CONFIG.loot.weapons.heavy.durationScale;
      } else {
        weaponDamageScale = 1;
        weaponDurationScale = 1;
      }
      combat.setWeapon(kind === 'heavy', weaponDurationScale);
      weaponBlade = cacheWeaponBlade(
        barbarian,
        await equipMainCharacterWeapon(barbarian, kind, weaponSocket),
      );
    },
    respawn(spawnPos) {
      stamina.reset();
      revengeState = createRevengeState();
      plantedAt = null;
      hp = maxHp;
      healShown = 0;
      alive = true;
      downed = false;
      restActivity = null;
      campStandUpLeft = 0;
      animator.setActivity(null);
      seat = null;
      seatBlend = 0;
      iFrames = CONFIG.hp.respawnInvulnSec;
      hitstun = 0;
      sinceHurt = 999;
      knockVx = 0;
      knockVz = 0;
      lastMoveX = 0;
      lastMoveZ = 0;
      verticalVelocity = 0;
        dash.reset();
        jump.reset();
        loco.reset();
        clayRig.reset();
        command.reset();
        resetCombat();
        motion.setDashOverlay('idle');
      prevYaw = 0;
      wasGrounded = true;
      motion.reset();
      animator.stopOneShots();
      body.setNextKinematicTranslation({
        x: spawnPos.x,
        y: spawnPos.y,
        z: spawnPos.z,
      });
      body.setTranslation(
        { x: spawnPos.x, y: spawnPos.y, z: spawnPos.z },
        true,
      );
      mesh.position.set(spawnPos.x, spawnPos.y, spawnPos.z);
      prevPos.set(spawnPos.x, spawnPos.y, spawnPos.z);
      visualLag.snap(0, 0, 0);
    },
    interpPosition,
    syncMesh(alpha = 1) {
      const p = interpPosition(alpha);
      const lag = visualLag.value;
      mesh.position.set(p.x + lag.x, p.y + lag.y, p.z + lag.z);
      if (seatBlend > 0 && seatTarget) {
        mesh.position.lerp(_seatAt.set(seatTarget.x, seatTarget.y, seatTarget.z), seatBlend);
      }
    },
  };

  return mainCharacter;
}
