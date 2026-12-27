import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { softPuffTexture } from './softSprites';

/**
 * Shared glow pieces for the berserk look: a rising light column (summon ritual), a ground flash
 * at the spirit's landing, and a halo sprite around the hero (aura). Each is one additive draw.
 * Textures are painted once from canvas (pattern in softSprites.ts). Visual only; tunables in
 * CONFIG.visualBerserk.
 */

const COLUMN_W = 64;
const COLUMN_H = 256;
const TAU = Math.PI * 2;

let columnTexture: THREE.CanvasTexture | null = null;

/** Tall soft oval, bright at the core and feathered to nothing at the edges. Null without a DOM. */
function columnGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (columnTexture) return columnTexture;
  const canvas = document.createElement('canvas');
  canvas.width = COLUMN_W;
  canvas.height = COLUMN_H;
  const ctx = canvas.getContext('2d')!;
  const stretch = COLUMN_H / COLUMN_W;
  // Radial gradient in a vertically stretched space: an oval, not a circle.
  ctx.translate(COLUMN_W / 2, COLUMN_H / 2);
  ctx.scale(1, stretch);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, COLUMN_W / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-COLUMN_W / 2, -COLUMN_W / 2, COLUMN_W, COLUMN_W);
  columnTexture = new THREE.CanvasTexture(canvas);
  return columnTexture;
}

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

export type RitualColumn = {
  /** p: summon progress 0..1; t: summon seconds (for the pulse). Reduced motion: static. */
  update(p: number, t: number, reduced: boolean): void;
  /** Hides the column (summon over). */
  hide(): void;
  dispose(): void;
  readonly sprite: THREE.Sprite;
};

/**
 * Light column rising from the feet over the charge. Anchored at its bottom edge, so it grows up
 * out of the sigil and tightens (narrows) as the charge completes.
 */
export function createRitualColumn(color: number): RitualColumn {
  const cfg = CONFIG.visualBerserk;
  const material = new THREE.SpriteMaterial({
    map: columnGlowTexture(),
    color,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.center.set(0.5, 0);
  sprite.raycast = () => {};
  sprite.userData.skipCameraCollision = true;
  sprite.visible = false;

  return {
    sprite,
    update(p, t, reduced) {
      const k = easeOutCubic(p);
      const width = cfg.ritualColumnRadiusM * 2 * THREE.MathUtils.lerp(1.6, 1, k);
      sprite.scale.set(width, cfg.ritualColumnHeightM * k, 1);
      const pulse = reduced ? 1 : 0.8 + 0.2 * Math.sin(TAU * cfg.ritualPulseHz * t);
      material.opacity = cfg.ritualColumnOpacity * p * pulse;
      sprite.visible = p > 0;
    },
    hide() {
      sprite.visible = false;
    },
    dispose() {
      sprite.removeFromParent();
      material.dispose();
    },
  };
}

export type GroundFlash = {
  /** Lights the flash at (x, y, z) on the ground. Reuses the single mesh. */
  trigger(x: number, y: number, z: number): void;
  update(dt: number): void;
  dispose(): void;
};

/** One flat soft disc on the ground that expands and fades over `flashSec`. */
export function createGroundFlash(scene: THREE.Object3D, color: number): GroundFlash {
  const cfg = CONFIG.visualBerserk;
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    map: softPuffTexture(),
    color,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.renderOrder = 7;
  mesh.raycast = () => {};
  mesh.userData.skipCameraCollision = true;
  mesh.visible = false;
  scene.add(mesh);
  let life = 0;

  return {
    trigger(x, y, z) {
      mesh.position.set(x, y + 0.03, z);
      life = 1;
      mesh.visible = true;
    },
    update(dt) {
      if (life <= 0) return;
      life = Math.max(0, life - dt / cfg.flashSec);
      if (life === 0) {
        mesh.visible = false;
        return;
      }
      const grow = easeOutCubic(1 - life);
      mesh.scale.setScalar(2 * cfg.flashRadiusM * THREE.MathUtils.lerp(0.4, 1, grow));
      material.opacity = cfg.flashOpacity * life;
    },
    dispose() {
      mesh.removeFromParent();
      geo.dispose();
      material.dispose();
    },
  };
}

export type AuraHalo = {
  /** Places and drives the halo. `level` 0..1 is the aura's fade; `t` is the seconds clock. */
  update(x: number, y: number, z: number, level: number, t: number, reduced: boolean): void;
  dispose(): void;
};

/** One soft sprite behind the hero's body. A single draw, no per-frame allocation. */
export function createAuraHalo(scene: THREE.Object3D, color: number): AuraHalo {
  const cfg = CONFIG.visualBerserk;
  const material = new THREE.SpriteMaterial({
    map: softPuffTexture(),
    color,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.setScalar(cfg.haloRadiusM * 2);
  sprite.raycast = () => {};
  sprite.userData.skipCameraCollision = true;
  sprite.visible = false;
  scene.add(sprite);

  return {
    update(x, y, z, level, t, reduced) {
      sprite.position.set(x, y, z);
      sprite.visible = level > 0.001;
      if (!sprite.visible) return;
      const pulse = reduced ? 1 : 0.8 + 0.2 * Math.sin(TAU * cfg.haloPulseHz * t);
      material.opacity = cfg.haloOpacity * level * pulse;
    },
    dispose() {
      sprite.removeFromParent();
      material.dispose();
    },
  };
}
