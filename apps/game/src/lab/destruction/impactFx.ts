import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { DustPool } from '../../feel/dustPool';
import type { JuiceSystem } from '../../feel/juice';
import type { CannonEvent } from '../../cannon/cannonContract';

export type ImpactFx = {
  handle: (ev: CannonEvent) => void;
  update: (dt: number) => void;
  clear: () => void;
};

export type ImpactFxDeps = {
  dust: DustPool;
  juice: JuiceSystem;
  addTrauma: (amount: number, dirX: number, dirZ: number) => void;
};

/** Burst shake as a multiple of CONFIG.cannon.fireTrauma; the fire shot is 1x. */
const BURST_TRAUMA = CONFIG.cannon.fireTrauma * 1.6;
const PIERCE_TRAUMA = CONFIG.cannon.fireTrauma * 0.3;
const FIREBALL_SEC = 0.28;
const FIREBALL_M = 3.2;
const RING_SEC = 0.45;
const RING_START = 0.25;
const COLUMN_SEC = 1.6;
const COLUMN_W_M = 2.4;
const COLUMN_H0_M = 1.5;
const COLUMN_TOP_M = 5.5;
const SCORCH_POOL = 8;
const SCORCH_SEC = 6;
const SCORCH_R_M = 2.6;
const SCORCH_OPACITY = 0.9;
const CHUNK_POOL = 12;
const CHUNK_SEC = 1.2;
const CHUNK_SIZE_M = 0.2;
const SPLINTER_POOL = 18;
const SPLINTER_SEC = 0.4;
const SPLINTER_SIZE_M = 0.07;
const SPLINTER_PER_PIERCE = 5;
const GRAVITY = 14;
/** Chunks land with this share of their downward speed on the first bounce. */
const BOUNCE_KEEP = 0.35;
/** Kept-alive shrink window at the end of a chunk's life (s). */
const SHRINK_SEC = 0.3;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Radial canvas gradient; null without a DOM. Built once per texture. */
function blobTexture(stops: ReadonlyArray<readonly [number, string]>): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [o, col] of stops) grad.addColorStop(o, col);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** Burnt disc: dark core, soft brown rim, ragged dark specks at the edge. */
function scorchTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(24,16,10,0.95)');
  grad.addColorStop(0.5, 'rgba(38,26,16,0.7)');
  grad.addColorStop(0.85, 'rgba(60,42,26,0.25)');
  grad.addColorStop(1, 'rgba(60,42,26,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(24,16,10,0.6)';
  for (let k = 0; k < 14; k += 1) {
    const a = Math.random() * Math.PI * 2;
    const r = 40 + Math.random() * 16;
    g.beginPath();
    g.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 2 + Math.random() * 4, 0, Math.PI * 2);
    g.fill();
  }
  return new THREE.CanvasTexture(c);
}

type ChunkSpec = {
  capacity: number;
  lifeSec: number;
  sizeM: number;
  color: number;
  bounce: boolean;
};

const scratchPos = new THREE.Vector3();
const scratchScale = new THREE.Vector3();
const scratchEuler = new THREE.Euler();
const scratchQuat = new THREE.Quaternion();
const scratchMat = new THREE.Matrix4();

/**
 * Pooled box chunks: gravity, optional single bounce on the ground, tumble, shrink at end of life.
 * Dead slots are written as zero-scale instances so one InstancedMesh serves the pool.
 */
