import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { Ally } from '../units/ally';
import type { Order, OrderCommand } from '../ai/orders';

/**
 * Ground markers for Form Up / Hold / Charge. Three fixed meshes, one texture each, created
 * once. Nothing is allocated per frame, and nothing draws while there is no squad or no order.
 */
export type CommandMarkers = {
  /** New command at the hero's feet (x, y, z), facing `yaw`. */
  show: (order: OrderCommand, x: number, y: number, z: number, yaw: number) => void;
  /** Per frame. Hides everything unless an order is active and allies exist. */
  update: (dt: number, allies: readonly Ally[], order: Order) => void;
  clear: () => void;
};

type Marker = {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
};

const LIFT = 0.05;
const GOLD = '#e8c56a';
const RED = '#e0483a';

const hasDom = (): boolean => typeof document !== 'undefined';

/** Square canvas texture; `draw` paints white on transparent, colour comes from the material. */
function markerTexture(draw: (ctx: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture | null {
  if (!hasDom()) return null;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  draw(ctx, size);
  return new THREE.CanvasTexture(c);
}

/** Soft ring: three stacked strokes, wide and faint to narrow and bright. */
function ringTexture(): THREE.CanvasTexture | null {
  return markerTexture((ctx, s) => {
    ctx.strokeStyle = '#fff';
    ctx.lineCap = 'round';
    for (const [w, a] of [
      [0.16, 0.18],
      [0.09, 0.4],
      [0.035, 1],
    ] as const) {
      ctx.globalAlpha = a;
      ctx.lineWidth = w * s;
      ctx.beginPath();
      ctx.arc(s / 2, s / 2, s * 0.38, 0, Math.PI * 2);
      ctx.stroke();
    }
  });
}

/** Planted stake: ring, centre pin and four ticks, so it reads as a fixed point. */
function plantedTexture(): THREE.CanvasTexture | null {
  return markerTexture((ctx, s) => {
    const c = s / 2;
    ctx.strokeStyle = '#fff';
    ctx.fillStyle = '#fff';
    ctx.lineWidth = s * 0.05;
    ctx.beginPath();
    ctx.arc(c, c, s * 0.36, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * s * 0.3, c + Math.sin(a) * s * 0.3);
      ctx.lineTo(c + Math.cos(a) * s * 0.48, c + Math.sin(a) * s * 0.48);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(c, c, s * 0.07, 0, Math.PI * 2);
    ctx.fill();
  });
}

/** Forward chevron, apex at the top of the texture (texture top points along the mesh's -Z after the plane is laid flat). */
function chevronTexture(): THREE.CanvasTexture | null {
  return markerTexture((ctx, s) => {
    ctx.fillStyle = '#fff';
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = s * 0.08;
    ctx.beginPath();
    ctx.moveTo(s * 0.5, s * 0.08);
    ctx.lineTo(s * 0.92, s * 0.52);
    ctx.lineTo(s * 0.76, s * 0.52);
    ctx.lineTo(s * 0.5, s * 0.3);
    ctx.lineTo(s * 0.24, s * 0.52);
    ctx.lineTo(s * 0.08, s * 0.52);
    ctx.closePath();
    ctx.fill();
  });
}

function makeMarker(map: THREE.Texture | null, color: string): Marker {
  const material = new THREE.MeshBasicMaterial({
    map,
    color,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    // Pull toward the camera so the ground decal never z-fights the terrain.
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material);
  mesh.visible = false;
  mesh.renderOrder = 2;
  return { mesh, material };
}

export function createCommandMarkers(scene: THREE.Scene): CommandMarkers {
  const cfg = CONFIG.visualSquad;
  const ring = makeMarker(ringTexture(), GOLD);
  const planted = makeMarker(plantedTexture(), GOLD);
  const chevron = makeMarker(chevronTexture(), RED);
  const all = [ring, planted, chevron];
  for (const m of all) scene.add(m.mesh);

  let active: OrderCommand | null = null;
  let age = 0;
  // Follow ring glides; hold and charge stay where they were planted.
  let fx = 0;
  let fy = 0;
  let fz = 0;

  const hideAll = (): void => {
    for (const m of all) m.mesh.visible = false;
    active = null;
  };

  return {
    show(order, x, y, z, yaw) {
      active = order;
      age = 0;
      for (const m of all) m.mesh.visible = false;
      fx = x;
      fy = y;
      fz = z;
      const y0 = y + LIFT;
      if (order === 'follow') {
        ring.mesh.visible = true;
        ring.mesh.position.set(x, y0, z);
        ring.mesh.scale.setScalar(cfg.followDiameterM);
        ring.material.opacity = cfg.followOpacity;
      } else if (order === 'hold') {
        planted.mesh.visible = true;
        planted.mesh.position.set(x, y0, z);
        planted.mesh.scale.setScalar(cfg.holdDiameterM);
        planted.material.opacity = 0.9;
      } else {
        // Texture apex faces -Z before rotation, so yaw + PI points it along the hero's forward.
        chevron.mesh.visible = true;
        chevron.mesh.position.set(x, y0, z);
        chevron.mesh.rotation.y = yaw + Math.PI;
        chevron.mesh.scale.set(cfg.chevronLengthM * 0.6, cfg.chevronLengthM, 1);
        chevron.material.opacity = 1;
      }
    },
    update(dt, allies, order) {
      if (order === 'none' || allies.length === 0) {
        if (active !== null) hideAll();
        return;
      }
      if (active === null) return;
      age += dt;
      // Pop-in multiplier: eases from popScale to 1 over popSec (hold and follow; charge flares itself).
      const pop = age < cfg.popSec ? 1 + (cfg.popScale - 1) * (1 - age / cfg.popSec) ** 2 : 1;

      if (active === 'follow') {
        // Centroid of the live squad, so the ring visibly rides with the allies.
        let cx = 0;
        let cy = 0;
        let cz = 0;
        for (let i = 0; i < allies.length; i++) {
          const p = allies[i]!.body.translation();
          cx += p.x;
          cy += p.y;
          cz += p.z;
        }
        const n = allies.length;
        const k = 1 - Math.exp(-dt * cfg.followLerpPerSec);
        fx += (cx / n - fx) * k;
        fy += (cy / n - CONFIG.party.capsuleHalfHeight - CONFIG.party.capsuleRadius - fy) * k;
        fz += (cz / n - fz) * k;
        ring.mesh.position.set(fx, fy + LIFT, fz);
        ring.mesh.scale.setScalar(cfg.followDiameterM * pop);
      } else if (active === 'hold') {
        const phase = (age * Math.PI * 2) / cfg.holdPulseSec;
        const s = 1 + cfg.holdPulseAmp * Math.sin(phase);
        planted.mesh.scale.setScalar(cfg.holdDiameterM * s * pop);
        planted.material.opacity = 0.7 + 0.25 * Math.sin(phase);
      } else {
        // Charge: flare once at issue, then fade out. Not a persistent marker.
        if (age < cfg.chevronFlareSec) {
          const t = age / cfg.chevronFlareSec;
          const f = cfg.chevronFlareScale - (cfg.chevronFlareScale - 1) * t;
          chevron.mesh.scale.set(cfg.chevronLengthM * 0.6 * f, cfg.chevronLengthM * f, 1);
        } else {
          const fade = 1 - (age - cfg.chevronFlareSec) / cfg.chevronFadeSec;
          if (fade <= 0) {
            hideAll();
            return;
          }
          chevron.material.opacity = fade;
        }
      }
    },
    clear: hideAll,
  };
}
