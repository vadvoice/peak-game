import * as THREE from 'three';
import { COMBAT_TUNING } from '@peak/game-config';
import type { FollowCamera } from '../camera/followCamera';
import type { CombatEvent } from '../combat/events';
import type { Damageable } from '../combat/melee';
import type { Enemy } from '../units/enemy';
import type { WeaponBlade } from '../units/weapon';
import { type BladeSmear, createBladeSmear } from './bladeSmear';
import type { ImpactEvent, JuiceSystem } from './juice';

/**
 * Hero blow feedback (saber and kicks): hit-stop, shake and lens punch scaled by the move's
 * force, plus cartoon stars and a limb trail. Every mesh and
 * buffer is allocated at boot. Hit-stop itself lives in `JuiceSystem`, dust in `DustPool`.
 */
export type CombatJuice = {
  strike: (
    ev: Extract<CombatEvent, { kind: 'hit' | 'kill' }>,
    hero: Damageable,
  ) => void;
  /** Shake and lens punch only. `nearness` (0..1) fades far-off bodies. */
  groundBurst: (
    ev: Extract<CombatEvent, { kind: 'groundBurst' }>,
    nearness: number,
  ) => void;
  /** Call after every `syncMesh`: trails and tells follow this frame's pose. */
  update: (
    dt: number,
    blade: WeaponBlade | null,
    hostiles: readonly Pick<Enemy, 'archetype' | 'tell' | 'tellBlade'>[],
  ) => void;
  clear: () => void;
};

const STAR_CORE = new THREE.Color(0xfffbe6);
const STAR_TIP = new THREE.Color(0xff9a2e);
const KICK_TRAIL_COLOR = 0xffd9a0;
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
  /** Drawn only by pools created with `colored`. */
  color: THREE.Color;
};

const _matrix = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _roll = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _forward = new THREE.Vector3(0, 0, 1);

/** Fixed-size instanced pool. Live particles are packed at the front. */
export function createParticlePool(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  capacity: number,
  colored = false,
  /** Flipbook: writes a per-instance `aFrame` cell offset, frame = age * fps (clamped to the last). */
  flipbook?: { cols: number; rows: number; fps: number },
) {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // Instances move, so the cached bounding sphere would cull them wrongly.
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.userData.skipCameraCollision = true;
  mesh.count = 0;
  const frameAttr = flipbook
    ? new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2)
    : null;
  if (frameAttr) geometry.setAttribute('aFrame', frameAttr);
  const frameCount = flipbook ? flipbook.cols * flipbook.rows : 0;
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
    color: new THREE.Color(),
  }));
  // Allocated at boot so the first burst does not recompile the shader.
  if (colored) mesh.setColorAt(0, slots[0]!.color);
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
        if (colored) mesh.setColorAt(i, p.color);
        if (frameAttr && flipbook) {
          // Row 0 of the sheet is the top, but UV v=1 is the top, so cells count up from the bottom.
          const f = Math.min(frameCount - 1, Math.floor(p.age * flipbook.fps));
          frameAttr.setXY(i, f % flipbook.cols, flipbook.rows - 1 - Math.floor(f / flipbook.cols));
        }
        i += 1;
      }
      mesh.count = live;
      mesh.instanceMatrix.needsUpdate = true;
      if (colored) mesh.instanceColor!.needsUpdate = true;
      if (frameAttr) frameAttr.needsUpdate = true;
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
  // One smear per hostile showing a tell; slots are reused frame to frame.
  const tellSmears: BladeSmear[] = [];
  for (let i = 0; i < COMBAT_TUNING.telegraph.tellPool; i++) {
    tellSmears.push(createBladeSmear(scene, COMBAT_TUNING.telegraph.color));
  }
  scene.add(stars.mesh);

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
    groundBurst(ev, nearness) {
      const g = cfg.ground[ev.force];
      const strength = (ev.power ?? 1) * nearness;
      if (g.trauma * strength > 0) follow.addTrauma(g.trauma * strength, 0, 1);
      if (g.fovDeg * strength > 0) follow.punchFov(g.fovDeg * strength);
    },
    update(dt, blade, hostiles) {
      trail.setActive(blade !== null);
      trail.sample(blade);
      trail.update(dt);
      stars.update(dt, STAR_DRAG, STAR_GRAVITY, camera.quaternion);

      let n = 0;
      for (const h of hostiles) {
        if (h.tell <= 0 || !h.tellBlade || n === tellSmears.length) continue;
        // shortcut: a slot follows its index, so a hostile leaving mid-tell can hand its trail to the next; upgrade to a per-hostile map if that reads wrong.
        const s = tellSmears[n]!;
        s.setActive(true);
        s.setStrength(h.tell);
        s.sample(h.tellBlade);
        n += 1;
      }
      for (let i = 0; i < tellSmears.length; i++) {
        if (i >= n) tellSmears[i]!.setActive(false);
        tellSmears[i]!.update(dt);
      }
    },
    clear() {
      trail.clear();
      stars.clear();
      for (const s of tellSmears) s.clear();
    },
  };
}
