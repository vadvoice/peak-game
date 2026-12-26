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
  type MeleeCycleStep,
  type MeleeCycleStepId,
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
import { createCombatAnimator, pickSeries } from './CombatAnimator';
import { createHeroBlend } from './heroBlend';
import { Spring3D } from '../feel/springUtils';
import {
  addHitGain,
  berserkMove,
  canPlant,
  canRecall,
  createBerserkState,
  damageMul,
  interruptPlant,
  isBerserk,
  speedMul,
  startPlant,
  startReturn,
  tickBerserk,
  type BerserkPhase,
  type BerserkState,
} from './berserkState';
import { createCombatPhysics } from './CombatPhysics';
import { pickHeroSpeed } from './heroSpeed';
import { CANNON_BLEND_SEC, CANNON_LEAD_IN_SEC, cannonGait, createHeavyPose } from './heavyPose';
import type { CannonPose, HeroDrive } from '../lab/destruction/cannonContract';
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
import { createHeroCommandVerb } from './commandVerb';
import {
  createHeroMelee,
  type HeroMeleeCommit,
  type HeroMeleeLinkBegin,
} from './melee';
import {
  createComboAnimator,
  type ComboAnimator,
  type ComboSwingSide,
} from './comboAnimator';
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
import type { StrikePhase } from '../combat/strikeClock';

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

/** Berserk view for the aura, weapon and HUD. Logic lives in `berserkState.ts`. */
export type BerserkView = {
  readonly phase: BerserkPhase;
  readonly meter: number;
  /** True while unarmed: bare hands, aura, multipliers. */
  active: () => boolean;
  /** Outgoing damage multiplier (1 when not berserk). */
  damageMul: () => number;
  /** Locomotion speed multiplier (1 when not berserk). */
  speedMul: () => number;
  /** World xz where the saber was planted, or null. Caller may override. */
  plantedAt: () => { x: number; z: number } | null;
  setPlantedAt: (p: { x: number; z: number } | null) => void;
  /** Same guards as Q. False when refused. */
  requestPlant: () => boolean;
  requestRecall: () => boolean;
  /** DEV hook: set the meter to full (armed only is enforced by the caller's Q path). */
  devFillMeter: () => void;
};

export type MainCharacter = Damageable & CombatHealth & {
  /** Plant the saber / fight bare-handed / recall. */
  berserk: BerserkView;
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
  animator: CharacterAnimator;
  combo: ComboAnimator;
  clayRig: ClaySpringRig;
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
  meleePhase: () => StrikePhase;
  meleeStepId: () => MeleeCycleStepId | null;
  /** Hopak kick machine (`IDLE` when no kick / vault is live). */
  combatState: () => CombatState;
  /** Live kick move id, null when idle. Berserk spirit mirrors attacks from it. */
  combatMoveId: () => ComboMoveId | null;
  /** 0..1 through the live kick move (drives the berserk spirit's clip time). */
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
  /** True while floor-sitting or standing up from the opening camp. */
  campSitLocked: () => boolean;
  /** Begin Sit_Floor_StandUp and plant until the clip finishes. */
  beginCampStandUp: () => void;
  /** Advance stand-up plant (seconds). */
  tickCampStandUp: (dt: number) => void;
  syncMesh: () => void;
};

