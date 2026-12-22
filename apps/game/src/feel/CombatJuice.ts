import * as THREE from 'three';
import { COMBAT_TUNING } from '@peak/game-config';
import type { FollowCamera } from '../camera/followCamera';
import type { CombatEvent } from '../combat/events';
import type { Damageable } from '../combat/melee';
import type { Enemy } from '../units/enemy';
import { sampleWeaponBladeWorld, type WeaponBlade } from '../units/weapon';
import { createBladeSmear } from './bladeSmear';
import type { ImpactEvent, JuiceSystem } from './juice';

/**
 * Hopak kick feedback: hit-stop, shake and lens punch scaled by the move's
 * force, plus cartoon stars, dust rings and a limb trail. Every mesh and
 * buffer is allocated at boot. Hit-stop itself lives in `JuiceSystem`.
 */
export type CombatJuice = {
  strike: (
    ev: Extract<CombatEvent, { kind: 'hit' | 'kill' }>,
    hero: Damageable,
  ) => void;
  groundBurst: (ev: Extract<CombatEvent, { kind: 'groundBurst' }>) => void;
  /** Call after every `syncMesh`: trail and glints follow this frame's pose. */
  update: (
    dt: number,
    blade: WeaponBlade | null,
    hostiles: readonly Pick<Enemy, 'archetype' | 'tell' | 'tellBlade'>[],
  ) => void;
  clear: () => void;
};

const STAR_CORE = new THREE.Color(0xfffbe6);
const STAR_TIP = new THREE.Color(0xff9a2e);
/** Over 1 so the middle burns white through any tint. */
const GLINT_CORE = new THREE.Color(3, 3, 3);
const GLINT_TIP = new THREE.Color(1, 1, 1);
const GLINT_SPIN = 5;
const DUST_COLOR = 0xcdc3b2;
const KICK_TRAIL_COLOR = 0xffd9a0;
const PUFF_DRAG = 6;
const STAR_DRAG = 5;
const STAR_GRAVITY = 9;
/** Seconds a particle takes to pop to full size. */
const POP_SEC = 0.04;

type Particle = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  spin: number;
  spinRate: number;
  age: number;
  life: number;
};

const _matrix = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _roll = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _grip = new THREE.Vector3();
const _color = new THREE.Color();
const _forward = new THREE.Vector3(0, 0, 1);

/** Fixed-size instanced pool. Live particles are packed at the front. */
export function createParticlePool(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  capacity: number,
) {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // Instances move, so the cached bounding sphere would cull them wrongly.
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.userData.skipCameraCollision = true;
  mesh.count = 0;
  const slots: Particle[] = Array.from({ length: capacity }, () => ({
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    size: 0,
    spin: 0,
    spinRate: 0,
    age: 0,
    life: 1,
  }));
  let live = 0;
  let recycle = 0;

  return {
    mesh,
    live: () => live,
    /** Next slot to fill in place; reuses a live one when full. */
    take(): Particle {
      if (live < capacity) return slots[live++]!;
      recycle = (recycle + 1) % capacity;
      return slots[recycle]!;
    },
    update(
      dt: number,
      drag: number,
      gravity: number,
      facing: THREE.Quaternion | null,
    ): void {
      if (live === 0) return;
      const keep = Math.exp(-drag * dt);
      for (let i = 0; i < live; ) {
        const p = slots[i]!;
        p.age += dt;
        if (p.age >= p.life) {
          live -= 1;
          slots[i] = slots[live]!;
          slots[live] = p;
          continue;
        }
        p.vx *= keep;
        p.vy = p.vy * keep - gravity * dt;
        p.vz *= keep;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.spin += p.spinRate * dt;
        const pop = Math.min(1, p.age / POP_SEC);
        const size = p.size * pop * Math.sqrt(1 - p.age / p.life);
        _roll.setFromAxisAngle(_forward, p.spin);
        if (facing) _quat.copy(facing).multiply(_roll);
        else _quat.copy(_roll);
        mesh.setMatrixAt(
          i,
          _matrix.compose(
            _pos.set(p.x, p.y, p.z),
            _quat,
            _scale.setScalar(size),
          ),
        );
        i += 1;
      }
      mesh.count = live;
      mesh.instanceMatrix.needsUpdate = true;
    },
    clear() {
      live = 0;
      mesh.count = 0;
    },
  };
}