function createChunkPool(scene: THREE.Scene, spec: ChunkSpec) {
  const n = spec.capacity;
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshLambertMaterial({ color: spec.color, flatShading: true }),
    n,
  );
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.userData.skipCameraCollision = true;
  scene.add(mesh);

  const life = new Float32Array(n);
  const pos = new Float32Array(n * 3);
  const vel = new Float32Array(n * 3);
  const ang = new Float32Array(n * 3);
  const spin = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const floorY = new Float32Array(n);
  const bounced = new Uint8Array(n);
  let cursor = 0;
  let live = false;

  const write = (): void => {
    for (let i = 0; i < n; i += 1) {
      const alive = life[i]! > 0;
      scratchPos.set(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
      scratchEuler.set(ang[i * 3]!, ang[i * 3 + 1]!, ang[i * 3 + 2]!);
      scratchQuat.setFromEuler(scratchEuler);
      scratchScale.setScalar(alive ? size[i]! * Math.min(1, life[i]! / SHRINK_SEC) : 0);
      scratchMat.compose(scratchPos, scratchQuat, scratchScale);
      mesh.setMatrixAt(i, scratchMat);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  return {
    /** Launch `count` chunks from (x, y, z), spread around the heading (dirX, dirZ). */
    spawn(
      count: number,
      x: number,
      y: number,
      z: number,
      dirX: number,
      dirZ: number,
      speedMps: number,
      floor: number,
    ): void {
      for (let c = 0; c < count; c += 1) {
        const i = cursor;
        cursor = (cursor + 1) % n;
        const a = (Math.random() - 0.5) * 1.6;
        const s = speedMps * (0.6 + Math.random() * 0.6);
        const cs = Math.cos(a);
        const sn = Math.sin(a);
        life[i] = spec.lifeSec * (0.75 + Math.random() * 0.5);
        pos[i * 3] = x;
        pos[i * 3 + 1] = y + 0.1;
        pos[i * 3 + 2] = z;
        vel[i * 3] = (dirX * cs - dirZ * sn) * s;
        vel[i * 3 + 1] = 2 + Math.random() * 3;
        vel[i * 3 + 2] = (dirX * sn + dirZ * cs) * s;
        ang[i * 3] = Math.random() * Math.PI * 2;
        ang[i * 3 + 1] = Math.random() * Math.PI * 2;
        ang[i * 3 + 2] = Math.random() * Math.PI * 2;
        spin[i * 3] = (Math.random() - 0.5) * 14;
        spin[i * 3 + 1] = (Math.random() - 0.5) * 14;
        spin[i * 3 + 2] = (Math.random() - 0.5) * 14;
        size[i] = spec.sizeM * (0.6 + Math.random() * 0.8);
        floorY[i] = floor;
        bounced[i] = 0;
      }
      live = true;
      write();
    },
    update(dt: number): void {
      if (!live) return;
      let any = false;
      for (let i = 0; i < n; i += 1) {
        if (life[i]! <= 0) continue;
        life[i] = life[i]! - dt;
        if (life[i]! <= 0) continue;
        any = true;
        vel[i * 3 + 1] = vel[i * 3 + 1]! - GRAVITY * dt;
        pos[i * 3] = pos[i * 3]! + vel[i * 3]! * dt;
        pos[i * 3 + 1] = pos[i * 3 + 1]! + vel[i * 3 + 1]! * dt;
        pos[i * 3 + 2] = pos[i * 3 + 2]! + vel[i * 3 + 2]! * dt;
        const rest = floorY[i]! + size[i]! * 0.5;
        if (pos[i * 3 + 1]! < rest) {
          pos[i * 3 + 1] = rest;
          if (spec.bounce && bounced[i] === 0) {
            vel[i * 3 + 1] = -vel[i * 3 + 1]! * BOUNCE_KEEP;
            vel[i * 3] = vel[i * 3]! * 0.6;
            vel[i * 3 + 2] = vel[i * 3 + 2]! * 0.6;
            bounced[i] = 1;
          } else {
            vel[i * 3 + 1] = 0;
            const f = Math.exp(-8 * dt);
            vel[i * 3] = vel[i * 3]! * f;
            vel[i * 3 + 2] = vel[i * 3 + 2]! * f;
          }
        }
        ang[i * 3] = ang[i * 3]! + spin[i * 3]! * dt;
        ang[i * 3 + 1] = ang[i * 3 + 1]! + spin[i * 3 + 1]! * dt;
        ang[i * 3 + 2] = ang[i * 3 + 2]! + spin[i * 3 + 2]! * dt;
      }
      write();
      live = any;
    },
    clear(): void {
      life.fill(0);
      live = false;
      write();
    },
  };
}

/**
 * Cannon impact presentation: fireball, shockwave ring, dirt plume and smoke column, scorch decal,
 * flying chunks (burst) and wood splinters (pierce). Every texture and pool is built once here.
 */
export function createImpactFx(scene: THREE.Scene, deps: ImpactFxDeps): ImpactFx {
  const { dust, juice, addTrauma } = deps;
  const reduced = prefersReducedMotion();

  // Fireball: three hand-drawn frames swapped on one sprite.
  const fireFrames = [
    blobTexture([
      [0, 'rgba(255,255,255,1)'],
      [0.3, 'rgba(255,235,170,0.95)'],
      [0.7, 'rgba(255,140,40,0.5)'],
      [1, 'rgba(255,90,20,0)'],
    ]),
    blobTexture([
      [0, 'rgba(255,240,200,0.9)'],
      [0.45, 'rgba(255,170,70,0.85)'],
      [0.8, 'rgba(200,70,20,0.35)'],
      [1, 'rgba(120,40,10,0)'],
    ]),
    blobTexture([
      [0, 'rgba(120,100,80,0.8)'],
      [0.5, 'rgba(90,70,55,0.55)'],
      [1, 'rgba(60,45,35,0)'],
    ]),
  ];
  const fireball = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: fireFrames[0],
      transparent: true,
      depthWrite: false,
    }),
  );
  fireball.visible = false;
  fireball.renderOrder = 13;
  fireball.raycast = () => {};
  fireball.userData.skipCameraCollision = true;
  scene.add(fireball);
  let fireLeft = 0;

  // Smoke column: one tall soft sprite that rises and thins.
  const column = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: blobTexture([
        [0, 'rgba(95,80,64,0.85)'],
        [0.6, 'rgba(80,66,52,0.5)'],
        [1, 'rgba(70,58,46,0)'],
      ]),
      transparent: true,
      depthWrite: false,
    }),
  );
  column.visible = false;
  column.renderOrder = 11;
  column.raycast = () => {};
  column.userData.skipCameraCollision = true;
  scene.add(column);
  let columnLeft = 0;
  let columnGroundY = 0;

  // Shockwave: flat ring on the ground, scaled out and faded.
  const ringGeo = new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(
    ringGeo,
    new THREE.MeshBasicMaterial({
      color: 0xf4e8cc,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  ring.visible = false;
  ring.renderOrder = 12;
  ring.raycast = () => {};
  ring.userData.skipCameraCollision = true;
  scene.add(ring);
  let ringLeft = 0;
  let ringRadius = 0;

  // Scorch decals: a small pool, round-robin, each fades over SCORCH_SEC.
  const scorchTex = scorchTexture();
  const scorchGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const scorch = Array.from({ length: SCORCH_POOL }, () => {
    const mesh = new THREE.Mesh(
      scorchGeo,
      new THREE.MeshBasicMaterial({
        map: scorchTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    mesh.visible = false;
    mesh.renderOrder = 2;
    mesh.raycast = () => {};
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);
    return { mesh, age: 0, on: false };
  });
  let scorchCursor = 0;

  const chunks = createChunkPool(scene, {
    capacity: CHUNK_POOL,
    lifeSec: CHUNK_SEC,
    sizeM: CHUNK_SIZE_M,
    color: 0x6b5236,
    bounce: true,
  });
  const splinters = createChunkPool(scene, {
    capacity: SPLINTER_POOL,
    lifeSec: SPLINTER_SEC,
    sizeM: SPLINTER_SIZE_M,
    color: 0xd2a86e,
    bounce: false,
  });

  const showColumn = (x: number, y: number, z: number): void => {
    columnLeft = COLUMN_SEC;
    columnGroundY = y;
    column.visible = true;
    column.position.set(x, y + COLUMN_H0_M * 0.5, z);
    column.scale.set(COLUMN_W_M, COLUMN_H0_M, 1);
    column.material.opacity = 0.75;
  };

  const spawnScorch = (x: number, y: number, z: number): void => {
    const d = scorch[scorchCursor]!;
    scorchCursor = (scorchCursor + 1) % SCORCH_POOL;
    d.on = true;
    d.age = 0;
    d.mesh.visible = true;
    d.mesh.position.set(x, y + 0.03, z);
    d.mesh.rotation.y = Math.random() * Math.PI * 2;
    d.mesh.scale.setScalar(SCORCH_R_M * 2 * (0.9 + Math.random() * 0.2));
    (d.mesh.material as THREE.MeshBasicMaterial).opacity = SCORCH_OPACITY;
  };

  const hideFx = (): void => {
    fireLeft = 0;
    columnLeft = 0;
    ringLeft = 0;
    fireball.visible = false;
    column.visible = false;
    ring.visible = false;
    for (const d of scorch) {
      d.on = false;
      d.mesh.visible = false;
    }
  };

  return {
    handle(ev) {
      switch (ev.kind) {
        case 'pierce': {
          // Wood splinters thrown forward from the ploughed prop.
          splinters.spawn(
            SPLINTER_PER_PIERCE,
            ev.x,
            ev.y,
            ev.z,
            ev.dirX,
            ev.dirZ,
            3.5,
            -Infinity,
          );
          if (!reduced) addTrauma(PIERCE_TRAUMA, ev.dirX, ev.dirZ);
          break;
        }
        case 'burst': {
          const { x, y, z, dirX, dirZ } = ev;
          if (!reduced) {
            fireLeft = FIREBALL_SEC;
            fireball.visible = true;
            fireball.position.set(x, y + 0.6, z);
            fireball.scale.setScalar(FIREBALL_M);
            fireball.material.map = fireFrames[0]!;
            fireball.material.opacity = 1;
            ringLeft = RING_SEC;
            ringRadius = CONFIG.cannon.impactRadiusM;
            ring.visible = true;
            ring.position.set(x, y + 0.05, z);
            addTrauma(BURST_TRAUMA, dirX, dirZ);
          }
          dust.burst({ force: 'slam', x, y, z, dirX, dirZ, power: 1 });
          for (let i = 0; i < 4; i += 1) {
            const a = (i / 4) * Math.PI * 2;
            juice.emitSmokePuff(x + Math.cos(a) * 1.2, y, z + Math.sin(a) * 1.2, 1);
          }
          showColumn(x, y, z);
          if (ev.onGround) spawnScorch(x, y, z);
          chunks.spawn(CHUNK_POOL, x, y, z, dirX, dirZ, 7, ev.onGround ? y : -Infinity);
          break;
        }
      }
    },
    update(dt) {
      if (fireLeft > 0) {
        fireLeft -= dt;
        if (fireLeft <= 0) {
          fireball.visible = false;
        } else {
          const t = 1 - fireLeft / FIREBALL_SEC;
          fireball.material.map = fireFrames[Math.min(2, Math.floor(t * 3))]!;
          fireball.material.opacity = 1 - t;
          fireball.scale.setScalar(FIREBALL_M * (0.7 + 0.3 * t));
        }
      }
      if (ringLeft > 0) {
        ringLeft -= dt;
        if (ringLeft <= 0) {
          ring.visible = false;
        } else {
          const t = 1 - ringLeft / RING_SEC;
          const ease = 1 - (1 - t) * (1 - t) * (1 - t);
          ring.scale.setScalar(Math.max(0.01, ringRadius * (RING_START + (1 - RING_START) * ease)));
          (ring.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - t);
        }
      }
      if (columnLeft > 0) {
        columnLeft -= dt;
        if (columnLeft <= 0) {
          column.visible = false;
        } else {
          const t = 1 - columnLeft / COLUMN_SEC;
          const h = COLUMN_H0_M + (COLUMN_TOP_M - COLUMN_H0_M) * (1 - (1 - t) * (1 - t));
          column.scale.set(COLUMN_W_M * (1 + 0.4 * t), h, 1);
          column.position.y = columnGroundY + h * 0.5;
          column.material.opacity = 0.75 * (1 - t);
        }
      }
      for (const d of scorch) {
        if (!d.on) continue;
        d.age += dt;
        if (d.age >= SCORCH_SEC) {
          d.on = false;
          d.mesh.visible = false;
          continue;
        }
        (d.mesh.material as THREE.MeshBasicMaterial).opacity =
          SCORCH_OPACITY * (1 - d.age / SCORCH_SEC);
      }
      chunks.update(dt);
      splinters.update(dt);
    },
    clear() {
      hideFx();
      chunks.clear();
      splinters.clear();
    },
  };
}