/** Optional body swap via `?body=` (see `resolveBodyGlb.ts`). */
export type MainCharacterOptions = {
  bodyGlb?: string;
  weaponSocket?: WeaponSocketTune;
  /** Skip Barbarian warm-earth tint (flat-palette lab meshes). */
  skipIdentity?: boolean;
};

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

  const rawAnimator = createCharacterAnimator(barbarian, clips);
  const heavy = createHeavyPose(barbarian);
  // Torso layer runs after the mixer and is undone before the next one (see heavyPose.ts).
  const animator: CharacterAnimator = {
    ...rawAnimator,
    update(dt, horizontalSpeed, relative) {
      heavy.undo();
      rawAnimator.update(dt, horizontalSpeed, relative);
      heavy.lateUpdate(dt);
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
  const combo = createComboAnimator({
    animator,
    visualRoot,
    restScale,
    characterRoot: barbarian,
  });
  scene.add(mesh);

  let rank: CossackRank = DEFAULT_COSSACK_RANK;

  let weaponKind: MainCharacterWeaponKind = 'default';
  let weaponDamageScale = 1;
  let weaponDurationScale = 1;

  let yaw = 0;
  let prevYaw = 0;
  let wasGrounded = true;
  let verticalVelocity = 0;
  let jumpCutArmed = false;
  let speedScale = 1;
  let drive: HeroDrive | null = null;
  let horizontalSpeed = 0;
  let forwardAccel = 0;
  let locoLocalX = 0;
  let locoLocalZ = 0;
  let hp: number = CONFIG.hp.max;
  const maxHp: number = CONFIG.hp.max;
  let alive = true;
  let downed = false;
  let iFrames = 0;
  let hitstun = 0;
  let knockVx = 0;
  let knockVz = 0;
  let lastMoveX = 0;
  let lastMoveZ = 0;
  let sinceHurt = 999;
  /** Regenerated HP not yet shown as a number. */
  let healShown = 0;
  const dash = createHeroDash();
  let berserkState: BerserkState = createBerserkState();
  let plantedAt: { x: number; z: number } | null = null;
  const jump = createHeroJump();
  const melee = createHeroMelee(() => weaponKind === 'heavy');
  const command = createHeroCommandVerb();
  const combat = createCombatAnimator(animator);
  const heroBlend = createHeroBlend(animator, clips.berserkTaunt.duration);
  /**
   * Decoupled visual root: the mesh follows the capsule through this spring. A lunge kicks it
   * backwards, so the body visibly lags and settles. The capsule, KCC and hit tests never read it.
   */
  const visualLag = new Spring3D(0, 0, 0, COMBAT_TUNING.visualRoot.omega);
  const combatPhysics = createCombatPhysics(
    controller,
    visualRoot,
    reducedMotion,
  );
  const clayRig = createClaySpringRig(barbarian, combatPhysics.spinRate);
  const combatSystem = createCombatSystem(physics);
  const combatCtx: CombatContext = { grounded: true, canStart: false };
  let vaultClip: OneShotName = 'dodgeForward';
  /** World dodge direction, captured at the press. */
  let vaultX = 0;
  let vaultZ = 1;
  let restActivity: RestActivity | null = null;
  let campStandUpLeft = 0;
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const moveDir = new THREE.Vector3();
  const desired = { x: 0, y: 0, z: 0 };

  const facing = (): { x: number; z: number } => ({
    x: Math.sin(yaw),
    z: Math.cos(yaw),
  });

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

  /** Snap to the best hostile ahead. False when none is in the cone. */
  const pickAimTarget = (
    hostiles: readonly Damageable[],
    fromYaw: number,
  ): Damageable | null => {
    const t = body.translation();
    const fx = Math.sin(fromYaw);
    const fz = Math.cos(fromYaw);
    let best: Damageable | null = null;
    let bestDot: number = CONFIG.combat.aimAssistDot;
    for (const h of hostiles) {
      if (!h.alive) continue;
      const p = h.position();
      const dx = p.x - t.x;
      const dz = p.z - t.z;
      const dist = Math.hypot(dx, dz);
      if (dist > CONFIG.combat.aimAssistRange || dist < 1e-3) continue;
      const dot = (dx * fx + dz * fz) / dist;
      if (dot >= bestDot) {
        bestDot = dot;
        best = h;
      }
    }
    return best;
  };

  const yawTo = (target: Damageable): number => {
    const t = body.translation();
    const p = target.position();
    return Math.atan2(p.x - t.x, p.z - t.z);
  };

  const applyAimAssist = (hostiles: readonly Damageable[]): boolean => {
    const best = pickAimTarget(hostiles, yaw);
    if (best) yaw = yawTo(best);
    return best !== null;
  };

  /** The body eases here during a saber windup; the strike then holds its line. */
  let swingYaw = 0;

  const swingSide = (side: MeleeCycleStep['side']): ComboSwingSide =>
    side === 'left' || side === 'right' ? side : 'center';

  const commitLink = (began: HeroMeleeLinkBegin): void => {
    combo.playLink(began.clip, {
      startAt: began.startAt,
      endAt: began.endAt,
      fadeSec: began.fadeSec,
      timeScale: began.timeScale,
      side: swingSide(began.side),
    });
  };

  const commitSwing = (
    began: HeroMeleeCommit,
    hostiles: readonly Damageable[],
    events: CombatEvents,
    /** World yaw of the held stick; an opener swings that way. */
    stickYaw: number | null,
  ): void => {
    if (began.kind === 'link') {
      commitLink(began);
      return;
    }
    swingYaw = (began.fromChain ? null : stickYaw) ?? yaw;
    const aimed = pickAimTarget(hostiles, swingYaw);
    if (aimed) {
      swingYaw = yawTo(aimed);
      // Long props report their centre, not their near face: no slide for those.
      if (!aimed.smashBounds) {
        const t = body.translation();
        const p = aimed.position();
        const gap =
          Math.hypot(p.x - t.x, p.z - t.z) -
          CONFIG.combat.strikeStandoffM -
          began.step.stepDistanceM;
        melee.closeGap(
          Math.min(CONFIG.combat.strikeGapCloseM, Math.max(0, gap)),
        );
      }
    }
    if (melee.usesCombo()) {
      combo.playBeat(began.clip, {
        timeScaleStart: began.timeScale,
        endAt: began.endAt,
        recoverAt: began.step.clipRecoverAt,
        fromChain: began.fromChain,
        fadeSec: began.fromChain
          ? CONFIG.combat.meleeCycle.combo.chainFadeSec
          : undefined,
        side: swingSide(began.step.side),
      });
    } else {
      combo.reset();
      melee.playSwing(animator, began);
    }
    events.push({
      kind: 'swing',
      source: 'mainCharacter',
      side: began.step.side,
      role: 'hero',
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

  const noteMeleeClip = (): void => {
    melee.noteClipTime(animator.fullClipTime());
  };

  /** Q guard shared by the input edge and `berserk.requestPlant`. */
  const busyForPlant = (): boolean =>
    dash.active() ||
    jump.blocksMove() ||
    melee.active() ||
    melee.continuing() ||
    command.active() ||
    combat.active() ||
    hitstun > 0;
  const distToPlanted = (): number | null => {
    if (!plantedAt) return null;
    const t = body.translation();
    return Math.hypot(t.x - plantedAt.x, t.z - plantedAt.z);
  };
  const requestPlant = (): boolean => {
    if (!canPlant(berserkState, controller.computedGrounded(), busyForPlant())) {
      return false;
    }
    berserkState = startPlant(berserkState);
    heroBlend.enterTaunt();
    const t = body.translation();
    const f = facing();
    const d = COMBAT_TUNING.berserk.plantForwardM;
    plantedAt = { x: t.x + f.x * d, z: t.z + f.z * d };
    return true;
  };
  const requestRecall = (): boolean => {
    if (!canRecall(berserkState, distToPlanted())) return false;
    berserkState = startReturn(berserkState);
    return true;
  };
  const berserkView: BerserkView = {
    get phase() {
      return berserkState.phase;
    },
    get meter() {
      return berserkState.meter;
    },
    active: () => isBerserk(berserkState),
    damageMul: () => damageMul(berserkState),
    speedMul: () => speedMul(berserkState),
    plantedAt: () => plantedAt,
    setPlantedAt(p) {
      plantedAt = p ? { x: p.x, z: p.z } : null;
    },
    requestPlant,
    requestRecall,
    devFillMeter() {
      berserkState = { ...berserkState, meter: COMBAT_TUNING.berserk.meterMax };
    },
  };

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
    set downed(v: boolean) {
      downed = v;
    },
    animator,
    combo,
    clayRig,
    locoFeel: () => loco.sample(),
    flashMaterials,
    position: () => body.translation(),
    berserk: berserkView,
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
      const speed = CONFIG.combat.mainCharacterKnockback;
      knockVx = hit.dirX * speed;
      knockVz = hit.dirZ * speed;
      const heavy = hit.damage >= CONFIG.combat.saberDamage * 0.85;
      animator.playFull(heavy ? 'hitHeavy' : 'hit', {
        fadeIn: 0.04,
        fadeOut: 0.12,
        endAt: heavy ? 0.55 : 0.45,
      });
      if (hp <= 0) {
        alive = false;
        downed = true;
        hp = 0;
        restActivity = null;
        campStandUpLeft = 0;
        animator.setActivity(null);
        dash.reset();
        jump.reset();
        loco.reset();
        melee.reset();
        combo.reset();
        command.interrupt(true);
        resetCombat();
        berserkState = createBerserkState();
        plantedAt = null;
        motion.setDashOverlay('idle');
        const deathClip = Math.random() < 0.5 ? 'death' : 'deathB';
        animator.playFull(deathClip, { hold: true, fadeIn: 0.08 });
        return { hit: true, killed: true, damage: hit.damage };
      }
      if (berserkState.phase === 'planting' || berserkState.phase === 'summoning') plantedAt = null;
      if (berserkState.phase === 'summoning') {
        // The taunt is still holding: let it go before locomotion takes the legs back.
        heroBlend.leave();
        animator.releaseFullBodyOneShot(COMBAT_TUNING.exitBlendSec);
      }
      berserkState = interruptPlant(berserkState);
      if (dash.active()) {
        dash.interrupt();
        motion.setDashOverlay('idle');
      }
      if (combat.active()) cancelCombat();
      if (jump.active()) jump.reset();
      if (melee.active()) {
        melee.reset();
        combo.reset();
        animator.releaseFullBodyOneShot(0.1);
      }
      if (command.active()) {
        command.interrupt(true);
        animator.releaseFullBodyOneShot(0.1);
      }
      // Last: the resets above rewrite the `visualRoot` pose.
      motion.impulseRecoil(hit.dirX, hit.dirZ, yaw);
      return { hit: true, killed: false, damage: hit.damage };
    },
    update(dt, input, cameraYaw, hostiles, events, frozen = false) {
      if (downed) {
        horizontalSpeed = 0;
        locoLocalX = 0;
        locoLocalZ = 0;
        if (dash.active()) {
          dash.reset();
          motion.setDashOverlay('idle');
        }
        jump.reset();
        melee.reset();
        combo.reset();
        command.reset();
        resetCombat();
        loco.reset();
        clayRig.reset();
        visualLag.snap(0, 0, 0);
        return;
      }

      {
        const stickSample = input.getMove();
        melee.noteStick(stickSample.x, stickSample.z, dt);
      }

      if (frozen) {
        noteMeleeClip();
        if (input.consumeShove() && !dash.active()) {
          if (isBerserk(berserkState)) {
            combat.press('attack');
          } else if (combat.active()) {
            if (pickSeries(combat.move(), false, false) === 'kicks') {
              combat.press('attack');
            }
          } else {
            melee.bufferPress();
          }
        }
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

      noteMeleeClip();

      // Read Q before any early return so a press during sit/stand-up is dropped, not kept stale.
      const berserkEdge = input.consumeBerserk();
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
      melee.tickIdle(dt);
      dash.tickIdle(dt);
      const berserkBefore = berserkState.phase;
      berserkState = tickBerserk(berserkState, dt);
      if (berserkBefore === 'summoning' && berserkState.phase === 'planting') {
        // The slam starts when the summon ends, so the taunt's raise comes first.
        heroBlend.leave();
        animator.playFull('chop', {
          fadeIn: 0.05,
          fadeOut: 0.12,
          timeScale: clips.chop.duration / COMBAT_TUNING.berserk.plantSec,
        });
      }
      if (berserkEdge) {
        if (berserkState.phase === 'unarmed') requestRecall();
        else requestPlant();
      }
      if (berserkBefore !== 'returning' && berserkState.phase === 'returning') {
        // The return: the reverse taunt starts, and the visual shoves away from the spirit (it sits ahead).
        if (combat.active()) cancelCombat();
        heroBlend.enterReturn();
        const f = facing();
        visualLag.velocity.x -= f.x * COMBAT_TUNING.berserk.returnShoveMps;
        visualLag.velocity.z -= f.z * COMBAT_TUNING.berserk.returnShoveMps;
      } else if (berserkBefore === 'returning' && berserkState.phase === 'armed') {
        heroBlend.leave();
        animator.releaseUpperOneShot(COMBAT_TUNING.exitBlendSec);
      }
      combat.setBerserk(isBerserk(berserkState));
      const berserkPlanting = berserkState.phase === 'planting' || berserkState.phase === 'summoning';

      // Decay knockback (walls still block via character controller).
      const knockDecay = Math.exp(-8 * dt);
      knockVx *= knockDecay;
      knockVz *= knockDecay;
      if (Math.hypot(knockVx, knockVz) < 0.05) {
        knockVx = 0;
        knockVz = 0;
      }

      if (combat.active()) {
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
          !melee.blocksDash() &&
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
              if (melee.active()) {
                if (!melee.interruptRecover()) melee.reset();
                combo.reset();
              }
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
          !melee.blocksDash() &&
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

      const stickNow = input.getMove();
      const stickYaw =
        stickNow.x * stickNow.x + stickNow.z * stickNow.z > 1e-6
          ? cameraYaw + Math.atan2(stickNow.x, stickNow.z)
          : null;
      const tryCommit = (): void => {
        if (
          dash.active() ||
          jump.blocksMove() ||
          melee.active() ||
          command.active() ||
          combat.active() ||
          hitstun > 0
        ) {
          melee.bufferPress(stickNow.x, stickNow.z);
          return;
        }
        const began = melee.tryBegin(
          weaponDurationScale,
          lastMoveX,
          lastMoveZ,
          stickNow.x,
          stickNow.z,
        );
        if (began) commitSwing(began, hostiles, events, stickYaw);
      };

      if (input.consumeShove() && !dash.active() && !berserkPlanting) {
        const series = pickSeries(
          combat.move(),
          melee.active() || melee.continuing(),
          Math.random() < 0.5,
          isBerserk(berserkState),
        );
        if (series === 'kicks') combat.press('attack');
        else if (series === 'saber') {
          if (!melee.active()) tryCommit();
          else melee.bufferPress(stickNow.x, stickNow.z);
        }
      }
      if (
        !melee.active() &&
        melee.clock.buffered() &&
        !command.active() &&
        !combat.active() &&
        hitstun <= 0
      ) {
        const began = melee.consumeBufferedBegin(
          weaponDurationScale,
          lastMoveX,
          lastMoveZ,
          stickNow.x,
          stickNow.z,
        );
        if (began) commitSwing(began, hostiles, events, stickYaw);
      }

      const meleeTick = melee.tick(dt, events);
      if (
        meleeTick.enteredActive &&
        melee.currentStep()?.weight === 'heavy' &&
        controller.computedGrounded()
      ) {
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
      if (meleeTick.hitWindow) {
        const tHit = body.translation();
        const fHit = facing();
        const landedSaber = melee.resolveHits(
          tHit,
          fHit.x,
          fHit.z,
          hostiles,
          events,
          weaponDamageScale * damageMul(berserkState),
        );
        berserkState = addHitGain(berserkState, landedSaber);
      }
      if (meleeTick.linkBegin) {
        commitLink(meleeTick.linkBegin);
      } else if (meleeTick.beatBegin) {
        commitSwing(meleeTick.beatBegin, hostiles, events, stickYaw);
      } else if (meleeTick.enteredSettle) {
        melee.startSettle();
        combo.playSettle(CONFIG.combat.meleeCycle.finisherSettleClip);
      } else if (meleeTick.ended && !melee.settling() && !melee.linking()) {
        if (melee.usesCombo()) combo.reset();
        melee.releaseClip(animator);
        if (melee.clock.buffered()) {
          const began = melee.consumeBufferedBegin(
            weaponDurationScale,
            0,
            0,
            stickNow.x,
            stickNow.z,
          );
          if (began) commitSwing(began, hostiles, events, stickYaw);
        }
      }

      if (
        melee.usesCombo() &&
        melee.active() &&
        !melee.linking() &&
        melee.clipProgress() >= CONFIG.combat.meleeCycle.combo.locoCancelAt
      ) {
        const moveNow = input.getMove();
        if (moveNow.x * moveNow.x + moveNow.z * moveNow.z > 1e-6) {
          if (melee.interruptRecover()) {
            combo.reset();
            melee.releaseClip(
              animator,
              CONFIG.combat.meleeCycle.combo.locoFadeSec,
            );
          }
        }
      }

      const dashing = dash.active();
      const dashDir = dash.dir();
      const airDashTick = loco.tickAirDash(dt);
      const airDashing = airDashTick.active;

      if (
        combat.state() === 'GROUND_COMBO' &&
        controller.computedGrounded() &&
        input.consumeJump()
      ) {
        combat.press('jump');
      }
      combatCtx.grounded = controller.computedGrounded();
      combatCtx.canStart =
        berserkState.phase !== 'returning' &&
        !dashing &&
        !airDashing &&
        !melee.active() &&
        !command.active() &&
        !jump.blocksDash() &&
        hitstun <= 0;
      const combatTick = combat.tick(dt, combatCtx, vaultClip);
      if (combatTick.ended) {
        combatPhysics.end();
        heroBlend.leave();
      }
      const hopak = combat.move();
      const hopakU = combat.progress();
      if (hopak && combatTick.began) {
        combatSystem.beginSwing();
        // A saber settle may still be driving the full-body action.
        if (combo.active()) combo.reset();
        const vaulting = hopak.state === 'VAULT';
        const fx = Math.sin(yaw);
        const fz = Math.cos(yaw);
        combatPhysics.begin(
          hopak,
          vaulting ? vaultX * fz - vaultZ * fx : 0,
          vaulting ? vaultX * fx + vaultZ * fz : 1,
        );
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
      if (hopak) {
        const at = body.translation();
        const landed = combatSystem.sweep(
          isBerserk(berserkState)
            ? berserkMove(hopak)
            : hopak,
          combat.prevProgress(),
          hopakU,
          at.x,
          at.y,
          at.z,
          yaw,
          hostiles,
          events,
        );
        berserkState = addHitGain(berserkState, landed);
        if (landed > 0 && hopak.hit?.stall) {
          combatPhysics.stall();
          verticalVelocity = combatPhysics.hoverEntryVy(verticalVelocity);
        }
      }
      const jumpPlanted = jump.blocksMove();
      const meleePlanted = melee.blocksMove();
      const commandPlanted = command.blocksMove();
      const meleeStep = meleePlanted
        ? melee.displacement(dt, facing().x, facing().z)
        : { x: 0, z: 0, speed: 0 };
      const move =
        dashing ||
        airDashing ||
        jumpPlanted ||
        meleePlanted ||
        commandPlanted ||
        berserkPlanting ||
        hitstun > 0 ||
        hopak || drive
          ? { x: 0, z: 0 }
          : input.getMove();
      const speed =
        pickHeroSpeed(
          input.sprint,
          speedScale,
          CONFIG.player.sprintSpeed,
          CONFIG.player.walkSpeed,
        ) * speedMul(berserkState);

      forward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
      right.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
      // Body faces camera (strafe/back/dodge read); hold yaw on damage beats.
      if (hopak) {
        // Aim the kick during windup only; the strike commits its line.
        if (hopak.state !== 'VAULT' && hopakU < hopak.anticipationEnd) {
          moveDir
            .set(0, 0, 0)
            .addScaledVector(forward, -stickNow.z)
            .addScaledVector(right, stickNow.x);
          const steering = moveDir.lengthSq() > 1e-6;
          if (steering || !applyAimAssist(hostiles)) {
            if (!steering) moveDir.copy(forward);
            easeYawToward(
              Math.atan2(moveDir.x, moveDir.z),
              dt,
              COMBAT_TUNING.turnRate,
            );
          }
        }
      } else if (melee.linking()) {
        applyAimAssist(hostiles);
      } else if (melee.phase() === 'windup') {
        easeYawToward(swingYaw, dt, COMBAT_TUNING.turnRate);
      } else if (!melee.locksYaw()) {
        easeYawToward(
          Math.atan2(forward.x, forward.z),
          dt,
          CONFIG.player.yawLerp,
        );
      }

      if (drive) yaw = drive.yaw;
      let hopakX = 0;
      let hopakZ = 0;
      if (hopak || airDashing || dashing || meleePlanted || commandPlanted) {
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
      } else if (!dashing && !meleePlanted && !commandPlanted) {
        moveDir.set(0, 0, 0);
        moveDir.addScaledVector(forward, -move.z);
        moveDir.addScaledVector(right, move.x);
        if (moveDir.lengthSq() > 1e-6) moveDir.normalize();
        const planar = loco.tickPlanar({
          dt,
          desiredX: moveDir.x,
          desiredZ: moveDir.z,
          maxSpeed: speed,
          sprint: input.sprint,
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
      } else if (meleePlanted) {
        horizontalSpeed = meleeStep.speed;
        locoLocalX = 0;
        locoLocalZ = meleeStep.speed > 0.05 ? 1 : 0;
        moveDir.set(facing().x, 0, facing().z);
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
        !dashing &&
        !airDashing &&
        !melee.blocksMove() &&
        !command.blocksMove() &&
        input.consumeJump()
      ) {
        loco.queueJump();
      } else if (melee.blocksMove() || command.blocksMove()) {
        input.consumeJump();
      }
      loco.tickBuffer(dt, jump.phase() === 'land');

      const grounded = controller.computedGrounded();
      const prevVy = verticalVelocity;
      motion.setJumpPlant(jump.phase() === 'plant');
      const canGroundJump =
        !dashing &&
        !airDashing &&
        !melee.active() &&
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

      if (airDashing && !airDashTick.braking) {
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
            ? rise * CONFIG.player.tactile.fallGravityMul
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
      } else if (meleePlanted) {
        desired.x = meleeStep.x + knockVx * dt;
        desired.y = verticalVelocity * dt;
        desired.z = meleeStep.z + knockVz * dt;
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
      // Impulse from a berserk swing rides on top of whatever the branch chose, then decays.
      const kick = combatPhysics.stepImpulse(dt);
      desired.x += kick.x;
      desired.z += kick.y;
      controller.computeColliderMovement(collider, desired);
      const mv = controller.computedMovement();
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
      if (
        groundedNow &&
        hopak?.slam &&
        (combatTick.strikeBegan ||
          (jump.airborne() && hopakU >= hopak.anticipationEnd))
      ) {
        pushGroundBurst(events, 'slam');
      }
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
        impactSpeed = Math.max(0, -prevVy);
        motion.impulseLand(impactSpeed);
        pushFootDust(events, 2);
        if (prevVy < -CONFIG.juice.motion.landVyMin) {
          loco.emitLand(impactSpeed, events);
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

      if (jump.phase() === 'air' && !melee.active() && !combat.active()) {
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
          !melee.active() &&
          !command.active() &&
          !hopak &&
          input.sprint &&
          horizontalSpeed > 0.5,
        stance: 'follow',
        accel: forwardAccel,
        vy: verticalVelocity,
      });
      combatPhysics.applyStunt(dt, combat.move(), hopakU, yawRate);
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
    meleePhase: () => melee.phase(),
    meleeStepId: () => melee.currentStep()?.id ?? null,
    combatState: () => combat.state(),
    combatMoveId: () => combat.moveId(),
    combatProgress: () => combat.progress(),
    strikeBlade: () => {
      const move = combat.move();
      const u = combat.progress();
      if (downed || !move?.hit) return null;
      // Berserk: the saber is planted, so no blade trail; the spirit carries the strikes.
      if (isBerserk(berserkState)) return null;
      // The limb whips in before it can connect; trail that part too.
      if (u < move.anticipationEnd * 0.6 || u > move.hit.activeWindow[1]) {
        return null;
      }
      return move.clip === 'kick' ? kickBlade : weaponBlade;
    },
    beginCommandGesture(kind, onPeak) {
      if (!alive || downed) return false;
      if (restActivity === 'sitFloorIdle' || campStandUpLeft > 0) return false;
      if (dash.active() || melee.active() || jump.active() || command.active() || combat.active()) {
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
      melee.reset();
      combo.reset();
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
      weaponBlade = cacheWeaponBlade(
        barbarian,
        await equipMainCharacterWeapon(barbarian, kind, weaponSocket),
      );
    },
    respawn(spawnPos) {
      berserkState = createBerserkState();
      plantedAt = null;
      hp = maxHp;
      healShown = 0;
      alive = true;
      downed = false;
      restActivity = null;
      campStandUpLeft = 0;
      animator.setActivity(null);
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
        melee.reset();
        combo.reset();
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
      visualLag.snap(0, 0, 0);
    },
    syncMesh() {
      const t = body.translation();
      const lag = visualLag.value;
      mesh.position.set(t.x + lag.x, t.y + lag.y, t.z + lag.z);
    },
  };

  return mainCharacter;
}
