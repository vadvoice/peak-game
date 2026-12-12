import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { Dummy } from '../world/dummies';

export type MeleeHitTier = 'light' | 'medium';

export type MeleeHitEvent = {
  point: THREE.Vector3;
  direction: { x: number; z: number };
  tier: MeleeHitTier;
  /** Dummy that took the hit (for material flash). */
  target?: Dummy;
};

export type JuiceSystem = {
  emitMeleeHit: (ev: MeleeHitEvent) => void;
  /** Remaining hitstop seconds (>0 freezes sim). */
  hitstopRemaining: () => number;
  /** Consume hitstop by wall-clock dt; returns true while frozen. */
  tickHitstop: (dt: number) => boolean;
  /** Advance splat pool + flash restores. */
  update: (dt: number) => void;
  /** Apply shake offset into `out` (call after camera lerp). */
  shakeOffset: (out: THREE.Vector3) => void;
};

const FLASH_COLOR = new THREE.Color(0xffe8c8);
const SPLAT_COLOR = new THREE.Color(0xc47828);

type FlashState = {
  mat: THREE.MeshStandardMaterial;
  remaining: number;
  savedEmissive: THREE.Color;
  savedIntensity: number;
};

type Splat = {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  active: boolean;
};

const POOL_SIZE = 12;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function createJuiceSystem(scene: THREE.Scene): JuiceSystem {
  let hitstopLeft = 0;
  let shakeAmp = 0;
  let shakeDirX = 0;
  let shakeDirZ = 0;
  const flashes: FlashState[] = [];
  const reduced = prefersReducedMotion();

  const splatGeo = new THREE.PlaneGeometry(0.55, 0.55);
  const splats: Splat[] = [];
  for (let i = 0; i < POOL_SIZE; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: SPLAT_COLOR,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(splatGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 10;
    scene.add(mesh);
    splats.push({ mesh, life: 0, maxLife: 0, active: false });
  }

  const spawnSplat = (point: THREE.Vector3): void => {
    const slot = splats.find((s) => !s.active) ?? splats[0]!;
    slot.active = true;
    slot.maxLife = CONFIG.juice.splatLifeMs / 1000;
    slot.life = slot.maxLife;
    slot.mesh.visible = true;
    slot.mesh.position.set(point.x, point.y + 0.35, point.z);
    slot.mesh.scale.setScalar(0.6 + Math.random() * 0.5);
    slot.mesh.rotation.set(
      -Math.PI / 2 + (Math.random() - 0.5) * 0.4,
      Math.random() * Math.PI * 2,
      (Math.random() - 0.5) * 0.3,
    );
    const mat = slot.mesh.material as THREE.MeshBasicMaterial;
    mat.opacity = 0.9;
  };

  const flashTarget = (dummy: Dummy): void => {
    const mat = dummy.mesh.material as THREE.MeshStandardMaterial;
    const existing = flashes.find((f) => f.mat === mat);
    if (existing) {
      existing.remaining = CONFIG.juice.flashFrames / 60;
      return;
    }
    flashes.push({
      mat,
      remaining: CONFIG.juice.flashFrames / 60,
      savedEmissive: mat.emissive.clone(),
      savedIntensity: mat.emissiveIntensity ?? 1,
    });
    mat.emissive.copy(FLASH_COLOR);
    mat.emissiveIntensity = 1.4;
  };

  const emitMeleeHit = (ev: MeleeHitEvent): void => {
    const ms =
      ev.tier === 'medium'
        ? CONFIG.juice.hitstopMediumMs
        : CONFIG.juice.hitstopMediumMs * 0.4;
    hitstopLeft = Math.max(hitstopLeft, ms / 1000);

    if (!reduced) {
      shakeAmp = Math.max(shakeAmp, CONFIG.juice.shakeMeleeAmp);
      const len = Math.hypot(ev.direction.x, ev.direction.z) || 1;
      shakeDirX = ev.direction.x / len;
      shakeDirZ = ev.direction.z / len;
    }

    spawnSplat(ev.point);
    if (ev.target) flashTarget(ev.target);
  };

  const update = (dt: number): void => {
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i]!;
      f.remaining -= dt;
      if (f.remaining <= 0) {
        f.mat.emissive.copy(f.savedEmissive);
        f.mat.emissiveIntensity = f.savedIntensity;
        flashes.splice(i, 1);
      }
    }

    for (const s of splats) {
      if (!s.active) continue;
      s.life -= dt;
      const t = Math.max(0, s.life / s.maxLife);
      const mat = s.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = t * 0.9;
      s.mesh.scale.multiplyScalar(1 + dt * 2.2);
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
      }
    }

    if (shakeAmp > 0) {
      shakeAmp = Math.max(0, shakeAmp - dt * 2.8);
    }
  };

  const shakeOffset = (out: THREE.Vector3): void => {
    if (shakeAmp < 1e-4 || reduced) {
      out.set(0, 0, 0);
      return;
    }
    const n = Math.sin(performance.now() * 0.09) * shakeAmp;
    out.set(shakeDirX * n, n * 0.35, shakeDirZ * n);
  };

  return {
    emitMeleeHit,
    hitstopRemaining: () => hitstopLeft,
    tickHitstop(dt) {
      if (hitstopLeft <= 0) return false;
      hitstopLeft = Math.max(0, hitstopLeft - dt);
      return true;
    },
    update,
    shakeOffset,
  };
}
