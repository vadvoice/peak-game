import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { softPuffTexture } from './softSprites';

/**
 * Hit sparks for every hero blow (sword and kick), plus the crescent flipbook
 * textures that `feel/hordeFx` reuses for horde arcs. Visual only.
 */

export const FRAMES = 4;
const CELL = 128;
const SPARK_CAP = 128;

export type Shape = 'slash' | 'spin' | 'chop';

/** Canvas angles (radians, clockwise from +x). `sweep` < 0 runs counter-clockwise. */
const SHAPE_GEOM: Record<Shape, { a0: number; sweep: number; r: number; width: number }> = {
  slash: { a0: -2.4, sweep: 2.1, r: 46, width: 11 },
  spin: { a0: -0.6, sweep: 5.3, r: 44, width: 10 },
  chop: { a0: -2.2, sweep: 2.0, r: 46, width: 12 },
};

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

export function makeArcTexture(shape: Shape): THREE.CanvasTexture | null {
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

export type HitSparks = {
  /** Cloud of sparks at a hit. `count` is capped by the pool. */
  sparks: (x: number, y: number, z: number, dirX: number, dirZ: number, count: number) => void;
  update: (dt: number) => void;
  clear: () => void;
};

export function createHitSparks(scene: THREE.Scene): HitSparks {
  const cfg = CONFIG.visualMelee;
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

  const update = (dt: number): void => {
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
    for (let k = 0; k < SPARK_CAP; k++) {
      age[k] = 0;
      life[k] = 0;
      spos[k * 3 + 1] = -1e4;
    }
    sparksAlive = 0;
    sattr.needsUpdate = true;
  };

  return { sparks, update, clear };
}
