import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import {
  COMBAT_TUNING,
  CONFIG,
  type CombatHealth,
  type HostileArchetype,
  type HostileSpawn,
} from '@peak/game-config';
import {
  createHostileDutyState,
  type HostileDutyState,
} from '../ai/hostileDuty';
import { partyInRadius, tickEnemyLeashReturn, tickEnemyPeace } from '../ai/enemyPeace';
import {
  awarenessContactM,
  pursuitContactM,
  createBrainState,
  distXZ,
  pickTarget,
  type AttackTokens,
  type EnemyBrainState,
  type PartyTarget,
} from '../ai/enemyBrain';
import { enableShadows, fitHeightFeetOnGround } from '../assets/loadGltf';
import type { CombatEvents } from '../combat/events';
import { NO_HIT, type Damageable, type HitResult, type MeleeHit } from '../combat/melee';
import { steerVelocityAroundObstacles } from '../ai/obstacleSteer';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { capsuleCenterYFromHeightfield } from '../world/landform';
import {
  createCharacterAnimator,
  lodStrideForDistance,
  type CharacterAnimator,
  type CharacterClips,
} from './characterAnimator';
import { attachCharacterVisual } from '../feel/proceduralMotion';
import { currentGroundDecals } from '../feel/groundDecals';
import { currentHordeFx } from '../feel/hordeFx';
import { HitRecoil } from '../feel/hitRecoil';
import { applyWarmRim } from '../rendering/warmRim';
import {
  attachDualHostileSwords,
  attachHostileWeapon,
  attachShield,
  cacheWeaponBlade,
  hideNamed,
  shareTintedMaterial,
  type WeaponBlade,
} from './weapon';
import {
  hostileArchetypeFromSpawn,
  loadHostileCharacterMesh,
  resolveHostileProfile,
} from './hostileArchetype';
import {
  beginHostileString,
  cancelHostileMelee,
  hostileMeleeActive,
  hostileMeleeWindupLeft,
  hostileMeleeWindupMs,
  resetHostileMelee,
  tickHostileMelee,
  type HostileMeleeHost,
} from './hostileMelee';

export type Enemy = Damageable & CombatHealth & {
  id: number;
  archetype: HostileArchetype;
  mesh: THREE.Group;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  brain: EnemyBrainState;
  duty: HostileDutyState;
  animator: CharacterAnimator;
  flashMaterials: THREE.MeshStandardMaterial[];
  horizontalSpeed: number;
  /** Striking weapon (or bare hand) that carries the windup tell. */
  tellBlade: WeaponBlade | null;
  /** Windup tell strength 0..1; 0 = not attacking. */
  readonly tell: number;
  update: (
    dt: number,
    party: readonly PartyTarget[],
    tokens: AttackTokens,
    events: CombatEvents,
    frozen?: boolean,
  ) => void;
  syncMesh: () => void;
  /** Corpse finished sink/fade — skip AI, anim, and combat lists until respawn. */
  recycled: boolean;
  /** Soft-fail: heal to full and return home (kills persist). */
  resetAliveHome: () => void;
  /** Full encounter restart. */
  respawnHome: () => void;
};

let enemyId = 0;
/** Chase retarget cadence; a cached target is still dropped the moment it dies. */
const ENEMY_RETARGET_SEC = 0.25;

const LIVE_GROUPS = groups(
  Layers.DUMMY,
  Layers.GROUND | Layers.PLAYER | Layers.DUMMY | Layers.PROP | Layers.ALLY,
);
/** Corpses tumble on the world but never block or get hit. */
const CORPSE_GROUPS = groups(Layers.DUMMY, Layers.GROUND | Layers.PROP);

function hostileBodyY(
  x: number,
  z: number,
  cfg: (typeof CONFIG)['enemy'],
): number {
  return capsuleCenterYFromHeightfield(
    x,
    z,
    cfg.capsuleHalfHeight,
    cfg.capsuleRadius,
  );
}

function targetFacingYaw(target: PartyTarget): number | null {
  const yaw = (target as { yaw?: number | (() => number) }).yaw;
  if (typeof yaw === 'function') return yaw();
  if (typeof yaw === 'number') return yaw;
  return null;
}

function approach(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(target, current + maxDelta);
  return Math.max(target, current - maxDelta);
}

export type BodyDustState = {
  airborne: boolean;
  /** Fastest fall of this flight (m/s). */
  fall: number;
  /** Metres slid since the last puff. */
  slid: number;
};

