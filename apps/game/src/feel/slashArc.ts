import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { sampleWeaponBladeWorld, type WeaponBlade } from '../units/weapon';
import { softPuffTexture } from './softSprites';

/**
 * Hero saber visuals: a 4-frame procedural crescent flipbook at the blade per
 * combo step (one mesh per arc shape), and one capped spark cloud (one Points draw).
 * Visual only: reads the blade pose, never writes gameplay state.
 */

const FRAMES = 4;
const CELL = 128;
const SPARK_CAP = 48;

type Shape = 'slash' | 'spin' | 'chop';

/** Step id -> arc shape. Steps not listed get no arc. */
const STEP_ARC: Record<string, { shape: Shape; mirror: boolean }> = {
  sliceH: { shape: 'slash', mirror: false },
  sliceD: { shape: 'slash', mirror: true },
  spinning2h: { shape: 'spin', mirror: false },
  spin2h: { shape: 'spin', mirror: false },
  jumpChop: { shape: 'chop', mirror: false },
  chop2h: { shape: 'chop', mirror: false },
};

/** Canvas angles (radians, clockwise from +x). `sweep` < 0 runs counter-clockwise. */
const SHAPE_GEOM: Record<Shape, { a0: number; sweep: number; r: number; width: number }> = {
  slash: { a0: -2.4, sweep: 2.1, r: 46, width: 11 },
  spin: { a0: -0.6, sweep: 5.3, r: 44, width: 10 },
  chop: { a0: -2.2, sweep: 2.0, r: 46, width: 12 },
};

export type SlashArc = {
  /** Start the arc for a hero step at the blade. Unknown steps are ignored. */
  play: (stepId: string | null, blade: WeaponBlade | null) => void;
  /** Cloud of sparks at a hit. `count` is capped by the pool. */
  sparks: (x: number, y: number, z: number, dirX: number, dirZ: number, count: number) => void;
  update: (dt: number, blade: WeaponBlade | null) => void;
  clear: () => void;
};

type ArcSlot = {
  shape: Shape;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  tex: THREE.CanvasTexture;
  /** Seconds since play; < 0 when idle. */
  t: number;
  life: number;
  mirror: boolean;
};

const _grip = new THREE.Vector3();
const _tip = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _z = new THREE.Vector3(0, 0, 1);

function drawFrame(ctx: CanvasRenderingContext2D, shape: Shape, frame: number): void {
  const g = SHAPE_GEOM[shape];
  const p = (frame + 1) / FRAMES;
  const head = g.a0 + g.sweep * p;
  // Comet tail: the arc trails the head, so the sweep reads as motion.
  const tail = g.a0 + g.sweep * Math.max(0, p - 0.5);
  const ccw = g.sweep < 0;
  ctx.save();
  ctx.translate(CELL / 2, CELL / 2);
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(255, 228, 180, 0.9)';
  ctx.shadowBlur = 10;
  ctx.strokeStyle = `rgba(255, 238, 205, ${(0.45 + 0.4 * p).toFixed(3)})`;
  ctx.lineWidth = g.width * (0.6 + 0.4 * p);
  ctx.beginPath();
  ctx.arc(0, 0, g.r, tail, head, ccw);
  ctx.stroke();
  // Bright core inside the soft edge.
  ctx.shadowBlur = 0;
  ctx.strokeStyle = `rgba(255, 255, 255, ${(0.5 + 0.5 * p).toFixed(3)})`;
  ctx.lineWidth = Math.max(2, g.width * 0.25);
  ctx.beginPath();
  ctx.arc(0, 0, g.r, tail, head, ccw);
  ctx.stroke();
  ctx.restore();
}

