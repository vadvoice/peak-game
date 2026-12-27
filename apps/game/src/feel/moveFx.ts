import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { DustPool } from './dustPool';
import { billboardInstanced } from './softSprites';
import { createContactBlobs, type ContactBlobs } from '../rendering/contactShadows';

/**
 * Hero movement visuals: dash afterimages, a feet blob that pops on hops and
 * landings, and a landing dust burst scaled by fall speed. Visual only; no
 * physics, timing or input is read or written here.
 *
 * Callers use the `moveFx` proxy (no-op until `attachMoveFx` runs), so the
 * player controllers stay free of scene and dust wiring.
 */

export type MoveFx = {
  /** Call once per frame with the hero body centre and grounded flag. */
  update: (dt: number, center: { x: number; y: number; z: number }, grounded: boolean) => void;
  /** Ghosts for the next `ghostCount` slots (ground or air dash). */
  dashStart: () => void;
  /** Blob pop on takeoff. The take-off dust ring is already a groundBurst. */
  jump: () => void;
  /** Blob pop plus a landing burst scaled by impact speed. */
  land: (impactSpeed: number) => void;
  clear: () => void;
};

const FEET_OFFSET = CONFIG.player.capsuleHalfHeight + CONFIG.player.capsuleRadius;

let ghostTex: THREE.CanvasTexture | null = null;

/** Soft upright oval, 32 x 64 px. Colour comes from the instance colour. */
function ghostTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (ghostTex) return ghostTex;
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.translate(16, 32);
  ctx.scale(1, 2);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.7)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-16, -16, 32, 32);
  ghostTex = new THREE.CanvasTexture(c);
  return ghostTex;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function createMoveFx(scene: THREE.Scene, dust: DustPool): MoveFx {
  const cfg = CONFIG.visualMove;
  const reduced = prefersReducedMotion();
  const n = cfg.ghostCount;
  const life = cfg.ghostLifeSec;
  const halfH = cfg.ghostHeightM / 2;

  // Ghosts: one InstancedMesh, one draw. Slots are a ring; each ghost keeps the
  // spot it was born at, shrinks and dims as it ages.
  const ghostMat = new THREE.MeshBasicMaterial({
    map: ghostTexture(),
    transparent: true,
    opacity: cfg.ghostOpacity,
    depthWrite: false,
  });
  billboardInstanced(ghostMat);
  const ghosts = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(cfg.ghostWidthM, cfg.ghostHeightM),
    ghostMat,
    n,
  );
  ghosts.name = 'heroDashGhosts';
  ghosts.count = n;
  ghosts.renderOrder = 3;
  ghosts.frustumCulled = false;
  ghosts.userData.skipCameraCollision = true;
  ghosts.visible = !reduced;
  scene.add(ghosts);

  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  const gz = new Float32Array(n);
  const gAge = new Float32Array(n).fill(life);
  let nextSlot = 0;
  let spawnLeft = 0;
  let spawnTimer = 0;
  let ghostsWereLive = false;

  // Identity matrices would draw quads at the origin; start every slot at zero scale.
  const _zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < n; i += 1) ghosts.setMatrixAt(i, _zero);
  ghosts.instanceMatrix.needsUpdate = true;

  const tint = new THREE.Color(cfg.ghostTint);
  const _col = new THREE.Color();
  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3();
  const _q = new THREE.Quaternion();

  // Blob under the hero's feet, drawn by the shared contact-blob family.
  const blobs: ContactBlobs = createContactBlobs(scene, 'heroFeetBlob', 1);
  blobs.setCount(1);

  let groundY = 0;
  let lastX = 0;
  let lastZ = 0;
  let lastFeetY = 0;
  let pulseT = 0;

  const spawnGhost = (): void => {
    const i = nextSlot;
    nextSlot = (nextSlot + 1) % n;
    gx[i] = lastX;
    gy[i] = lastFeetY;
    gz[i] = lastZ;
    gAge[i] = 0;
  };

  return {
    update(dt, center, grounded) {
      const feetY = center.y - FEET_OFFSET;
      lastX = center.x;
      lastZ = center.z;
      lastFeetY = feetY;
      if (grounded) groundY = feetY;

      // Feet blob: shrinks with height while airborne, pops on hop and landing.
      pulseT = Math.max(0, pulseT - dt);
      const h = grounded ? 0 : Math.max(0, feetY - groundY);
      const airT = Math.min(1, h / cfg.blobAirHeightM);
      const airScale = 1 - (1 - cfg.blobAirMin) * airT;
      const pulse = 1 + (cfg.blobPulse - 1) * (pulseT / cfg.blobPulseSec);
      blobs.setAt(0, center.x, groundY, center.z, cfg.blobRadiusM * airScale * pulse);
      blobs.flush();

      if (reduced) return;

      if (spawnLeft > 0) {
        spawnTimer -= dt;
        if (spawnTimer <= 0) {
          spawnGhost();
          spawnLeft -= 1;
          spawnTimer = cfg.ghostSpacingSec;
        }
      }

      let anyLive = false;
      for (let i = 0; i < n; i += 1) {
        if (gAge[i]! < life) {
          gAge[i] = gAge[i]! + dt;
          anyLive = true;
        }
      }
      if (!anyLive && !ghostsWereLive) return;
      ghostsWereLive = anyLive;

      for (let i = 0; i < n; i += 1) {
        const t = Math.min(1, gAge[i]! / life);
        const s = 1 - t;
        _p.set(gx[i]!, gy[i]! + halfH * s, gz[i]!);
        _s.set(s, s, s);
        _m.compose(_p, _q, _s);
        ghosts.setMatrixAt(i, _m);
        ghosts.setColorAt(i, _col.copy(tint).multiplyScalar(s));
      }
      ghosts.instanceMatrix.needsUpdate = true;
      if (ghosts.instanceColor) ghosts.instanceColor.needsUpdate = true;
    },
    dashStart() {
      if (reduced) return;
      spawnLeft = n;
      spawnTimer = 0;
    },
    jump() {
      pulseT = cfg.blobPulseSec;
    },
    land(impactSpeed) {
      pulseT = cfg.blobPulseSec;
      dust.burst({
        force: 'jump',
        x: lastX,
        y: lastFeetY,
        z: lastZ,
        power: Math.min(cfg.landPowerMax, impactSpeed / cfg.landPowerRefVy),
      });
    },
    clear() {
      spawnLeft = 0;
      spawnTimer = 0;
      gAge.fill(life);
      pulseT = 0;
    },
  };
}

let live: MoveFx | null = null;

/** Hooks the controllers call. No-op until `attachMoveFx` has run. */
export const moveFx = {
  dashStart(): void {
    live?.dashStart();
  },
  jump(): void {
    live?.jump();
  },
  land(impactSpeed: number): void {
    live?.land(impactSpeed);
  },
};

/** Builds the effect for this scene and makes it the target of `moveFx`. */
export function attachMoveFx(scene: THREE.Scene, dust: DustPool): MoveFx {
  live = createMoveFx(scene, dust);
  return live;
}