/** Dust from a launched body: 'drag' along a slide, one 'thud' per landing. */
export function stepBodyDust(
  s: BodyDustState,
  grounded: boolean,
  speed: number,
  vy: number,
  dt: number,
): { force: 'drag' | 'thud'; power: number } | null {
  const cfg = COMBAT_TUNING.juice.body;
  const power = (v: number): number =>
    Math.min(1, Math.max(cfg.minPower, v));
  if (!grounded) {
    s.airborne = true;
    s.fall = Math.max(s.fall, -vy);
    return null;
  }
  if (s.airborne) {
    const fall = s.fall;
    resetBodyDust(s);
    return fall >= cfg.thudMinSpeed
      ? { force: 'thud', power: power(fall / cfg.thudFullSpeed) }
      : null;
  }
  if (speed < cfg.dragMinSpeed) return null;
  s.slid += speed * dt;
  if (s.slid < cfg.dragStepM) return null;
  s.slid = 0;
  return { force: 'drag', power: power(speed / cfg.dragFullSpeed) };
}

function resetBodyDust(s: BodyDustState): void {
  s.airborne = false;
  s.fall = 0;
  s.slid = 0;
}

export async function createEnemy(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  home: HostileSpawn,
  clips: CharacterClips,
): Promise<Enemy> {
  const { rapier: RAPIER, world } = physics;
  const cfg = CONFIG.enemy;
  const reducedMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)',
  ).matches;
  const archetype = hostileArchetypeFromSpawn(home);
  const profile = resolveHostileProfile(home);
  const homePost = home.homePostId
    ? (home.posts ?? CONFIG.enemy.duty.posts).find((p) => p.id === home.homePostId)
    : undefined;
  const spawnX = homePost?.x ?? home.x;
  const spawnZ = homePost?.z ?? home.z;
  const y = hostileBodyY(spawnX, spawnZ, cfg);
  const capsuleHeight = cfg.capsuleHalfHeight * 2 + cfg.capsuleRadius * 2;
  const id = enemyId++;

  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawnX, y, spawnZ)
      .lockRotations()
      .setLinearDamping(1.4)
      .setAngularDamping(4)
      .setCanSleep(true),
  );
  const collider = world.createCollider(
    RAPIER.ColliderDesc.capsule(cfg.capsuleHalfHeight, cfg.capsuleRadius)
      .setMass(cfg.mass)
      .setFriction(0.7)
      .setRestitution(0.05)
      .setCollisionGroups(LIVE_GROUPS),
    body,
  );

  const template = await loadHostileCharacterMesh(profile.characterMesh);
  const visual = SkeletonUtils.clone(template);
  enableShadows(visual);
  fitHeightFeetOnGround(visual, CONFIG.world.allyHeight);
  /** Uniform scale from fitHeight — never reset to 1 (that restores raw KayKit size). */
  const visualBaseScale = visual.scale.x;
  visual.position.y -= capsuleHeight / 2;
  if (profile.characterMesh === 'knight') hideNamed(visual, 'Knight_Cape');
  // Cold slate hostile tint (shift toward blue-grey).
  const flashMaterials = shareTintedMaterial(visual);
  for (const mat of flashMaterials) {
    mat.color.setHex(0x4a5568);
    mat.color.offsetHSL(0.55, -0.05, -0.08);
  }
  applyWarmRim(flashMaterials);

  const mesh = new THREE.Group();
  const { visualRoot } = attachCharacterVisual(mesh, visual);
  const recoil = new HitRecoil();
  mesh.traverse((obj) => {
    obj.userData.skipCameraCollision = true;
  });
  scene.add(mesh);

  const sword = profile.dualWield1h
    ? await attachDualHostileSwords(visual, profile.weaponAttach)
    : await attachHostileWeapon(visual, profile.weaponAttach);
  if (profile.shieldVariant) {
    await attachShield(visual, profile.shieldVariant);
  }
  const swordMats: THREE.MeshStandardMaterial[] = [];
  if (sword) {
    sword.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const src = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (!(src instanceof THREE.MeshStandardMaterial)) return;
      const mat = src.clone();
      obj.material = mat;
      swordMats.push(mat);
    });
  }
  const hand = visual.getObjectByName('handslotr');
  const tellBlade: WeaponBlade | null =
    cacheWeaponBlade(visual, sword) ??
    (hand && {
      weapon: hand,
      tipLocal: new THREE.Vector3(),
      gripLocal: new THREE.Vector3(),
    }) ??
    null;
  const animator = createCharacterAnimator(visual, clips, {
    idleB: Math.random() < 0.5,
  });
  const brain = createBrainState(spawnX, spawnZ);
  const duty = createHostileDutyState(
    { ...home, x: spawnX, z: spawnZ },
    id,
  );

  let yaw = 0;
  let hp: number = profile.maxHp;
  let alive = true;
  let isBlocking = false;
  let horizontalSpeed = 0;
  let chaseVx = 0;
  let chaseVz = 0;
  let corpseTimer = 0;
  let recycled = false;
  const corpseFadeMats: THREE.MeshStandardMaterial[] = [...flashMaterials, ...swordMats];
  let lastTokens: AttackTokens | null = null;
  let invulnLeft = 0;
  let stallLeft = 0;
  let tell = 0;
  // The blade heats with the tell. swordMats are this enemy's own clones, so nothing leaks.
  let heatShown = 0;
  const syncHeat = (): void => {
    const k = tell * COMBAT_TUNING.telegraph.heat;
    if (k === heatShown) return;
    heatShown = k;
    for (const m of swordMats) {
      m.emissive.setHex(COMBAT_TUNING.telegraph.color);
      m.emissiveIntensity = k;
    }
  };
  /** Under a launch: physics owns the body until it lands. */
  let launched = false;
  /** Launch velocity held back until hitstop ends, which zeroes motion. */
  let launchPending = false;
  const launchVel = { x: 0, y: 0, z: 0 };
  const downRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });

  const bodyDust: BodyDustState = { airborne: false, fall: 0, slid: 0 };

  const queueLaunch = (vx: number, vy: number, vz: number): void => {
    launchVel.x = vx;
    launchVel.y = vy;
    launchVel.z = vz;
    launchPending = true;
    launched = true;
  };

  const flushLaunch = (): void => {
    if (!launchPending) return;
    launchPending = false;
    body.setLinvel(launchVel, true);
    // A juggle starts a new fall.
    bodyDust.fall = 0;
  };

  const clearLaunch = (): void => {
    launchPending = false;
    launched = false;
    stallLeft = 0;
    resetBodyDust(bodyDust);
    body.setGravityScale(1, true);
  };

  const onGround = (): boolean => {
    const t = body.translation();
    downRay.origin.x = t.x;
    downRay.origin.y = t.y;
    downRay.origin.z = t.z;
    return (
      world.castRay(
        downRay,
        capsuleHeight / 2 + 0.12,
        true,
        undefined,
        LIVE_GROUPS,
        undefined,
        body,
      ) !== null
    );
  };

  const kickUpDust = (dt: number, events: CombatEvents): void => {
    if (!launched) return;
    const v = body.linvel();
    // A settled corpse stays `launched`; skip its ray.
    if (Math.hypot(v.x, v.y, v.z) < 0.08) return;
    const speed = Math.hypot(v.x, v.z);
    const cue = stepBodyDust(bodyDust, onGround(), speed, v.y, dt);
    if (!cue) return;
    const t = body.translation();
    const inv = speed > 1e-4 ? 1 / speed : 0;
    events.push({
      kind: 'groundBurst',
      force: cue.force,
      x: t.x,
      y: t.y - capsuleHeight / 2,
      z: t.z,
      dirX: -v.x * inv,
      dirZ: -v.z * inv,
      power: cue.power,
    });
  };

  const meleeHost: HostileMeleeHost = {
    id,
    archetype,
    animator,
    brain,
    profile,
    yaw: () => yaw,
    setYaw: (next) => {
      yaw = next;
    },
    position: () => body.translation(),
    tellBlade,
  };

  const bodyYHome = (): number => hostileBodyY(brain.homeX, brain.homeZ, cfg);

  const setCorpseOpacity = (alpha: number): void => {
    for (const mat of corpseFadeMats) {
      if (alpha < 0.99) {
        mat.transparent = true;
        mat.depthWrite = false;
      }
      mat.opacity = alpha;
    }
  };

  const resetCorpseVisuals = (): void => {
    for (const mat of corpseFadeMats) {
      mat.transparent = false;
      mat.opacity = 1;
      mat.depthWrite = true;
    }
    visual.scale.setScalar(visualBaseScale);
  };

  const releaseToken = (): void => {
    lastTokens?.release(id);
  };

  const setBlocking = (on: boolean): void => {
    if (isBlocking === on) return;
    isBlocking = on;
    if (on) animator.setBrace(true);
    else animator.setBrace(false);
  };

  const faceToward = (tx: number, tz: number, dt: number): void => {
    const t = body.translation();
    const target = Math.atan2(tx - t.x, tz - t.z);
    let delta = target - yaw;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    yaw += delta * Math.min(1, 10 * dt);
  };

  const setLinvelXZ = (vx: number, vz: number): void => {
    const v = body.linvel();
    body.setLinvel({ x: vx, y: v.y, z: vz }, true);
  };

  const enemyCapsule = {
    halfHeight: cfg.capsuleHalfHeight,
    radius: cfg.capsuleRadius,
  };
  const enemyWhiskers = {
    angleDeg: cfg.steerWhiskerAngleDeg,
    length: cfg.steerWhiskerLength,
  };

  /** Chase / home locomotion — deflect around GROUND/PROP before applying vel. */
  const setLinvelSteered = (vx: number, vz: number, lookAhead = 0): void => {
    if (Math.hypot(vx, vz) < 0.05) {
      setLinvelXZ(vx, vz);
      return;
    }
    const steered = steerVelocityAroundObstacles(
      RAPIER,
      world,
      { body, collider },
      Layers.DUMMY,
      enemyCapsule,
      enemyWhiskers,
      vx,
      vz,
      lookAhead,
    );
    setLinvelXZ(steered.vx, steered.vz);
  };

  const rampChase = (
    desiredVx: number,
    desiredVz: number,
    dt: number,
    lookAhead = 0,
  ): void => {
    const desiredSp = Math.hypot(desiredVx, desiredVz);
    const curSp = Math.hypot(chaseVx, chaseVz);
    const rate = desiredSp + 1e-4 < curSp ? cfg.brake : cfg.accel;
    const nextSp = approach(curSp, desiredSp, rate * Math.max(dt, 1e-4));
    if (desiredSp < 0.05) {
      if (curSp < 0.05) {
        chaseVx = 0;
        chaseVz = 0;
      } else {
        const s = nextSp / curSp;
        chaseVx *= s;
        chaseVz *= s;
      }
    } else {
      chaseVx = (desiredVx / desiredSp) * nextSp;
      chaseVz = (desiredVz / desiredSp) * nextSp;
    }
    setLinvelSteered(chaseVx, chaseVz, lookAhead);
    horizontalSpeed = Math.hypot(chaseVx, chaseVz);
  };

  const brakeChase = (dt: number): void => {
    rampChase(0, 0, dt);
  };

  /** Desired chase with no progress → side-slide then abandon to home. */
  const ENEMY_STUCK_DESIRED = 0.4;
  const ENEMY_STUCK_SPEED = 0.12;
  const ENEMY_STUCK_SLIDE_SEC = 0.55;
  const ENEMY_STUCK_HOME_SEC = 1.15;
  let stuckSec = 0;
  let hopCd = 0;
  let chaseTarget: PartyTarget | null = null;
  // Where the hero was last seen while engaged; a guard that loses them searches here before giving up.
  let lastSeen: { x: number; z: number } | null = null;
  // Seconds left before this attacker may claim a token again after its last string (pressure rotates).
  let restLeft = 0;
  // Animation LOD by distance to the nearest party member; re-measured on a slow, id-staggered timer.
  let lodLeft = ((id * 0.337) % 1) * ENEMY_RETARGET_SEC;
  // Phase-staggered by id so enemies do not all rescan the same frame.
  let retargetLeft = ((id * 0.618) % 1) * ENEMY_RETARGET_SEC;
  let stuckPrevX = spawnX;
  let stuckPrevZ = spawnZ;
  let stuckSlideSide = 1;

  const noteChaseProgress = (dt: number, desiredSpeed: number): 'ok' | 'slide' | 'home' => {
    const cur = body.translation();
    const moved =
      Math.hypot(cur.x - stuckPrevX, cur.z - stuckPrevZ) / Math.max(dt, 1e-4);
    stuckPrevX = cur.x;
    stuckPrevZ = cur.z;
    if (desiredSpeed > ENEMY_STUCK_DESIRED && moved < ENEMY_STUCK_SPEED) {
      stuckSec += dt;
    } else {
      stuckSec = 0;
    }
    if (stuckSec >= ENEMY_STUCK_HOME_SEC) {
      stuckSec = 0;
      stuckSlideSide *= -1;
      return 'home';
    }
    if (stuckSec >= ENEMY_STUCK_SLIDE_SEC) return 'slide';
    return 'ok';
  };

  /** Token-less ring slot: the pack spreads around the target, raiders go behind, guards to the flanks. */
  const flankSlot = (
    target: PartyTarget,
    tx: number,
    tz: number,
    fromX: number,
    fromZ: number,
    tokens: AttackTokens,
  ): { x: number; z: number } => {
    const facing = targetFacingYaw(target) ?? Math.atan2(fromX - tx, fromZ - tz);
    const side = id % 2 === 0 ? 1 : -1;
    const rel = tokens.flankBearing(id, target, side * (profile.flankBearingDeg * Math.PI) / 180);
    const yaw = facing + rel;
    return {
      x: tx + Math.sin(yaw) * cfg.ringRadius,
      z: tz + Math.cos(yaw) * cfg.ringRadius,
    };
  };

  const beginString = (
    focus: PartyTarget,
    tokens: AttackTokens,
    events: CombatEvents,
  ): boolean => {
    if (!tokens.tryClaim(id, focus)) return false;
    setBlocking(false);
    chaseVx = 0;
    chaseVz = 0;
    if (!beginHostileString(meleeHost, focus, events)) {
      tokens.release(id);
      return false;
    }
    return true;
  };

  /** Visual only: the red lunge streak is on while this hostile's strike steps forward. */
  let lunging = false;
  const endLunge = (): void => {
    if (!lunging) return;
    lunging = false;
    currentHordeFx()?.lunge(id, 0, 0, 0, 0, 0, false);
  };

  const killEnemy = (hit: MeleeHit): void => {
    alive = false;
    recycled = false;
    hp = 0;
    brain.phase = 'dead';
    brain.timer = 0;
    brain.focus = null;
    corpseTimer = cfg.corpseDespawnSec;
    cancelHostileMelee(meleeHost);
    releaseToken();
    tell = 0;
    setBlocking(false);
    collider.setCollisionGroups(CORPSE_GROUPS);
    stallLeft = 0;
    body.setGravityScale(1, true);
    const fling = COMBAT_TUNING.death;
    const deathPos = body.translation();
    currentGroundDecals()?.spawn(deathPos.x, deathPos.z);
    endLunge();
    currentHordeFx()?.death(deathPos.x, deathPos.y - capsuleHeight / 2, deathPos.z, hit.dirX, hit.dirZ);
    queueLaunch(
      hit.dirX * fling.knockback,
      Math.max(fling.launchVy, hit.reaction?.launchVy ?? 0),
      hit.dirZ * fling.knockback,
    );
    // Two shipped death clips, split by id so a pile of corpses does not fall the same way.
    animator.playFull(id % 2 === 0 ? 'deathB' : 'death', { hold: true, fadeIn: 0.1 });
  };

  const enemy: Enemy = {
    id,
    archetype,
    team: 'hostile',
    mesh,
    body,
    collider,
    yaw: 0,
    get hp() {
      return hp;
    },
    set hp(v) {
      hp = v;
    },
    maxHp: profile.maxHp,
    get alive() {
      return alive;
    },
    set alive(v) {
      alive = v;
    },
    brain,
    duty,
    animator,
    flashMaterials,
    horizontalSpeed: 0,
    tellBlade,
    get tell() {
      return tell;
    },
    get isDead() {
      return !alive;
    },
    get hitstunTimer() {
      return brain.phase === 'stagger' ? brain.timer : 0;
    },
    get invulnerableTimer() {
      return invulnLeft;
    },
    get recycled() {
      return recycled;
    },
    position: () => body.translation(),
    shove(dirX: number, dirZ: number, impulse: number): void {
      if (!alive) return;
      body.wakeUp();
      body.applyImpulse({ x: dirX * impulse, y: impulse * 0.2, z: dirZ * impulse }, true);
    },
    takeHit(hit: MeleeHit): HitResult {
      if (!alive || hit.damage <= 0 || invulnLeft > 0) return NO_HIT;
      brain.engagedSec = CONFIG.enemy.pursuit.lostSec;
      const reaction = hit.reaction;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      // The blow travels against the guard's facing when it lands in front.
      const frontal = -(hit.dirX * fx + hit.dirZ * fz);
      const counter = brain.phase === 'windup';
      const inString = hostileMeleeActive(meleeHost);
      const chipBlock =
        isBlocking &&
        profile.canBlock &&
        !hit.stagger &&
        !inString &&
        brain.phase !== 'windup' &&
        frontal >= profile.guardBlockDot;
      let damage = hit.damage;
      if (chipBlock) damage *= profile.guardDamageScale;
      hp = Math.max(0, hp - damage);
      if (!reducedMotion) {
        recoil.kick(hit.dirX, hit.dirZ, yaw, chipBlock ? 0.5 : 1);
        // Hitstop skips `update`, so show the jolt on the frozen frame too.
        recoil.apply(visualRoot);
      }
      body.wakeUp();
      body.applyImpulse(
        {
          x: hit.dirX * hit.impulse * (chipBlock ? 0.35 : 1),
          y: hit.impulse * 0.2 * (chipBlock ? 0.35 : 1),
          z: hit.dirZ * hit.impulse * (chipBlock ? 0.35 : 1),
        },
        true,
      );
      if (reaction) {
        queueLaunch(
          hit.dirX * reaction.knockback,
          reaction.launchVy || body.linvel().y,
          hit.dirZ * reaction.knockback,
        );
        stallLeft = reaction.stall ? COMBAT_TUNING.hoverStallSec : 0;
      }
      if (hit.stagger || brain.phase === 'windup') {
        setBlocking(false);
        cancelHostileMelee(meleeHost);
        endLunge();
        releaseToken();
        tell = 0;
        brain.phase = 'stagger';
        brain.timer = reaction?.hitstunSec ?? cfg.staggerMs / 1000;
        brain.focus = null;
        brain.strikeDone = false;
        if (reaction && (reaction.launchVy > 0 || !onGround())) {
          // Reel until touchdown instead of idling in mid-air.
          animator.playFull('hitHeavy', { fadeIn: 0.04, hold: true });
        } else {
          animator.playFull('hit', { fadeIn: 0.04, fadeOut: 0.1, endAt: 0.4 });
        }
      } else if (chipBlock) {
        animator.playUpper('blockHit', {
          fadeIn: 0.03,
          fadeOut: 0.1,
          endAt: 0.35,
        });
      } else if (inString) {
        // Keep the committed string; stagger already handled above.
      } else if (
        brain.phase === 'duty' ||
        brain.phase === 'alert' ||
        brain.phase === 'chase'
      ) {
        setBlocking(false);
        if (brain.phase === 'duty' || brain.phase === 'alert') {
          brain.phase = 'alert';
          brain.timer = CONFIG.enemy.duty.alertLingerSec;
        } else {
          brain.phase = 'chase';
        }
        animator.playUpper('hit', {
          fadeIn: 0.04,
          fadeOut: 0.08,
          endAt: 0.35,
        });
      } else if (brain.phase === 'recover') {
        animator.playUpper('hit', {
          fadeIn: 0.04,
          fadeOut: 0.08,
          endAt: 0.35,
        });
      }
      if (hp <= 0) {
        killEnemy(hit);
        return { hit: true, killed: true, damage, blocked: chipBlock, counter };
      }
      return { hit: true, killed: false, damage, blocked: chipBlock, counter };
    },
    update(dt, party, tokens, events, frozen = false) {
      lastTokens = tokens;
      if (frozen) {
        const v = body.linvel();
        // Hitstop can start a tick after the launch: hold it for the thaw.
        if (launched && !launchPending) queueLaunch(v.x, v.y, v.z);
        body.setLinvel({ x: 0, y: launched ? 0 : v.y, z: 0 }, true);
        horizontalSpeed = 0;
        return;
      }
      recoil.update(dt);
      recoil.apply(visualRoot);
      invulnLeft = Math.max(0, invulnLeft - dt);
      lodLeft -= dt;
      if (lodLeft <= 0) {
        lodLeft = ENEMY_RETARGET_SEC;
        const here = body.translation();
        let near = Infinity;
        for (const p of party) {
          const q = p.position();
          near = Math.min(near, Math.hypot(q.x - here.x, q.z - here.z));
        }
        animator.setLodStride(lodStrideForDistance(near));
      }
      if (brain.phase === 'dead') {
        horizontalSpeed = 0;
        if (recycled) return;
        flushLaunch();
        kickUpDust(dt, events);
        corpseTimer -= dt;
        const t = body.translation();
        const sinkStart = cfg.corpseDespawnSec - cfg.corpseSinkStartSec;
        const age = cfg.corpseDespawnSec - corpseTimer;
        if (age >= sinkStart) {
          const sinkU = Math.min(
            1,
            (age - sinkStart) / Math.max(0.05, cfg.corpseSinkStartSec),
          );
          mesh.position.set(t.x, t.y - sinkU * 0.45, t.z);
          setCorpseOpacity(1 - sinkU * 0.92);
          const v = body.linvel();
          if (Math.hypot(v.x, v.z) > 0.15) {
            body.setLinvel({ x: v.x * 0.88, y: v.y, z: v.z * 0.88 }, true);
          }
        } else {
          mesh.position.set(t.x, t.y, t.z);
        }
        const vel = body.linvel();
        const speed = Math.hypot(vel.x, vel.y, vel.z);
        if (age > 0.35 && speed < 0.08) body.sleep();
        if (corpseTimer <= 0) {
          recycled = true;
          mesh.visible = false;
          collider.setEnabled(false);
          body.sleep();
        }
        return;
      }

      const t = body.translation();
      const homeDist = distXZ(t.x, t.z, brain.homeX, brain.homeZ);
      restLeft = Math.max(0, restLeft - dt);
      brain.engagedSec = partyInRadius(t.x, t.z, party, awarenessContactM())
        ? CONFIG.enemy.pursuit.lostSec
        : Math.max(0, brain.engagedSec - dt);

      if (brain.phase === 'stagger') {
        setBlocking(false);
        endLunge();
        flushLaunch();
        kickUpDust(dt, events);
        if (!launched) setLinvelXZ(0, 0);
        body.setGravityScale(
          stallLeft > 0 ? COMBAT_TUNING.hoverGravityMul : 1,
          true,
        );
        stallLeft = Math.max(0, stallLeft - dt);
        chaseVx = 0;
        chaseVz = 0;
        horizontalSpeed = 0;
        brain.timer = Math.max(0, brain.timer - dt);
        if (brain.timer <= 0 && (!launched || onGround())) {
          clearLaunch();
          animator.releaseFullBodyOneShot(0.12);
          brain.phase = 'chase';
        }
        return;
      }

      if (hostileMeleeActive(meleeHost)) {
        setBlocking(false);
        const tick = tickHostileMelee(meleeHost, dt, events);
        if (brain.phase === 'windup') {
          const windupMs = hostileMeleeWindupMs(meleeHost);
          const u = 1 - (hostileMeleeWindupLeft(meleeHost) * 1000) / windupMs;
          const cfgTell = COMBAT_TUNING.telegraph;
          tell = THREE.MathUtils.smoothstep(
            u,
            cfgTell.glintFrom,
            cfgTell.pauseAt,
          );
        } else {
          tell = 0;
        }
        if (tick.stepM > 0 && dt > 1e-4) {
          const fx = Math.sin(yaw);
          const fz = Math.cos(yaw);
          if (!lunging && CONFIG.visualHorde.lungeDustPower > 0) {
            // Visual only: one dust fan at the feet as the lunge starts, flung back from the step.
            events.push({
              kind: 'groundBurst',
              force: 'sprint',
              x: t.x,
              y: t.y - capsuleHeight / 2,
              z: t.z,
              dirX: -fx,
              dirZ: -fz,
              power: CONFIG.visualHorde.lungeDustPower,
            });
          }
          lunging = true;
          currentHordeFx()?.lunge(id, t.x, t.y - capsuleHeight / 2, t.z, fx, fz, true);
          chaseVx = (fx * tick.stepM) / dt;
          chaseVz = (fz * tick.stepM) / dt;
          setLinvelXZ(chaseVx, chaseVz);
          horizontalSpeed = Math.hypot(chaseVx, chaseVz);
        } else {
          endLunge();
          chaseVx = 0;
          chaseVz = 0;
          setLinvelXZ(0, 0);
          horizontalSpeed = 0;
        }
        if (tick.ended) {
          tokens.release(id);
          tell = 0;
          brain.phase = 'chase';
          const focus = pickTarget(t.x, t.z, party, pursuitContactM());
          if (focus) {
            const p = focus.position();
            const dist = distXZ(t.x, t.z, p.x, p.z);
            if (dist <= cfg.attackRange * 0.95) restLeft = cfg.stringRestSec;
          }
        }
        return;
      }

      endLunge();
      const peaceDeps = {
        dt,
        x: t.x,
        z: t.z,
        brain,
        duty,
        ownerId: id,
        profile,
        animator,
        party,
        tokens,
        setLinvelSteered,
        setLinvelXZ,
        faceToward,
        setBlocking,
        horizontalSpeedOut: { value: horizontalSpeed },
        emitHostileAlert: () => {
          const p = body.translation();
          events.push({
            kind: 'hostileAlert',
            hostileArchetype: archetype,
            x: p.x,
            y: p.y,
            z: p.z,
          });
        },
      };

      const leash = cfg.leashRadius + (brain.engagedSec > 0 ? cfg.pursuit.extraRadiusM : 0);
      if (homeDist > leash) {
        cancelHostileMelee(meleeHost);
        tickEnemyLeashReturn(peaceDeps);
        chaseVx = 0;
        chaseVz = 0;
        horizontalSpeed = peaceDeps.horizontalSpeedOut.value;
        return;
      }

      if (tickEnemyPeace(peaceDeps)) {
        chaseVx = 0;
        chaseVz = 0;
        horizontalSpeed = peaceDeps.horizontalSpeedOut.value;
        return;
      }

      retargetLeft -= dt;
      if (retargetLeft <= 0 || (chaseTarget && !chaseTarget.alive)) {
        chaseTarget = pickTarget(t.x, t.z, party, pursuitContactM());
        retargetLeft = ENEMY_RETARGET_SEC;
      }
      const target = chaseTarget;
      if (!target) {
        tokens.release(id);
        if (brain.engagedSec > 0 && lastSeen) {
          const sx = lastSeen.x - t.x;
          const sz = lastSeen.z - t.z;
          const sd = Math.hypot(sx, sz);
          if (sd > 1) {
            faceToward(lastSeen.x, lastSeen.z, dt);
            const sp = profile.moveSpeed * 0.8;
            rampChase((sx / sd) * sp, (sz / sd) * sp, dt, sd);
            return;
          }
        }
        // Lost for good, or searched the spot: stand and look.
        lastSeen = null;
        brakeChase(dt);
        return;
      }
      lastSeen = { x: target.position().x, z: target.position().z };

      brain.phase = 'chase';
      const p = target.position();
      const dist = distXZ(t.x, t.z, p.x, p.z);
      faceToward(p.x, p.z, dt);

      // An open hero (knocked down or in a move's recovery) is a window: the pack strikes from further out.
      const reach =
        cfg.attackRange *
        0.95 *
        (target.knockedDown ? cfg.knockdownReachMult : target.openToStrike ? cfg.openReachMult : 1);
      if (dist <= reach) {
        stuckSec = 0;
        if (restLeft <= 0 && beginString(target, tokens, events)) {
          setLinvelXZ(0, 0);
          horizontalSpeed = 0;
        } else {
          // No token — circle / flank at ring distance.
          const slot = flankSlot(target, p.x, p.z, t.x, t.z, tokens);
          const dx = slot.x - t.x;
          const dz = slot.z - t.z;
          const slotDist = Math.hypot(dx, dz);
          const radialX = p.x - t.x;
          const radialZ = p.z - t.z;
          const radialLen = Math.hypot(radialX, radialZ) || 1;
          const tx = -radialZ / radialLen;
          const tz = radialX / radialLen;
          const side = id % 2 === 0 ? 1 : -1;
          const circle = profile.moveSpeed * 0.62;
          let desiredX = tx * circle * side;
          let desiredZ = tz * circle * side;
          if (slotDist > 0.35) {
            desiredX += (dx / slotDist) * profile.moveSpeed * 0.7;
            desiredZ += (dz / slotDist) * profile.moveSpeed * 0.7;
          }
          // A badly hurt hostile without a token hangs back, so the pack presses the healthy and you must chase the wounded.
          const hurt = hp / profile.maxHp < cfg.hurtHpFrac;
          const ring = hurt ? cfg.ringRadius * cfg.hurtRingMult : cfg.ringRadius;
          const err = dist - ring;
          desiredX += (radialX / radialLen) * THREE.MathUtils.clamp(err * 2.4, -profile.moveSpeed, profile.moveSpeed);
          desiredZ += (radialZ / radialLen) * THREE.MathUtils.clamp(err * 2.4, -profile.moveSpeed, profile.moveSpeed);
          const mag = Math.hypot(desiredX, desiredZ) || 1;
          const cap = profile.moveSpeed;
          if (mag > cap) {
            desiredX = (desiredX / mag) * cap;
            desiredZ = (desiredZ / mag) * cap;
          }
          rampChase(desiredX, desiredZ, dt, Math.abs(err) + 0.5);
          setBlocking(profile.canBlock);
        }
        return;
      }

      setBlocking(false);

      const dx = p.x - t.x;
      const dz = p.z - t.z;
      const len = Math.hypot(dx, dz) || 1;
      const stuck = noteChaseProgress(dt, profile.moveSpeed);
      if (stuck === 'home') {
        tokens.release(id);
        brain.focus = null;
        brain.phase = 'duty';
        tickEnemyLeashReturn(peaceDeps);
        chaseVx = 0;
        chaseVz = 0;
        horizontalSpeed = peaceDeps.horizontalSpeedOut.value;
        return;
      }
      if (stuck === 'slide') {
        hopCd = Math.max(0, hopCd - dt);
        const px = (-dz / len) * stuckSlideSide;
        const pz = (dx / len) * stuckSlideSide;
        rampChase(px * profile.moveSpeed, pz * profile.moveSpeed, dt, 2.5);
        if (hopCd <= 0) {
          const v = body.linvel();
          if (Math.abs(v.y) < 0.4) {
            body.setLinvel(
              { x: v.x, y: CONFIG.party.npcHopVelocity * 0.85, z: v.z },
              true,
            );
            hopCd = CONFIG.party.npcHopCdSec;
          }
        }
        setBlocking(false);
        return;
      }
      rampChase(
        (dx / len) * profile.moveSpeed,
        (dz / len) * profile.moveSpeed,
        dt,
        dist,
      );
    },
    syncMesh() {
      syncHeat();
      if (recycled || (!alive && !mesh.visible)) return;
      const t = body.translation();
      if (alive) {
        mesh.position.set(t.x, t.y, t.z);
      }
      mesh.rotation.y = yaw;
      enemy.yaw = yaw;
      enemy.horizontalSpeed = horizontalSpeed;
    },
    resetAliveHome() {
      if (!alive) return;
      hp = profile.maxHp;
      clearLaunch();
      cancelHostileMelee(meleeHost);
      tell = 0;
      setBlocking(false);
      releaseToken();
      brain.phase = 'duty';
      brain.timer = 0;
      brain.focus = null;
      brain.engagedSec = 0;
      restLeft = 0;
      lastSeen = null;
      endLunge();
      stuckSec = 0;
      stuckPrevX = brain.homeX;
      stuckPrevZ = brain.homeZ;
      chaseVx = 0;
      chaseVz = 0;
      const homeY = bodyYHome();
      body.setTranslation({ x: brain.homeX, y: homeY, z: brain.homeZ }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      yaw = 0;
      animator.stopOneShots();
      resetHostileMelee(meleeHost);
      mesh.visible = true;
      collider.setEnabled(true);
    },
    respawnHome() {
      alive = true;
      recycled = false;
      hp = profile.maxHp;
      corpseTimer = 0;
      resetCorpseVisuals();
      clearLaunch();
      collider.setCollisionGroups(LIVE_GROUPS);
      endLunge();
      invulnLeft = COMBAT_TUNING.enemyRespawnInvulnSec;
      cancelHostileMelee(meleeHost);
      tell = 0;
      setBlocking(false);
      releaseToken();
      brain.phase = 'duty';
      brain.timer = 0;
      brain.focus = null;
      brain.engagedSec = 0;
      restLeft = 0;
      lastSeen = null;
      chaseVx = 0;
      chaseVz = 0;
      body.wakeUp();
      const homeY = bodyYHome();
      body.setTranslation({ x: brain.homeX, y: homeY, z: brain.homeZ }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      collider.setEnabled(true);
      yaw = 0;
      animator.stopOneShots();
      resetHostileMelee(meleeHost);
      mesh.visible = true;
      mesh.position.set(brain.homeX, homeY, brain.homeZ);
      visual.scale.setScalar(visualBaseScale);
    },
  };

  return enemy;
}

export async function createEnemiesAt(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  clips: CharacterClips,
  homes: readonly HostileSpawn[],
): Promise<Enemy[]> {
  const list: Enemy[] = [];
  for (const home of homes) {
    list.push(await createEnemy(physics, scene, home, clips));
  }
  return list;
}

export async function createEnemies(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  clips: CharacterClips,
): Promise<Enemy[]> {
  return createEnemiesAt(physics, scene, clips, CONFIG.encounter.hostiles);
}