function makeArcTexture(shape: Shape): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = CELL * FRAMES;
  c.height = CELL;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  for (let f = 0; f < FRAMES; f++) {
    ctx.save();
    ctx.translate(f * CELL, 0);
    drawFrame(ctx, shape, f);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.repeat.set(1 / FRAMES, 1);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createSlashArc(scene: THREE.Scene, camera: THREE.Camera): SlashArc {
  const cfg = CONFIG.visualMelee;
  const geo = new THREE.PlaneGeometry(1, 1);
  const arcs: Partial<Record<Shape, ArcSlot>> = {};
  for (const shape of ['slash', 'spin', 'chop'] as const) {
    const tex = makeArcTexture(shape);
    // No DOM (headless checks): skip the arc instead of drawing a blank white plane.
    if (!tex) continue;
    const mat = new THREE.MeshBasicMaterial({
      color: 0xfff4e0,
      map: tex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 14;
    mesh.raycast = () => {};
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);
    arcs[shape] = { shape, mesh, tex, t: -1, life: cfg.slashArc.lifeMs / 1000, mirror: false };
  }

  // Sparks: one Points draw. Dead slots park far below the ground.
  const spos = new Float32Array(SPARK_CAP * 3);
  const sattr = new THREE.BufferAttribute(spos, 3);
  sattr.setUsage(THREE.DynamicDrawUsage);
  const sgeo = new THREE.BufferGeometry();
  sgeo.setAttribute('position', sattr);
  sgeo.setDrawRange(0, SPARK_CAP);
  const smat = new THREE.PointsMaterial({
    color: 0xffe2a8,
    map: softPuffTexture(),
    size: cfg.sparks.sizeM,
    sizeAttenuation: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(sgeo, smat);
  points.frustumCulled = false;
  points.renderOrder = 15;
  points.raycast = () => {};
  points.userData.skipCameraCollision = true;
  scene.add(points);
  const vel = new Float32Array(SPARK_CAP * 3);
  const age = new Float32Array(SPARK_CAP);
  const life = new Float32Array(SPARK_CAP);
  let sparkCursor = 0;
  let sparksAlive = 0;
  for (let i = 0; i < SPARK_CAP; i++) spos[i * 3 + 1] = -1e4;
  sattr.needsUpdate = true;

  const hide = (s: ArcSlot): void => {
    s.t = -1;
    s.mesh.visible = false;
  };

  const place = (s: ArcSlot, blade: WeaponBlade | null): void => {
    if (blade) {
      sampleWeaponBladeWorld(blade, _grip, _tip);
      _mid.addVectors(_grip, _tip).multiplyScalar(0.5);
    }
    s.mesh.position.copy(_mid);
    s.mesh.quaternion.copy(camera.quaternion);
    // Roll the arc onto the blade's screen direction.
    _right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    _dir.subVectors(_tip, _grip);
    const roll = Math.atan2(_dir.dot(_up), _dir.dot(_right));
    s.mesh.quaternion.multiply(_q.setFromAxisAngle(_z, roll));
    const size = cfg.slashArc.sizeM;
    s.mesh.scale.set(s.mirror ? -size : size, size, 1);
  };

  const play = (stepId: string | null, blade: WeaponBlade | null): void => {
    const row = stepId ? STEP_ARC[stepId] : undefined;
    if (!row) return;
    const slot = arcs[row.shape];
    if (!slot) return;
    // One arc on screen at a time: a new step replaces the old one.
    for (const s of Object.values(arcs)) if (s) hide(s);
    slot.t = 0;
    slot.mirror = row.mirror;
    slot.mesh.visible = true;
    place(slot, blade);
  };

  const sparks = (
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    count: number,
  ): void => {
    const n = Math.min(SPARK_CAP, Math.max(0, Math.floor(count)));
    const { speedMps, lifeMs } = cfg.sparks;
    for (let i = 0; i < n; i++) {
      const k = sparkCursor;
      sparkCursor = (sparkCursor + 1) % SPARK_CAP;
      if (age[k]! >= life[k]!) sparksAlive += 1;
      const speed = speedMps * (0.5 + Math.random() * 0.7);
      const spread = (Math.random() * 2 - 1) * 0.9;
      const c = Math.cos(spread);
      const sn = Math.sin(spread);
      const ox = dirX * c - dirZ * sn;
      const oz = dirX * sn + dirZ * c;
      spos[k * 3] = x;
      spos[k * 3 + 1] = y;
      spos[k * 3 + 2] = z;
      vel[k * 3] = ox * speed;
      vel[k * 3 + 1] = speed * (0.6 + Math.random() * 0.6);
      vel[k * 3 + 2] = oz * speed;
      age[k] = 0;
      life[k] = (lifeMs / 1000) * (0.7 + Math.random() * 0.5);
    }
    if (n > 0) sattr.needsUpdate = true;
  };

  const update = (dt: number, blade: WeaponBlade | null): void => {
    for (const s of Object.values(arcs)) {
      if (!s || s.t < 0) continue;
      s.t += dt;
      if (s.t >= s.life) {
        hide(s);
        continue;
      }
      const frame = Math.min(FRAMES - 1, Math.floor((s.t / s.life) * FRAMES));
      s.tex.offset.x = frame / FRAMES;
      const pop = Math.min(1, s.t / 0.03);
      const fade = 1 - s.t / s.life;
      s.mesh.material.opacity = cfg.slashArc.opacity * pop * fade;
      place(s, blade);
    }
    if (sparksAlive > 0) {
      const g = cfg.sparks.gravityMps2;
      for (let k = 0; k < SPARK_CAP; k++) {
        if (age[k]! >= life[k]!) continue;
        age[k] = age[k]! + dt;
        vel[k * 3 + 1] -= g * dt;
        const i3 = k * 3;
        if (age[k]! >= life[k]!) {
          spos[i3 + 1] = -1e4;
          sparksAlive -= 1;
          continue;
        }
        spos[i3] += vel[i3]! * dt;
        spos[i3 + 1] += vel[i3 + 1]! * dt;
        spos[i3 + 2] += vel[i3 + 2]! * dt;
      }
      sattr.needsUpdate = true;
    }
  };

  const clear = (): void => {
    for (const s of Object.values(arcs)) if (s) hide(s);
    for (let k = 0; k < SPARK_CAP; k++) {
      age[k] = 0;
      life[k] = 0;
      spos[k * 3 + 1] = -1e4;
    }
    sparksAlive = 0;
    sattr.needsUpdate = true;
  };

  return { play, sparks, update, clear };
}