/** Unit star, coloured from core to tips. */
function starGeometry(
  points: number,
  inset: number,
  coreColor: THREE.Color,
  tipColor: THREE.Color,
): THREE.BufferGeometry {
  const geo = new THREE.CircleGeometry(1, points * 2);
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    const inner = i > 0 && i % 2 === 0;
    if (inner) pos.setXY(i, pos.getX(i) * inset, pos.getY(i) * inset);
    const tip = i > 0 && !inner;
    (tip ? tipColor : coreColor).toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function createCombatJuice(
  scene: THREE.Scene,
  camera: THREE.Camera,
  juice: JuiceSystem,
  follow: FollowCamera,
): CombatJuice {
  const cfg = COMBAT_TUNING.juice;
  const reduced = prefersReducedMotion();
  const trail = createBladeSmear(scene, KICK_TRAIL_COLOR);

  const stars = createParticlePool(
    starGeometry(5, 0.45, STAR_CORE, STAR_TIP),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      // The burst sits on the target's skin; draw it over both bodies.
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
    cfg.starPool,
  );
  stars.mesh.renderOrder = 14;
  const puffs = createParticlePool(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial({ color: DUST_COLOR, flatShading: true }),
    cfg.puffPool,
  );
  const glints = new THREE.InstancedMesh(
    starGeometry(4, 0.16, GLINT_CORE, GLINT_TIP),
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      // A raised weapon is often behind its owner; the tell must still read.
      depthTest: false,
      depthWrite: false,
    }),
    COMBAT_TUNING.telegraph.glintPool,
  );
  glints.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  glints.setColorAt(0, GLINT_TIP);
  glints.frustumCulled = false;
  glints.raycast = () => {};
  glints.userData.skipCameraCollision = true;
  glints.renderOrder = 14;
  glints.count = 0;
  scene.add(stars.mesh, puffs.mesh, glints);
  let glintSpin = 0;

  const impact: ImpactEvent = {
    x: 0,
    y: 0,
    z: 0,
    dirX: 0,
    dirZ: 1,
    tier: 'medium',
    playerInvolved: true,
  };

  const spawnStars = (
    ev: { x: number; y: number; z: number; dirX: number; dirZ: number },
    count: number,
    size: number,
  ): void => {
    for (let i = 0; i < count; i += 1) {
      const p = stars.take();
      p.x = ev.x;
      p.y = ev.y;
      p.z = ev.z;
      p.age = 0;
      p.spin = Math.random() * Math.PI;
      if (i === 0) {
        // One big flash holds the contact point; the rest fly off it.
        p.vx = p.vy = p.vz = 0;
        p.spinRate = 0;
        p.size = size;
        p.life = cfg.starSec * 0.5;
        continue;
      }
      const side = (Math.random() - 0.5) * 7;
      const push = 1.5 + Math.random() * 3.5;
      p.vx = ev.dirX * push - ev.dirZ * side;
      p.vy = 1 + Math.random() * 4.5;
      p.vz = ev.dirZ * push + ev.dirX * side;
      p.spinRate = (Math.random() - 0.5) * 20;
      p.size = size * (0.25 + Math.random() * 0.2);
      p.life = cfg.starSec * (0.75 + Math.random() * 0.5);
    }
  };

  return {
    strike(ev, hero) {
      if (!ev.weight) return;
      const w = cfg.weights[ev.weight];
      impact.x = ev.x;
      impact.y = ev.y;
      impact.z = ev.z;
      impact.dirX = ev.dirX;
      impact.dirZ = ev.dirZ;
      impact.tier = ev.kind === 'kill' ? 'kill' : 'medium';
      impact.target = ev.target;
      impact.attacker = hero;
      impact.weight = ev.weight;
      juice.emitImpact(impact);
      follow.addTrauma(w.trauma, ev.dirX, ev.dirZ);
      spawnStars(ev, reduced ? 1 : w.stars, w.starM);
    },
    groundBurst(ev) {
      const g = cfg.ground[ev.force];
      follow.addTrauma(g.trauma, 0, 1);
      if (g.fovDeg > 0) follow.punchFov(g.fovDeg);
      if (reduced) return;
      for (let i = 0; i < g.puffs; i += 1) {
        const a = ((i + Math.random() * 0.5) / g.puffs) * Math.PI * 2;
        // Drag eats the speed, so v/drag is the distance covered.
        const speed = g.radiusM * PUFF_DRAG * (0.85 + Math.random() * 0.3);
        const p = puffs.take();
        p.x = ev.x + Math.cos(a) * 0.2;
        p.y = ev.y + 0.08;
        p.z = ev.z + Math.sin(a) * 0.2;
        p.vx = Math.cos(a) * speed;
        p.vy = 0.5 + Math.random() * 0.8;
        p.vz = Math.sin(a) * speed;
        p.size = cfg.puffM * (0.7 + Math.random() * 0.6);
        p.spin = Math.random() * Math.PI;
        p.spinRate = 0;
        p.age = 0;
        p.life = cfg.puffSec * (0.8 + Math.random() * 0.4);
      }
    },
    update(dt, blade, hostiles) {
      trail.setActive(blade !== null);
      trail.sample(blade);
      trail.update(dt);
      stars.update(dt, STAR_DRAG, STAR_GRAVITY, camera.quaternion);
      puffs.update(dt, PUFF_DRAG, 0, null);

      const tell = COMBAT_TUNING.telegraph;
      glintSpin += GLINT_SPIN * dt;
      _roll.setFromAxisAngle(_forward, glintSpin);
      _quat.copy(camera.quaternion).multiply(_roll);
      let n = 0;
      for (const h of hostiles) {
        if (h.tell <= 0 || !h.tellBlade || n === tell.glintPool) continue;
        sampleWeaponBladeWorld(h.tellBlade, _grip, _pos);
        _matrix.compose(_pos, _quat, _scale.setScalar(tell.glintM * h.tell));
        glints.setMatrixAt(n, _matrix);
        glints.setColorAt(n, _color.setHex(tell.archetypes[h.archetype].color));
        n += 1;
      }
      glints.count = n;
      if (n > 0) {
        glints.instanceMatrix.needsUpdate = true;
        glints.instanceColor!.needsUpdate = true;
      }
    },
    clear() {
      trail.clear();
      stars.clear();
      puffs.clear();
      glints.count = 0;
    },
  };
}
