import * as THREE from 'three';
import { EAGLE_TUNING } from '@peak/game-config';
import type { CombatEvents } from '../combat/events';
import {
  type Damageable,
  emitMeleeOutcome,
  knockReaction,
  nearestTarget,
  smashSamplePoint,
} from '../combat/melee';
import { createEagleRig, type EagleRig } from '../life/eagleRig';
import { playEagleStage, type EagleStage } from '../audio/eagleSfx';
import {
  EAGLE_FLAP_RAD_PER_SEC,
  EAGLE_STRIKE_SEC,
  beginStrike,
  createStrikeGate,
  eaglePoseAt,
  landStrike,
  phaseAt,
  tickStrikeGate,
  type EaglePhaseAt,
  type EaglePose,
  type StrikeGate,
} from './eaglePath';
import { billboardInstanced, softPuffTexture } from './softSprites';

/**
 * Diving Eagle strike: the eagle circles the hero, climbs, folds and dives like a comet onto the
 * nearest hostile (or the ground ahead) and blasts. Path math is in eaglePath.ts; this file is the
 * three.js side (eagle rig, comet trail, impact ring, flash, sparks) and the damage.
 */

export type EagleStrikeDeps = {
  scene: THREE.Scene;
  /** Hero feet position in world space. */
  hero: () => { x: number; y: number; z: number };
  /** Unit XZ facing of the hero (the way he looks). */
  heroFacing: () => { x: number; z: number };
  /** Ground height at x,z (world). */
  groundY: (x: number, z: number) => number;
  /** Fills `out` with every live combat target the hero can hit (hostiles, dummies, props). Do not include the hero. */
  targets: (out: Damageable[]) => void;
  events: CombatEvents;
  /** Caller's extra juice at impact (dust, camera trauma, bloom, lure hostiles). */
  onImpact: (x: number, y: number, z: number) => void;
  /** Bloom pulse 0..1 for the impact flash; fades to 0 with the shockwave, reset to 0 on dispose. */
  bloomPulse: (k: number) => void;
};

export type EagleStrike = {
  /** Starts a cast. Returns false if one is already running or on cooldown. */
  cast(): boolean;
  busy(): boolean;
  /** Debug: place the eagle at a fixed pose (null hides it). Not used by the game. */
  debugPose(p: { x: number; y: number; z: number; yaw: number; flapPhase: number; amp: number; fold: number } | null): { visible: boolean; world: number[]; scale: number; parent: string | null } | null;
  update(dt: number): void;
  dispose(): void;
};

const S = EAGLE_TUNING.strike;
const GRAVITY = 9.8;
const SPARK_SIZE_M = 0.14; // spark quad size (m); no config key yet, sparks are a fixed-size streak
const SPARK_SPEED_MIN = 6;
const SPARK_SPEED_MAX = 14;
const TRAIL_POOL = Math.ceil(S.trailRate * S.trailLifeSec) + 24;
const TRAIL_RGB = [1.6, 1.4, 1.0] as const; // warm gold-white, HDR so bloom catches it
const SPARK_RGB = [2.2, 1.9, 1.3] as const;

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _c = new THREE.Color();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

type Pool = {
  mesh: THREE.InstancedMesh;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  vz: Float32Array;
  life: Float32Array;
  maxLife: Float32Array;
  size: Float32Array;
  next: number;
  /** Was anything alive last upload, so the final dead frame still clears the matrices. */
  wasLive: boolean;
};

function makePool(scene: THREE.Scene, count: number, map: THREE.Texture | null): Pool {
  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  billboardInstanced(mat);
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.renderOrder = 7;
  mesh.userData.skipCameraCollision = true;
  // Dark and zero-scale until spawned: invisible under additive blending.
  _m.makeScale(0, 0, 0);
  for (let i = 0; i < count; i++) {
    mesh.setMatrixAt(i, _m);
    mesh.setColorAt(i, _c.setRGB(0, 0, 0));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);
  return {
    mesh,
    x: new Float32Array(count),
    y: new Float32Array(count),
    z: new Float32Array(count),
    vx: new Float32Array(count),
    vy: new Float32Array(count),
    vz: new Float32Array(count),
    life: new Float32Array(count),
    maxLife: new Float32Array(count),
    size: new Float32Array(count),
    next: 0,
    wasLive: false,
  };
}

