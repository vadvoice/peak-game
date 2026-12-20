import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { CONFIG, type HostileArchetype, type HostileSpawn } from '@peak/game-config';
import {
  createHostileDutyState,
  type HostileDutyState,
} from '../ai/hostileDuty';
import {
  tickEnemyLeashReturn,
  tickEnemyPeace,
  wakeHostileToAlert,
} from '../ai/enemyPeace';
import {
  createBrainState,
  distXZ,
  pickTarget,
  type AttackTokens,
  type EnemyBrainState,
  type PartyTarget,
} from '../ai/enemyBrain';
import { enableShadows, fitHeightFeetOnGround } from '../assets/loadGltf';
import type { CombatEvents } from '../combat/events';
import {
  emitMeleeOutcome,
  NO_HIT,
  sweepCone,
  type Damageable,
  type HitResult,
  type MeleeHit,
} from '../combat/melee';
import { steerVelocityAroundObstacles } from '../ai/obstacleSteer';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import { capsuleCenterYFromHeightfield } from '../world/landform';
import {
  createCharacterAnimator,
  type CharacterAnimator,
  type CharacterClips,
} from './characterAnimator';
import {
  attachDualHostileSwords,
  attachHostileWeapon,
  attachShield,
  hideNamed,
  shareTintedMaterial,
} from './weapon';
import {
  hostileArchetypeFromSpawn,
  loadHostileCharacterMesh,
  resolveHostileProfile,
} from './hostileArchetype';

