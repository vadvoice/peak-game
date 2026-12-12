import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { Damageable } from '../combat/melee';

/**
 * §1.6 intensity tiers.
 * - light: ally tick — flash + small splat only.
 * - medium: Hetman saber connect — full impact core.
 * - kill: Hetman finishing blow — longer stop, bigger shake, splat burst.
 * - hurt: the Hetman is struck — red flash, hurt stop + shake.
 */
export type ImpactTier = 'light' | 'medium' | 'kill' | 'hurt';

export type ImpactEvent = {
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  tier: ImpactTier;
  /** Unit that took the hit (for material flash). */
  target?: Damageable;
  /**
   * Only blows the player dealt or received may stop time or move the camera;
   * a ten-body scrum would otherwise stutter constantly.
   */
  playerInvolved: boolean;
};

export type JuiceSystem = {
  emitImpact: (ev: ImpactEvent) => void;
  /** Consume hitstop by wall-clock dt; returns true while frozen. */
  tickHitstop: (dt: number) => boolean;
  /** Advance splat pool + flash restores. */
  update: (dt: number) => void;
  /** Apply shake offset into `out` (call after camera lerp). */
  shakeOffset: (out: THREE.Vector3) => void;
  /** Drop any pending freeze / shake (respawn, restart). */
  clear: () => void;
};

const FLASH_HIT = new THREE.Color(0xffe8c8);
const FLASH_HURT = new THREE.Color(0xff5a3c);
const SPLAT_WARM = new THREE.Color(0xd98a2e);
const SPLAT_HURT = new THREE.Color(0xb3261e);
const BLACK = new THREE.Color(0x000000);

const SPLAT_URLS = [
  '/textures/fx/splat_0.png',
  '/textures/fx/splat_1.png',
  '/textures/fx/splat_2.png',
  '/textures/fx/splat_3.png',
];

type FlashState = {
  target: Damageable;
  remaining: number;
};

type Splat = {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  life: number;
  maxLife: number;
  active: boolean;
};

const POOL_SIZE = 20;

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

  const splatGeo = new THREE.PlaneGeometry(1, 1);
  const splats: Splat[] = [];
  for (let i = 0; i < POOL_SIZE; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: SPLAT_WARM,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(splatGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 10;
    mesh.raycast = () => {};
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);
    splats.push({ mesh, life: 0, maxLife: 0, active: false });
  }

  // Splat silhouettes are luminance alpha maps (white shape on black). Until
  // they arrive — or if they fail to load — splats stay plain soft quads.
  const splatMaps: THREE.Texture[] = [];
  const texLoader = new THREE.TextureLoader();
  for (const url of SPLAT_URLS) {
    texLoader.load(
      url,
      (tex) => {
        splatMaps.push(tex);
      },
      undefined,
      () => {
        console.warn(`[juice] splat map missing: ${url}`);
      },
    );
  }

  let splatCursor = 0;
  const spawnSplat = (
    x: number,
    y: number,
    z: number,
    size: number,
    color: THREE.Color,
  ): void => {
    let slot: Splat | undefined;
    for (let i = 0; i < POOL_SIZE; i++) {
      const candidate = splats[(splatCursor + i) % POOL_SIZE]!;
      if (!candidate.active) {
        slot = candidate;
        break;
      }
    }
    // Pool exhausted: recycle the oldest slot in ring order.
    slot ??= splats[splatCursor]!;
    splatCursor = (splatCursor + 1) % POOL_SIZE;

    slot.active = true;
    slot.maxLife = CONFIG.juice.splatLifeMs / 1000;
    slot.life = slot.maxLife;
    slot.mesh.visible = true;
    slot.mesh.position.set(x, y + 0.35, z);
    slot.mesh.scale.setScalar(size * (0.85 + Math.random() * 0.4));
    slot.mesh.rotation.set(
      -Math.PI / 2 + (Math.random() - 0.5) * 0.4,
      Math.random() * Math.PI * 2,
      (Math.random() - 0.5) * 0.3,
    );
    const mat = slot.mesh.material;
    mat.color.copy(color);
    mat.opacity = 0.9;
    if (splatMaps.length > 0) {
      const map = splatMaps[Math.floor(Math.random() * splatMaps.length)]!;
      if (mat.alphaMap !== map) {
        // First assignment flips a shader define; later swaps are free.
        if (!mat.alphaMap) mat.needsUpdate = true;
        mat.alphaMap = map;
      }
    }
  };

  const flashTarget = (target: Damageable, color: THREE.Color): void => {
    for (const mat of target.flashMaterials) {
      mat.emissive.copy(color);
      mat.emissiveIntensity = 1.4;
    }
    const duration = CONFIG.juice.flashFrames / 60;
    for (const f of flashes) {
      if (f.target === target) {
        f.remaining = duration;
        return;
      }
    }
    flashes.push({ target, remaining: duration });
  };

  const emitImpact = (ev: ImpactEvent): void => {
    const j = CONFIG.juice;
    const hurt = ev.tier === 'hurt';

    if (ev.playerInvolved) {
      const stopMs =
        ev.tier === 'kill'
          ? j.hitstopKillMs
          : hurt
            ? j.hitstopHurtMs
            : ev.tier === 'medium'
              ? j.hitstopMediumMs
              : 0;
      // Reduced motion: keep a hint of weight, halve the hold, never shake.
      const stop = (reduced ? stopMs * 0.5 : stopMs) / 1000;
      hitstopLeft = Math.max(hitstopLeft, stop);

      const amp =
        ev.tier === 'kill'
          ? j.shakeKillAmp
          : hurt
            ? j.shakeHurtAmp
            : ev.tier === 'medium'
              ? j.shakeMeleeAmp
              : 0;
      if (!reduced && amp > shakeAmp) {
        shakeAmp = amp;
        const len = Math.hypot(ev.dirX, ev.dirZ) || 1;
        shakeDirX = ev.dirX / len;
        shakeDirZ = ev.dirZ / len;
      }
    }

    const color = hurt ? SPLAT_HURT : SPLAT_WARM;
    if (ev.tier === 'kill') {
      spawnSplat(ev.x, ev.y, ev.z, 0.95, color);
      spawnSplat(ev.x + ev.dirX * 0.45, ev.y + 0.1, ev.z + ev.dirZ * 0.45, 0.6, color);
      spawnSplat(ev.x - ev.dirZ * 0.35, ev.y - 0.1, ev.z + ev.dirX * 0.35, 0.5, color);
    } else {
      spawnSplat(ev.x, ev.y, ev.z, ev.tier === 'light' ? 0.4 : 0.7, color);
    }

    if (ev.target) flashTarget(ev.target, hurt ? FLASH_HURT : FLASH_HIT);
  };

  const update = (dt: number): void => {
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i]!;
      f.remaining -= dt;
      if (f.remaining <= 0) {
        for (const mat of f.target.flashMaterials) {
          mat.emissive.copy(BLACK);
          mat.emissiveIntensity = 1;
        }
        flashes.splice(i, 1);
      }
    }

    for (const s of splats) {
      if (!s.active) continue;
      s.life -= dt;
      const t = Math.max(0, s.life / s.maxLife);
      s.mesh.material.opacity = t * 0.9;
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
    emitImpact,
    tickHitstop(dt) {
      if (hitstopLeft <= 0) return false;
      hitstopLeft = Math.max(0, hitstopLeft - dt);
      return true;
    },
    update,
    shakeOffset,
    clear() {
      hitstopLeft = 0;
      shakeAmp = 0;
    },
  };
}