function spawn(pool: Pool, x: number, y: number, z: number, life: number, size: number): number {
  const i = pool.next;
  pool.next = (i + 1) % pool.life.length;
  pool.x[i] = x;
  pool.y[i] = y;
  pool.z[i] = z;
  pool.life[i] = life;
  pool.maxLife[i] = life;
  pool.size[i] = size;
  return i;
}

/**
 * Advance a pool. Trail puffs swell and fade; sparks fall under gravity and fade. Fade is the
 * colour scale (additive, so black is invisible), not opacity, so no per-instance material.
 */
function stepPool(pool: Pool, dt: number, gravity: boolean, rgb: readonly [number, number, number], grow: number): void {
  const n = pool.life.length;
  let live = false;
  for (let i = 0; i < n; i++) {
    let life = pool.life[i]!;
    if (life > 0) {
      life -= dt;
      if (life <= 0) {
        life = 0;
      }
      pool.life[i] = life;
      if (gravity) pool.vy[i]! -= GRAVITY * dt;
      else {
        const drag = Math.max(0, 1 - dt * 2);
        pool.vx[i]! *= drag;
        pool.vy[i]! *= drag;
        pool.vz[i]! *= drag;
      }
      pool.x[i]! += pool.vx[i]! * dt;
      pool.y[i]! += pool.vy[i]! * dt;
      pool.z[i]! += pool.vz[i]! * dt;
    }
    if (life > 0) {
      live = true;
      const t = life / pool.maxLife[i]!;
      const s = pool.size[i]! * (1 + (1 - t) * grow);
      _p.set(pool.x[i]!, pool.y[i]!, pool.z[i]!);
      _s.set(s, s, s);
      _m.compose(_p, _q, _s);
      _c.setRGB(rgb[0] * t, rgb[1] * t, rgb[2] * t);
    } else {
      _m.makeScale(0, 0, 0);
      _c.setRGB(0, 0, 0);
    }
    pool.mesh.setMatrixAt(i, _m);
    pool.mesh.setColorAt(i, _c);
  }
  if (live || pool.wasLive) {
    pool.mesh.instanceMatrix.needsUpdate = true;
    if (pool.mesh.instanceColor) pool.mesh.instanceColor.needsUpdate = true;
  }
  pool.wasLive = live;
}