export type Enemy = Damageable & {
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
  /** Single ground ring: hostile read + HP remainder (arc angle). */
  lifeRing: THREE.Mesh;
  /** Ground sector telegraph during windup. */
  telegraph: THREE.Mesh;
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

const LIFE_RING_COLOR = new THREE.Color(0xb3261e);
const TELEGRAPH_COLOR = new THREE.Color(0xff3a2a);

function windupClipTimeScale(
  cfg: (typeof CONFIG)['enemy'],
  windupMs: number,
): number {
  const ac = cfg.attackClip;
  const override = (ac as { clipTimeScale?: number }).clipTimeScale;
  if (override !== undefined && override > 0) return override;
  return (ac.clipStrikeAt - ac.clipStartAt) / (windupMs / 1000);
}

function makeLifeRing(): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(0.48, 0.59, 24, 1, -Math.PI / 2, Math.PI * 2),
    new THREE.MeshBasicMaterial({
      color: LIFE_RING_COLOR,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.042;
  mesh.renderOrder = 8;
  mesh.raycast = () => {};
  mesh.userData.skipCameraCollision = true;
  return mesh;
}

function setLifeRing(
  mesh: THREE.Mesh,
  hp: number,
  maxHp: number,
  aliveUnit: boolean,
): void {
  if (!aliveUnit) {
    mesh.visible = false;
    return;
  }
  const ratio = maxHp > 0 ? THREE.MathUtils.clamp(hp / maxHp, 0, 1) : 0;
  mesh.visible = true;
  const mat = mesh.material as THREE.MeshBasicMaterial;
  mat.opacity = ratio >= 0.999 ? 0.52 : 0.88;
  mesh.geometry.dispose();
  mesh.geometry = new THREE.RingGeometry(
    0.48,
    0.59,
    24,
    1,
    -Math.PI / 2,
    Math.PI * 2 * ratio,
  );
}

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

function makeTelegraphSector(range: number, coneDot: number): THREE.Mesh {
  // coneDot = cos(halfAngle) → halfAngle
  const half = Math.acos(THREE.MathUtils.clamp(coneDot, -1, 1));
  const geo = new THREE.CircleGeometry(range, 16, -half, half * 2);
  const mat = new THREE.MeshBasicMaterial({
    color: TELEGRAPH_COLOR,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.05;
  mesh.visible = false;
  mesh.renderOrder = 9;
  mesh.raycast = () => {};
  mesh.userData.skipCameraCollision = true;
  return mesh;
}

export async function createEnemy(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  home: HostileSpawn,
  clips: CharacterClips,
): Promise<Enemy> {
  const { rapier: RAPIER, world } = physics;
  const cfg = CONFIG.enemy;
  const archetype = hostileArchetypeFromSpawn(home);
  const profile = resolveHostileProfile(home);
  const homePost = home.homePostId
    ? CONFIG.enemy.duty.posts.find((p) => p.id === home.homePostId)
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
      .setCollisionGroups(
        groups(
          Layers.DUMMY,
          Layers.GROUND |
            Layers.PLAYER |
            Layers.DUMMY |
            Layers.PROP |
            Layers.ALLY,
        ),
      ),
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

  const mesh = new THREE.Group();
  mesh.add(visual);
  const lifeRing = makeLifeRing();
  mesh.add(lifeRing);
  const telegraph = makeTelegraphSector(cfg.attackRange, cfg.attackConeDot);
  mesh.add(telegraph);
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
      mat.emissive = mat.emissive?.clone?.() ?? new THREE.Color(0x000000);
      obj.material = mat;
      swordMats.push(mat);
    });
  }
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
  let corpseTimer = 0;
  let recycled = false;
  const corpseFadeMats: THREE.MeshStandardMaterial[] = [...flashMaterials, ...swordMats];
  const hitScratch: Damageable[] = [];
  let recoverAnimStarted = false;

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

  const setSwordGlint = (amount: number): void => {
    for (const mat of swordMats) {
      if (amount <= 0) {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      } else {
        mat.emissive.setHex(0xfff2c0);
        mat.emissiveIntensity = 0.4 + amount * 2.2;
      }
    }
  };

  const setTelegraph = (active: boolean, progress: number): void => {
    telegraph.visible = active;
    const mat = telegraph.material as THREE.MeshBasicMaterial;
    mat.opacity = active ? 0.15 + progress * 0.55 : 0;
    for (const matFlash of flashMaterials) {
      if (active) {
        matFlash.emissive.setHex(0xff2200);
        matFlash.emissiveIntensity = 0.3 + progress * 1.1;
      }
    }
  };

  const clearTelegraph = (): void => {
    setTelegraph(false, 0);
    setSwordGlint(0);
    for (const mat of flashMaterials) {
      mat.emissive.setHex(0x000000);
      mat.emissiveIntensity = 0;
    }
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

  /** Desired chase with no progress → side-slide then abandon to home. */
  const ENEMY_STUCK_DESIRED = 0.4;
  const ENEMY_STUCK_SPEED = 0.12;
  const ENEMY_STUCK_SLIDE_SEC = 0.55;
  const ENEMY_STUCK_HOME_SEC = 1.15;
  let stuckSec = 0;
  let hopCd = 0;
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

  const beginWindup = (
    focus: PartyTarget,
    tokens: AttackTokens,
    events: CombatEvents,
  ): boolean => {
    if (!tokens.tryClaim(id, focus)) return false;
    setBlocking(false);
    brain.phase = 'windup';
    brain.timer = profile.windupMs / 1000;
    brain.focus = focus;
    brain.strikeDone = false;
    recoverAnimStarted = false;
    const ac = cfg.attackClip;
    animator.playUpper(profile.attackClip, {
      startAt: ac.clipStartAt,
      timeScale: windupClipTimeScale(cfg, profile.windupMs),
      fadeIn: 0.08,
      fadeOut: 0.12,
      endAt: ac.clipEndAt + 4,
    });
    const t = body.translation();
    events.push({
      kind: 'windup',
      source: 'enemy',
      hostileArchetype: archetype,
      x: t.x,
      y: t.y,
      z: t.z,
    });
    return true;
  };

  const resolveStrike = (events: CombatEvents): void => {
    const t = body.translation();
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const party = brain.focus ? [brain.focus] : [];
    hitScratch.length = 0;
    sweepCone(
      {
        x: t.x,
        y: t.y,
        z: t.z,
        facingX: fx,
        facingZ: fz,
        range: cfg.attackRange,
        coneDot: cfg.attackConeDot,
        maxDy: CONFIG.combat.meleeMaxDy,
      },
      party,
      hitScratch,
    );
    for (const target of hitScratch) {
      const result = target.takeHit({
        damage: profile.attackDamage,
        dirX: fx,
        dirZ: fz,
        impulse: 8,
        stagger: false,
      });
      if (!result.hit) continue;
      const p = target.position();
      emitMeleeOutcome(events, 'enemy', target, p, fx, fz, result, false);
      if ((target as PartyTarget).isMainCharacter) {
        events.push({
          kind: 'mainCharacterHurt',
          damage: profile.attackDamage,
          dirX: fx,
          dirZ: fz,
        });
        if (result.killed) events.push({ kind: 'mainCharacterDown' });
      }
    }
  };

  const killEnemy = (): void => {
    alive = false;
    recycled = false;
    hp = 0;
    brain.phase = 'dead';
    brain.timer = 0;
    brain.focus = null;
    corpseTimer = cfg.corpseDespawnSec;
    clearTelegraph();
    setBlocking(false);
    setLifeRing(lifeRing, 0, profile.maxHp, false);
    collider.setEnabled(false);
    body.wakeUp();
    animator.playFull('death', { hold: true, fadeIn: 0.1 });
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
    lifeRing,
    telegraph,
    get recycled() {
      return recycled;
    },
    position: () => body.translation(),
    takeHit(hit: MeleeHit): HitResult {
      if (!alive || hit.damage <= 0) return NO_HIT;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const frontal = hit.dirX * fx + hit.dirZ * fz;
      const chipBlock =
        isBlocking &&
        profile.canBlock &&
        !hit.stagger &&
        brain.phase !== 'windup' &&
        frontal >= profile.guardBlockDot;
      let damage = hit.damage;
      if (chipBlock) damage *= profile.guardDamageScale;
      hp = Math.max(0, hp - damage);
      setLifeRing(lifeRing, hp, profile.maxHp, alive);
      body.wakeUp();
      body.applyImpulse(
        {
          x: hit.dirX * hit.impulse * (chipBlock ? 0.35 : 1),
          y: hit.impulse * 0.2 * (chipBlock ? 0.35 : 1),
          z: hit.dirZ * hit.impulse * (chipBlock ? 0.35 : 1),
        },
        true,
      );
      alertNeighbours?.(enemy);
      if (hit.stagger || brain.phase === 'windup') {
        setBlocking(false);
        // Cancelling a windup is what makes the saber feel responsive.
        clearTelegraph();
        brain.phase = 'stagger';
        brain.timer = cfg.staggerMs / 1000;
        brain.focus = null;
        brain.strikeDone = false;
        animator.playFull('hit', { fadeIn: 0.04, fadeOut: 0.1, endAt: 0.4 });
      } else if (chipBlock) {
        animator.playUpper('blockHit', {
          fadeIn: 0.03,
          fadeOut: 0.1,
          endAt: 0.35,
        });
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
        killEnemy();
        return { hit: true, killed: true, ...(chipBlock ? { blocked: true } : {}) };
      }
      return { hit: true, killed: false, ...(chipBlock ? { blocked: true } : {}) };
    },
    update(dt, party, tokens, events, frozen = false) {
      if (frozen) {
        const v = body.linvel();
        body.setLinvel({ x: 0, y: v.y, z: 0 }, true);
        horizontalSpeed = 0;
        return;
      }
      if (brain.phase === 'dead') {
        horizontalSpeed = 0;
        if (recycled) return;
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
        const speed = Math.hypot(body.linvel().x, body.linvel().z);
        if (age > 0.35 && speed < 0.08) body.sleep();
        if (corpseTimer <= 0) {
          recycled = true;
          mesh.visible = false;
          body.sleep();
        }
        return;
      }

      const t = body.translation();
      const homeDist = distXZ(t.x, t.z, brain.homeX, brain.homeZ);

      if (brain.phase === 'stagger') {
        setBlocking(false);
        setLinvelXZ(0, 0);
        horizontalSpeed = 0;
        brain.timer -= dt;
        if (brain.timer <= 0) brain.phase = 'chase';
        return;
      }

      if (brain.phase === 'windup') {
        setLinvelXZ(0, 0);
        horizontalSpeed = 0;
        if (brain.focus?.alive) {
          const p = brain.focus.position();
          faceToward(p.x, p.z, dt);
        }
        const progress = 1 - brain.timer / (profile.windupMs / 1000);
        setTelegraph(true, progress);
        telegraph.rotation.z = -yaw;
        // Blade glint tell in the last windupGlintMs (fight-tips step 1).
        const glintSec = CONFIG.juice.windupGlintMs / 1000;
        if (glintSec > 0 && brain.timer <= glintSec) {
          setSwordGlint(1 - brain.timer / glintSec);
        } else {
          setSwordGlint(0);
        }
        brain.timer -= dt;
        if (brain.timer <= 0) {
          brain.phase = 'strike';
          brain.timer = cfg.activeMs / 1000;
          brain.strikeDone = false;
          clearTelegraph();
        }
        return;
      }

      if (brain.phase === 'strike') {
        setLinvelXZ(0, 0);
        horizontalSpeed = 0;
        if (!brain.strikeDone) {
          brain.strikeDone = true;
          events.push({
            kind: 'swing',
            source: 'enemy',
            hostileArchetype: archetype,
          });
          resolveStrike(events);
        }
        brain.timer -= dt;
        if (brain.timer <= 0) {
          tokens.release(id);
          brain.phase = 'recover';
          brain.timer = cfg.recoverMs / 1000;
          recoverAnimStarted = false;
        }
        return;
      }

      if (brain.phase === 'recover') {
        setLinvelXZ(0, 0);
        horizontalSpeed = 0;
        if (!recoverAnimStarted) {
          recoverAnimStarted = true;
          const ac = cfg.attackClip;
          const recoverScale =
            (ac.clipEndAt - ac.clipStrikeAt) /
            Math.max(0.05, cfg.recoverMs / 1000);
          animator.playUpper('chop', {
            startAt: ac.clipStrikeAt,
            timeScale: recoverScale,
            fadeIn: 0.05,
            fadeOut: 0.14,
            endAt: ac.clipEndAt,
          });
        }
        brain.timer -= dt;
        if (brain.timer <= 0) {
          brain.phase = 'chase';
          brain.focus = null;
        }
        return;
      }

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

      if (homeDist > cfg.leashRadius) {
        tickEnemyLeashReturn(peaceDeps);
        horizontalSpeed = peaceDeps.horizontalSpeedOut.value;
        return;
      }

      if (tickEnemyPeace(peaceDeps)) {
        horizontalSpeed = peaceDeps.horizontalSpeedOut.value;
        return;
      }

      const target = pickTarget(t.x, t.z, party, cfg.aggroRadius);
      if (!target) {
        horizontalSpeed = 0;
        return;
      }

      brain.phase = 'chase';
      const p = target.position();
      const dist = distXZ(t.x, t.z, p.x, p.z);
      faceToward(p.x, p.z, dt);

      if (dist <= cfg.attackRange * 0.95) {
        stuckSec = 0;
        if (beginWindup(target, tokens, events)) {
          setLinvelXZ(0, 0);
          horizontalSpeed = 0;
        } else {
          // No token — hold the ring.
          const dx = p.x - t.x;
          const dz = p.z - t.z;
          const len = Math.hypot(dx, dz) || 1;
          const desired = cfg.ringRadius;
          const err = dist - desired;
          const speed = THREE.MathUtils.clamp(
            err * 2.2,
            -profile.moveSpeed,
            profile.moveSpeed,
          );
          setLinvelSteered((dx / len) * speed, (dz / len) * speed, Math.abs(err) + 0.5);
          horizontalSpeed = Math.abs(speed);
          setBlocking(profile.canBlock && Math.abs(speed) < 0.25);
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
        horizontalSpeed = peaceDeps.horizontalSpeedOut.value;
        return;
      }
      if (stuck === 'slide') {
        hopCd = Math.max(0, hopCd - dt);
        const px = (-dz / len) * stuckSlideSide;
        const pz = (dx / len) * stuckSlideSide;
        setLinvelSteered(px * profile.moveSpeed, pz * profile.moveSpeed, 2.5);
        // Short hop onto PROP when lateral slide alone isn't enough.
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
        horizontalSpeed = profile.moveSpeed;
        setBlocking(false);
        return;
      }
      setLinvelSteered(
        (dx / len) * profile.moveSpeed,
        (dz / len) * profile.moveSpeed,
        dist,
      );
      horizontalSpeed = profile.moveSpeed;
    },
    syncMesh() {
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
      clearTelegraph();
      setBlocking(false);
      tokensSafeRelease();
      brain.phase = 'duty';
      brain.timer = 0;
      brain.focus = null;
      stuckSec = 0;
      stuckPrevX = brain.homeX;
      stuckPrevZ = brain.homeZ;
      const homeY = bodyYHome();
      body.setTranslation({ x: brain.homeX, y: homeY, z: brain.homeZ }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      yaw = 0;
      animator.stopOneShots();
      recoverAnimStarted = false;
      mesh.visible = true;
      setLifeRing(lifeRing, hp, profile.maxHp, true);
      collider.setEnabled(true);
    },
    respawnHome() {
      alive = true;
      recycled = false;
      hp = profile.maxHp;
      corpseTimer = 0;
      resetCorpseVisuals();
      clearTelegraph();
      setBlocking(false);
      brain.phase = 'duty';
      brain.timer = 0;
      brain.focus = null;
      body.wakeUp();
      const homeY = bodyYHome();
      body.setTranslation({ x: brain.homeX, y: homeY, z: brain.homeZ }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      collider.setEnabled(true);
      yaw = 0;
      animator.stopOneShots();
      recoverAnimStarted = false;
      mesh.visible = true;
      mesh.position.set(brain.homeX, homeY, brain.homeZ);
      setLifeRing(lifeRing, hp, profile.maxHp, true);
      visual.scale.setScalar(visualBaseScale);
    },
  };

  // Local helper so resetAliveHome can release without a tokens arg.
  let lastTokens: AttackTokens | null = null;
  const tokensSafeRelease = (): void => {
    lastTokens?.release(id);
  };
  const rawUpdate = enemy.update;
  enemy.update = (dt, party, tokens, events) => {
    lastTokens = tokens;
    rawUpdate(dt, party, tokens, events);
  };

  setLifeRing(lifeRing, hp, profile.maxHp, true);

  return enemy;
}

let alertNeighbours: ((src: Enemy) => void) | null = null;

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
  alertNeighbours = (src) => {
    if (!src.alive) return;
    const p = src.position();
    const r = CONFIG.enemy.alertRadius;
    for (const other of list) {
      if (other === src || !other.alive) continue;
      if (
        other.brain.phase !== 'duty' &&
        other.brain.phase !== 'alert'
      ) {
        continue;
      }
      const o = other.position();
      if (Math.hypot(o.x - p.x, o.z - p.z) <= r) {
        wakeHostileToAlert(other.brain);
      }
    }
  };
  return list;
}

export async function createEnemies(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  clips: CharacterClips,
): Promise<Enemy[]> {
  return createEnemiesAt(physics, scene, clips, CONFIG.encounter.hostiles);
}
