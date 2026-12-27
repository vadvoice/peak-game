import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { RangedShotKind } from './rangedJuice';
import {
  FLIPBOOK_COLS,
  FLIPBOOK_FRAMES,
  FLIPBOOK_ROWS,
  billboardInstanced,
  smokeFlipbookTexture,
  softPuffTexture,
  sparkStreakTexture,
} from './softSprites';

/**
 * Ranged shot look: one tracer streak pool, one muzzle flash sprite pool and one
 * smoke flipbook pool. Each is a single InstancedMesh, so a whole volley costs three
 * draw calls. Visual only; positions come from the projectile pool each frame.
 */
export type RangedFx = {
  /** Starts a streak that follows a shot. Returns -1 when the pool is dry. */
  attachTracer: (
    kind: RangedShotKind,
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
  ) => number;
  moveTracer: (handle: number, x: number, y: number, z: number) => void;
  /** Stops following; the streak fades over tracerFadeSec. */
  releaseTracer: (handle: number) => void;
  /** Two-frame flash sprite plus one smoke puff at the muzzle. */
  flash: (x: number, y: number, z: number, dirX: number, dirZ: number) => void;
  /** Camera is used to face the tracers; null falls back to a flat streak. */
  update: (dt: number) => void;
  clear: () => void;
};

type TracerSlot = {
  kind: RangedShotKind;
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  fade: number;
  following: boolean;
  active: boolean;
};

type FlashSlot = { x: number; y: number; z: number; life: number; maxLife: number; active: boolean };

type SmokeSlot = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  roll: number;
  scale: number;
  life: number;
  maxLife: number;
  active: boolean;
};

const TRACER_COLOR: Record<RangedShotKind, number> = {
  arrow: 0xc4a06a,
  bolt: 0xf0c878,
};
const FLASH_COLOR = 0xffe8c8;
/** Additive haze: a low-intensity warm grey, so the puff reads as dust at dusk. */
const SMOKE_TINT = 0x8a7d70;
const FLASH_POOL = 8;
const FLASH_SHIFT_M = 0.12;
const SMOKE_SHIFT_M = 0.2;
const SMOKE_DRIFT_MS = 0.4;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();
const _zero = new THREE.Vector3();
const _ident = new THREE.Quaternion();
const _axisZ = new THREE.Vector3(0, 0, 1);
const _black = new THREE.Color(0, 0, 0);
const _up = new THREE.Vector3(0, 1, 0);

function nextFree<T extends { active: boolean }>(slots: T[], cursor: number): number {
  const n = slots.length;
  for (let i = 0; i < n; i++) {
    const idx = (cursor + i) % n;
    if (!slots[idx]!.active) return idx;
  }
  return cursor;
}

function tagFx(obj: THREE.Object3D, renderOrder: number): void {
  obj.renderOrder = renderOrder;
  obj.raycast = () => {};
  obj.userData.skipCameraCollision = true;
  obj.frustumCulled = false;
}

/** Zero-scale and black an instance so it draws nothing. */
function hideInstance(mesh: THREE.InstancedMesh, i: number): void {
  _s.setScalar(0);
  _m.compose(_zero, _ident, _s);
  mesh.setMatrixAt(i, _m);
  mesh.setColorAt(i, _black);
}

