import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { HeightSampler } from '../world/types';

/**
 * Ground marks (blood pools) left where hostiles die. A fixed pool of flat discs,
 * recycled oldest-first, so a long fight never allocates or grows the scene.
 */
export type GroundDecals = {
  /** Drops a pool at (x, z). radiusScale multiplies CONFIG radius; a small random jitter is added. */
  spawn(x: number, z: number, radiusScale?: number, variant?: DecalVariant): void;
  /** Ages live pools, fades the last 20% of their life, hides them at the end. */
  update(dt: number): void;
  dispose(): void;
};

const FADE_START = 0.8;
const POOL_OPACITY = 0.85;
// Lifts the disc off the ground; polygonOffset handles the rest of the z-fight.
const GROUND_LIFT = 0.02;
const TEX_SIZE = 128;

export type DecalVariant = 'blood' | 'scorch';
const POOL_RGB: Record<DecalVariant, [number, number, number]> = {
  blood: [96, 10, 12],
  scorch: [44, 40, 38],
};
const poolTextures: Partial<Record<DecalVariant, THREE.CanvasTexture>> = {};

/** Irregular soft-edged pool, drawn once per variant from a fixed seed so it looks the same every load. */
function poolTexture(variant: DecalVariant): THREE.CanvasTexture {
  const cached = poolTextures[variant];
  if (cached) return cached;
  const [r0, g0, b0] = POOL_RGB[variant];
  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const ctx = canvas.getContext('2d')!;
  const c = TEX_SIZE / 2;
  let seed = 0x9e3779b9;
  const rand = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Stacked jittered rings: each outer ring is fainter, which gives a soft, uneven edge.
  const lobes = 9;
  const radii: number[] = [];
  for (let i = 0; i < lobes; i++) radii.push(0.8 + rand() * 0.2);
  for (let layer = 0; layer < 6; layer++) {
    const k = 1 - layer * 0.12;
    const alpha = layer === 0 ? 0.35 : 0.22;
    ctx.fillStyle = `rgba(${r0 - layer * 6},${g0 - layer},${b0 - layer},${alpha})`;
    ctx.beginPath();
    const steps = 48;
    for (let s = 0; s <= steps; s++) {
      const a = (s / steps) * Math.PI * 2;
      const lobe = radii[Math.floor((s / steps) * lobes) % lobes];
      const wobble = 0.12 * Math.sin(a * 3 + layer) + 0.06 * Math.sin(a * 5 + 1.3);
      const r = (c - 6) * k * (lobe + wobble);
      const x = c + Math.cos(a) * r;
      const y = c + Math.sin(a) * r;
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  poolTextures[variant] = tex;
  return tex;
}

let current: GroundDecals | null = null;

/** The live decal system, or null before bootstrap / after dispose. Call sites use `?.`. */
export function currentGroundDecals(): GroundDecals | null {
  return current;
}

export function createGroundDecals(scene: THREE.Object3D, sampler: HeightSampler): GroundDecals {
  const max = CONFIG.visualPass.groundDecalMax;
  const life = CONFIG.visualPass.groundDecalLifeSec;
  const baseRadius = CONFIG.visualPass.groundDecalRadiusM;
  const maps: Record<DecalVariant, THREE.CanvasTexture> = {
    blood: poolTexture('blood'),
    scorch: poolTexture('scorch'),
  };
  // Unit disc lying flat; per-pool scale sets the radius.
  const geo = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);

  const meshes: THREE.Mesh[] = [];
  const ages = new Float32Array(max);
  const live = new Uint8Array(max);
  for (let i = 0; i < max; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: maps.blood,
      transparent: true,
      opacity: POOL_OPACITY,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 1;
    mesh.visible = false;
    mesh.userData.skipCameraCollision = true;
    scene.add(mesh);
    meshes.push(mesh);
  }

  let next = 0;

  const api: GroundDecals = {
    spawn(x, z, radiusScale = 1, variant = 'blood') {
      const i = next;
      next = (next + 1) % max;
      const mesh = meshes[i];
      const r = baseRadius * radiusScale * (0.8 + Math.random() * 0.4);
      // shortcut: flat decal, floats on steep slopes; DecalGeometry on terrain mesh later
      mesh.position.set(x, sampler.sampleHeight(x, z) + GROUND_LIFT, z);
      mesh.scale.set(r, 1, r);
      mesh.rotation.y = Math.random() * Math.PI * 2;
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.map = maps[variant];
      mat.opacity = POOL_OPACITY;
      mesh.visible = true;
      ages[i] = 0;
      live[i] = 1;
    },
    update(dt) {
      for (let i = 0; i < max; i++) {
        if (!live[i]) continue;
        ages[i] += dt;
        const t = ages[i] / life;
        const mesh = meshes[i];
        if (t >= 1) {
          live[i] = 0;
          mesh.visible = false;
        } else if (t > FADE_START) {
          const f = (t - FADE_START) / (1 - FADE_START);
          (mesh.material as THREE.MeshBasicMaterial).opacity = POOL_OPACITY * (1 - f);
        }
      }
    },
    dispose() {
      for (const mesh of meshes) {
        scene.remove(mesh);
        (mesh.material as THREE.Material).dispose();
      }
      geo.dispose();
      if (current === api) current = null;
    },
  };
  current = api;
  return api;
}