export async function createEagleStrike(deps: EagleStrikeDeps): Promise<EagleStrike> {
  const rig: EagleRig = await createEagleRig(S.scale);
  rig.root.visible = false;
  deps.scene.add(rig.root);

  const puff = softPuffTexture();
  const trail = makePool(deps.scene, TRAIL_POOL, puff);
  const sparks = makePool(deps.scene, S.sparkMax, puff);

  // Head glow: on the eagle while it dives.
  const headMat = new THREE.SpriteMaterial({
    map: puff,
    color: new THREE.Color(TRAIL_RGB[0], TRAIL_RGB[1], TRAIL_RGB[2]),
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const head = new THREE.Sprite(headMat);
  head.scale.setScalar(S.headSizeM);
  head.visible = false;
  head.raycast = () => {};
  deps.scene.add(head);

  // Impact: ring on the ground, a flash at the centre. Both use one material each.
  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(TRAIL_RGB[0], TRAIL_RGB[1], TRAIL_RGB[2]),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 64).rotateX(-Math.PI / 2), ringMat);
  ring.visible = false;
  ring.raycast = () => {};
  ring.renderOrder = 6;
  ring.userData.skipCameraCollision = true;
  deps.scene.add(ring);

  const flashMat = new THREE.SpriteMaterial({
    map: puff,
    color: new THREE.Color(SPARK_RGB[0], SPARK_RGB[1], SPARK_RGB[2]),
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  const flash = new THREE.Sprite(flashMat);
  flash.visible = false;
  flash.raycast = () => {};
  deps.scene.add(flash);

  const gate: StrikeGate = createStrikeGate();
  const phaseState: EaglePhaseAt = { phase: 'approach', progress: 0 };
  // Each stage sounds once, on the frame it starts.
  let lastStage: EagleStage | null = null;
  const pose: EaglePose = {
    x: 0, y: 0, z: 0, yaw: 0, pitch: 0, flapAmp: 0, fold: 0, phase: 'approach',
  };
  const castList: Damageable[] = [];
  const hitList: Damageable[] = [];
  // Aim point: the dive end. Follows a locked hostile; for a ground strike it stays fixed.
  const aim = { x: 0, y: 0, z: 0 };
  let locked: Damageable | null = null;
  let elapsed = 0;
  let flapPhase = 0;
  let trailAcc = 0;
  let shockT = -1;
  let disposed = false;

  const forward = { x: 0, y: 0, z: 0 };

  function land(): void {
    const cx = aim.x;
    const cy = aim.y;
    const cz = aim.z;
    const h = deps.heroFacing();
    const R = S.blastRadiusM;
    hitList.length = 0;
    deps.targets(hitList);
    for (let i = 0; i < hitList.length; i++) {
      const t = hitList[i]!;
      if (t.team === 'party' || !t.alive) continue;
      const p = t.team === 'neutral' ? smashSamplePoint(t, cx, cz) : t.position();
      const dx = p.x - cx;
      const dy = p.y - cy;
      const dz = p.z - cz;
      const d = Math.hypot(dx, dy, dz);
      if (d > R) continue;
      const mul = 1 + (S.blastEdgeShare - 1) * Math.min(1, d / R);
      const dl = Math.hypot(dx, dz);
      const dirX = dl > 1e-4 ? dx / dl : h.x;
      const dirZ = dl > 1e-4 ? dz / dl : h.z;
      const impulse = S.blastImpulse * mul;
      const result = t.takeHit({
        damage: S.blastDamage * mul,
        dirX,
        dirZ,
        impulse,
        stagger: true,
        reaction: knockReaction(impulse),
      });
      emitMeleeOutcome(deps.events, 'mainCharacter', t, { x: p.x, y: p.y, z: p.z }, dirX, dirZ, result, true);
    }

    // Visual impact: ring and flash on the ground at the centre, a spark burst.
    ring.position.set(cx, deps.groundY(cx, cz) + 0.05, cz);
    ring.scale.setScalar(0.05);
    ring.visible = true;
    flash.position.set(cx, cy, cz);
    flash.visible = true;
    shockT = 0;
    for (let i = 0; i < S.sparkCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = 0.2 + Math.random() * 0.8;
      const sp = SPARK_SPEED_MIN + Math.random() * (SPARK_SPEED_MAX - SPARK_SPEED_MIN);
      const idx = spawn(sparks, cx, cy, cz, S.sparkLifeSec, SPARK_SIZE_M);
      sparks.vx[idx] = Math.cos(a) * sp * (1 - up * 0.5);
      sparks.vy[idx] = sp * up;
      sparks.vz[idx] = Math.sin(a) * sp * (1 - up * 0.5);
    }

    deps.onImpact(cx, cy, cz);
  }

  function setPoseTransform(): void {
    rig.root.position.set(pose.x, pose.y, pose.z);
    rig.root.quaternion.setFromEuler(_e.set(pose.pitch, pose.yaw, 0));
  }

  return {
    debugPose(p) {
      if (!p) {
        rig.root.visible = false;
        return null;
      }
      rig.root.visible = true;
      rig.root.position.set(p.x, p.y, p.z);
      rig.root.rotation.set(0, p.yaw, 0);
      rig.setFlap(p.flapPhase, p.amp);
      rig.setFold(p.fold);
      rig.root.updateMatrixWorld(true);
      const w = new THREE.Vector3();
      rig.root.getWorldPosition(w);
      return { visible: rig.root.visible, world: [w.x, w.y, w.z], scale: rig.root.scale.x, parent: rig.root.parent?.type ?? null };
    },
    cast(): boolean {
      if (disposed || !beginStrike(gate)) return false;
      const h = deps.hero();
      const f = deps.heroFacing();
      castList.length = 0;
      deps.targets(castList);
      const t = nearestTarget(h.x, h.z, castList, S.reachM, 'hostile');
      if (t) {
        locked = t;
        const p = t.position();
        aim.x = p.x;
        aim.y = p.y;
        aim.z = p.z;
      } else {
        locked = null;
        const ax = h.x + f.x * S.fallbackAheadM;
        const az = h.z + f.z * S.fallbackAheadM;
        aim.x = ax;
        aim.y = deps.groundY(ax, az);
        aim.z = az;
      }
      elapsed = 0;
      flapPhase = 0;
      trailAcc = 0;
      rig.root.visible = true;
      playEagleStage('cast');
      lastStage = null;
      return true;
    },

    busy(): boolean {
      return gate.active;
    },

    update(dt: number): void {
      if (disposed) return;
      tickStrikeGate(gate, dt);
      stepPool(trail, dt, false, TRAIL_RGB, 1.2);
      stepPool(sparks, dt, true, SPARK_RGB, 0);
      if (shockT >= 0) {
        shockT += dt;
        const t = Math.min(1, shockT / S.shockSec);
        const grow = 1 - (1 - t) ** 3;
        ring.scale.setScalar(0.05 + (S.shockRadiusM - 0.05) * grow);
        ringMat.opacity = (1 - t) ** 1.5;
        flash.scale.setScalar(S.headSizeM + (S.shockRadiusM * 0.6 - S.headSizeM) * grow);
        flashMat.opacity = 1 - t;
        deps.bloomPulse((1 - t) * S.bloom);
        if (t >= 1) {
          shockT = -1;
          ring.visible = false;
          flash.visible = false;
        }
      }

      if (!gate.active) {
        rig.root.visible = false;
        head.visible = false;
        return;
      }

      elapsed += dt;
      if (elapsed >= EAGLE_STRIKE_SEC) {
        // Blast: once per cast. Hide the eagle, start the cooldown.
        rig.root.visible = false;
        head.visible = false;
        playEagleStage('impact');
        land();
        landStrike(gate, S.cooldownSec);
        return;
      }

      const phase = phaseAt(elapsed, phaseState);
      if (phase !== lastStage) {
        lastStage = phase;
        playEagleStage(phase);
      }
      if (locked && locked.alive) {
        const p = locked.position();
        aim.x = p.x;
        aim.y = p.y;
        aim.z = p.z;
      }
      eaglePoseAt(phase, phaseState.progress, deps.hero(), deps.heroFacing(), aim, pose);
      setPoseTransform();
      flapPhase += dt * EAGLE_FLAP_RAD_PER_SEC;
      rig.setFlap(flapPhase, pose.flapAmp);
      rig.setFold(pose.fold);

      const diving = phase === 'dive';
      head.visible = diving;
      if (diving) {
        head.position.set(pose.x, pose.y, pose.z);
        // Trail: puffs spawn behind the beak (opposite its heading) at trailRate per second.
        const cp = Math.cos(pose.pitch);
        forward.x = Math.sin(pose.yaw) * cp;
        forward.y = -Math.sin(pose.pitch);
        forward.z = Math.cos(pose.yaw) * cp;
        trailAcc += S.trailRate * dt;
        while (trailAcc >= 1) {
          trailAcc -= 1;
          const bx = pose.x - forward.x * 0.8 + (Math.random() - 0.5) * 0.3;
          const by = pose.y - forward.y * 0.8 + (Math.random() - 0.5) * 0.3;
          const bz = pose.z - forward.z * 0.8 + (Math.random() - 0.5) * 0.3;
          const idx = spawn(trail, bx, by, bz, S.trailLifeSec, S.trailSizeM);
          trail.vx[idx] = (Math.random() - 0.5) * 0.4;
          trail.vy[idx] = (Math.random() - 0.5) * 0.4;
          trail.vz[idx] = (Math.random() - 0.5) * 0.4;
        }
      } else {
        trailAcc = 0;
      }
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      gate.active = false;
      deps.bloomPulse(0);
      rig.dispose();
      deps.scene.remove(rig.root);
      for (const pool of [trail, sparks]) {
        deps.scene.remove(pool.mesh);
        pool.mesh.geometry.dispose();
        (pool.mesh.material as THREE.Material).dispose();
        pool.mesh.dispose();
      }
      deps.scene.remove(head);
      headMat.dispose();
      deps.scene.remove(ring);
      ring.geometry.dispose();
      ringMat.dispose();
      deps.scene.remove(flash);
      flashMat.dispose();
    },
  };
}