export function createRangedFx(scene: THREE.Scene, camera: THREE.Camera | null): RangedFx {
  const cfg = CONFIG.visualRanged;
  const reduced =
    typeof window !== 'undefined' &&
    !!window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Tracers: a unit plane whose local x runs along the shot. Basis is rebuilt each frame so
  // the streak is always camera-facing and aligned with the velocity.
  const tracerTex = sparkStreakTexture();
  const tracerMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map: tracerTex,
    transparent: true,
    opacity: 1,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const tracerMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), tracerMat, cfg.tracerMax);
  tagFx(tracerMesh, 12);
  for (let i = 0; i < cfg.tracerMax; i++) hideInstance(tracerMesh, i);
  scene.add(tracerMesh);

  const tracers: TracerSlot[] = [];
  for (let i = 0; i < cfg.tracerMax; i++) {
    tracers.push({ kind: 'bolt', x: 0, y: 0, z: 0, dx: 1, dz: 0, fade: 0, following: false, active: false });
  }
  let tracerCursor = 0;

  // Flash: soft disc sprite, billboarded in the shader, no per-frame orientation.
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map: softPuffTexture(),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  billboardInstanced(flashMat, false);
  const flashMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), flashMat, FLASH_POOL);
  tagFx(flashMesh, 15);
  for (let i = 0; i < FLASH_POOL; i++) hideInstance(flashMesh, i);
  scene.add(flashMesh);
  const flashes: FlashSlot[] = [];
  for (let i = 0; i < FLASH_POOL; i++) {
    flashes.push({ x: 0, y: 0, z: 0, life: 0, maxLife: 1, active: false });
  }
  let flashCursor = 0;

  // Smoke: 4 x 4 flipbook. The per-instance aFrame attribute picks the cell.
  const smokeGeo = new THREE.PlaneGeometry(1, 1);
  const smokeFrame = new THREE.InstancedBufferAttribute(new Float32Array(cfg.smokeMax * 2), 2);
  smokeGeo.setAttribute('aFrame', smokeFrame);
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    map: smokeFlipbookTexture(),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  billboardInstanced(smokeMat, true);
  const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, cfg.smokeMax);
  tagFx(smokeMesh, 11);
  for (let i = 0; i < cfg.smokeMax; i++) hideInstance(smokeMesh, i);
  scene.add(smokeMesh);
  const smokes: SmokeSlot[] = [];
  for (let i = 0; i < cfg.smokeMax; i++) {
    smokes.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, roll: 0, scale: 1, life: 0, maxLife: 1, active: false });
  }
  let smokeCursor = 0;

  const hideTracer = (i: number): void => {
    tracers[i]!.active = false;
    tracers[i]!.following = false;
    hideInstance(tracerMesh, i);
  };

  /** Camera-facing basis with X along the shot: X = dir, Y = normal x X, Z = X x Y. */
  const placeTracer = (i: number, slot: TracerSlot): void => {
    const half = cfg.tracerLenM * 0.5;
    _p.set(slot.x - slot.dx * half, slot.y, slot.z - slot.dz * half);
    _x.set(slot.dx, 0, slot.dz);
    if (camera) _n.copy(camera.position).sub(_p).normalize();
    else _n.copy(_up);
    _y.crossVectors(_n, _x);
    if (_y.lengthSq() < 1e-8) _y.copy(_up);
    _y.normalize();
    _n.crossVectors(_x, _y);
    _q.setFromRotationMatrix(_m.makeBasis(_x, _y, _n));
    _s.set(cfg.tracerLenM, cfg.tracerWidthM, 1);
    _m.compose(_p, _q, _s);
    tracerMesh.setMatrixAt(i, _m);
    const f = slot.following ? 1 : Math.max(0, slot.fade);
    _c.setHex(TRACER_COLOR[slot.kind]).multiplyScalar(f * cfg.tracerOpacity);
    tracerMesh.setColorAt(i, _c);
  };

  const spawnSmoke = (x: number, y: number, z: number, dirX: number, dirZ: number): void => {
    const i = nextFree(smokes, smokeCursor);
    smokeCursor = (i + 1) % cfg.smokeMax;
    const slot = smokes[i]!;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = dirX * SMOKE_DRIFT_MS;
    slot.vy = 0.3 + Math.random() * 0.2;
    slot.vz = dirZ * SMOKE_DRIFT_MS;
    slot.roll = Math.random() * Math.PI * 2;
    slot.scale = cfg.smokeScaleM * (0.85 + Math.random() * 0.3);
    slot.maxLife = cfg.smokeLifeSec * (0.85 + Math.random() * 0.3);
    slot.life = slot.maxLife;
  };

  const attachTracer: RangedFx['attachTracer'] = (kind, x, y, z, dirX, dirZ) => {
    if (reduced) return -1;
    const i = nextFree(tracers, tracerCursor);
    tracerCursor = (i + 1) % cfg.tracerMax;
    const len = Math.hypot(dirX, dirZ) || 1;
    const slot = tracers[i]!;
    slot.kind = kind;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.dx = dirX / len;
    slot.dz = dirZ / len;
    slot.fade = 1;
    slot.following = true;
    slot.active = true;
    return i;
  };

  const moveTracer: RangedFx['moveTracer'] = (handle, x, y, z) => {
    if (handle < 0 || handle >= cfg.tracerMax) return;
    const slot = tracers[handle]!;
    if (!slot.active || !slot.following) return;
    slot.x = x;
    slot.y = y;
    slot.z = z;
  };

  const releaseTracer: RangedFx['releaseTracer'] = (handle) => {
    if (handle < 0 || handle >= cfg.tracerMax) return;
    const slot = tracers[handle]!;
    if (!slot.active) return;
    slot.following = false;
    slot.fade = 1;
  };

  const flash: RangedFx['flash'] = (x, y, z, dirX, dirZ) => {
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    const i = nextFree(flashes, flashCursor);
    flashCursor = (i + 1) % FLASH_POOL;
    const slot = flashes[i]!;
    slot.active = true;
    slot.x = x + nx * FLASH_SHIFT_M;
    slot.y = y;
    slot.z = z + nz * FLASH_SHIFT_M;
    slot.maxLife = cfg.flashLifeSec;
    slot.life = slot.maxLife;
    if (!reduced) spawnSmoke(x + nx * SMOKE_SHIFT_M, y, z + nz * SMOKE_SHIFT_M, nx, nz);
  };

  const update: RangedFx['update'] = (dt) => {
    let tracerDirty = false;
    for (let i = 0; i < cfg.tracerMax; i++) {
      const slot = tracers[i]!;
      if (!slot.active) continue;
      if (!slot.following) {
        slot.fade -= dt / cfg.tracerFadeSec;
        if (slot.fade <= 0) {
          hideTracer(i);
          tracerDirty = true;
          continue;
        }
      }
      placeTracer(i, slot);
      tracerDirty = true;
    }
    if (tracerDirty) {
      tracerMesh.instanceMatrix.needsUpdate = true;
      if (tracerMesh.instanceColor) tracerMesh.instanceColor.needsUpdate = true;
    }

    let flashDirty = false;
    for (let i = 0; i < FLASH_POOL; i++) {
      const slot = flashes[i]!;
      if (!slot.active) continue;
      slot.life -= dt;
      if (slot.life <= 0) {
        slot.active = false;
        hideInstance(flashMesh, i);
        flashDirty = true;
        continue;
      }
      const t = Math.max(0, slot.life / slot.maxLife);
      _p.set(slot.x, slot.y, slot.z);
      _q.copy(_ident);
      _s.setScalar(cfg.flashScaleM * (1 + (1 - t) * 0.4));
      _m.compose(_p, _q, _s);
      flashMesh.setMatrixAt(i, _m);
      _c.setHex(FLASH_COLOR).multiplyScalar(t);
      flashMesh.setColorAt(i, _c);
      flashDirty = true;
    }
    if (flashDirty) {
      flashMesh.instanceMatrix.needsUpdate = true;
      if (flashMesh.instanceColor) flashMesh.instanceColor.needsUpdate = true;
    }

    let smokeDirty = false;
    for (let i = 0; i < cfg.smokeMax; i++) {
      const slot = smokes[i]!;
      if (!slot.active) continue;
      slot.life -= dt;
      if (slot.life <= 0) {
        slot.active = false;
        hideInstance(smokeMesh, i);
        smokeDirty = true;
        continue;
      }
      slot.x += slot.vx * dt;
      slot.y += slot.vy * dt;
      slot.z += slot.vz * dt;
      const age = 1 - slot.life / slot.maxLife;
      const frame = Math.min(FLIPBOOK_FRAMES - 1, Math.floor(age * FLIPBOOK_FRAMES));
      // Texture v runs bottom-up, so the top row of the sheet is the last one.
      smokeFrame.setXY(i, frame % FLIPBOOK_COLS, FLIPBOOK_ROWS - 1 - Math.floor(frame / FLIPBOOK_COLS));
      _p.set(slot.x, slot.y, slot.z);
      _q.setFromAxisAngle(_axisZ, slot.roll + age * 0.6);
      _s.setScalar(slot.scale * (0.7 + age * 0.6));
      _m.compose(_p, _q, _s);
      smokeMesh.setMatrixAt(i, _m);
      _c.setHex(SMOKE_TINT).multiplyScalar((1 - age) * cfg.smokeOpacity);
      smokeMesh.setColorAt(i, _c);
      smokeDirty = true;
    }
    if (smokeDirty) {
      smokeMesh.instanceMatrix.needsUpdate = true;
      if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;
      smokeFrame.needsUpdate = true;
    }
  };

  const clear: RangedFx['clear'] = () => {
    for (let i = 0; i < cfg.tracerMax; i++) hideTracer(i);
    for (let i = 0; i < FLASH_POOL; i++) {
      flashes[i]!.active = false;
      hideInstance(flashMesh, i);
    }
    for (let i = 0; i < cfg.smokeMax; i++) {
      smokes[i]!.active = false;
      hideInstance(smokeMesh, i);
    }
    tracerMesh.instanceMatrix.needsUpdate = true;
    if (tracerMesh.instanceColor) tracerMesh.instanceColor.needsUpdate = true;
    flashMesh.instanceMatrix.needsUpdate = true;
    if (flashMesh.instanceColor) flashMesh.instanceColor.needsUpdate = true;
    smokeMesh.instanceMatrix.needsUpdate = true;
    if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;
  };

  return { attachTracer, moveTracer, releaseTracer, flash, update, clear };
}
