import * as THREE from 'three';

/**
 * Procedural soft sprites for combat particles. Canvas textures generated once and shared;
 * the pools using them stay one InstancedMesh each. Mirrors `radialBlobTexture` in
 * `rendering/contactShadows.ts`.
 */

/** Flipbook grid: 4 x 4 cells, 16 frames. */
export const FLIPBOOK_COLS = 4;
export const FLIPBOOK_ROWS = 4;
export const FLIPBOOK_FRAMES = FLIPBOOK_COLS * FLIPBOOK_ROWS;

const CELL = 64;

let puffTexture: THREE.CanvasTexture | null = null;
let flipbookTexture: THREE.CanvasTexture | null = null;
let streakTexture: THREE.CanvasTexture | null = null;

/** Headless checks have no DOM; accessors then return null and the material stays untextured. */
const hasDom = (): boolean => typeof document !== 'undefined';

function canvas2d(width: number, height: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c.getContext('2d')!;
}

/** Deterministic PRNG so every boot paints the same flipbook. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One soft white disc: opaque core, feathered edge. Colour comes from the material. */
function softDisc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, a: number): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(255,255,255,${a})`);
  g.addColorStop(0.45, `rgba(255,255,255,${a * 0.55})`);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Round soft puff, 64 px. */
export function softPuffTexture(): THREE.CanvasTexture | null {
  if (!hasDom()) return null;
  if (puffTexture) return puffTexture;
  const ctx = canvas2d(CELL, CELL);
  softDisc(ctx, CELL / 2, CELL / 2, CELL / 2, 1);
  puffTexture = new THREE.CanvasTexture(ctx.canvas);
  return puffTexture;
}

/**
 * 4 x 4 smoke flipbook. Each cell is a different irregular cluster of soft discs, clipped to
 * its cell so neighbours never bleed in. Frame 0 is top-left; the shader reads rows from the top.
 */
export function smokeFlipbookTexture(): THREE.CanvasTexture | null {
  if (!hasDom()) return null;
  if (flipbookTexture) return flipbookTexture;
  const size = CELL * FLIPBOOK_COLS;
  const ctx = canvas2d(size, size);
  const rand = seeded(0x51a0);
  for (let f = 0; f < FLIPBOOK_FRAMES; f++) {
    const ox = (f % FLIPBOOK_COLS) * CELL;
    const oy = Math.floor(f / FLIPBOOK_COLS) * CELL;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, CELL, CELL);
    ctx.clip();
    const lobes = 5 + Math.floor(rand() * 3);
    // Lobes spread around the centre, with a sheared bias so frames read as drifting.
    for (let i = 0; i < lobes; i++) {
      const a = rand() * Math.PI * 2;
      const d = rand() * 0.2 * CELL;
      const x = ox + CELL / 2 + Math.cos(a) * d + (rand() - 0.5) * 6;
      const y = oy + CELL / 2 + Math.sin(a) * d * 0.8 - f * 0.4;
      softDisc(ctx, x, y, CELL * (0.18 + rand() * 0.14), 0.9);
    }
    // A core keeps the silhouette dense enough to read at distance.
    softDisc(ctx, ox + CELL / 2, oy + CELL / 2, CELL * 0.3, 0.9);
    ctx.restore();
  }
  flipbookTexture = new THREE.CanvasTexture(ctx.canvas);
  return flipbookTexture;
}

/** Thin horizontal spark streak: bright core, tapering tails, 128 x 32 px. */
export function sparkStreakTexture(): THREE.CanvasTexture | null {
  if (!hasDom()) return null;
  if (streakTexture) return streakTexture;
  const ctx = canvas2d(128, 32);
  ctx.save();
  ctx.translate(64, 16);
  ctx.scale(3, 0.35);
  softDisc(ctx, 0, 0, 16, 1);
  ctx.restore();
  streakTexture = new THREE.CanvasTexture(ctx.canvas);
  return streakTexture;
}

/**
 * Patches a MeshBasicMaterial so each instance is a camera-facing quad. The instance matrix
 * carries the uniform scale and roll (column 0), so no per-frame quaternion is needed.
 * Pass `frames` to also read a per-instance `aFrame` (vec2 cell offset) for flipbooks.
 */
export function billboardInstanced(material: THREE.Material, frames = false): void {
  material.customProgramCacheKey = () => (frames ? 'juice-billboard-frames' : 'juice-billboard');
  material.onBeforeCompile = (shader) => {
    let vs = shader.vertexShader.replace(
      '#include <project_vertex>',
      `vec2 bbC0 = instanceMatrix[0].xy;
      float bbS = length(bbC0);
      vec2 bbR = bbS > 1e-6 ? bbC0 / bbS : vec2(1.0, 0.0);
      vec2 bbQ = vec2(bbR.x * position.x - bbR.y * position.y, bbR.y * position.x + bbR.x * position.y) * bbS;
      vec4 bbMv = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
      bbMv.xy += bbQ;
      vec4 mvPosition = bbMv; // fog_vertex reads mvPosition after this replaces project_vertex
      gl_Position = projectionMatrix * bbMv;`,
    );
    if (frames) {
      vs = vs
        .replace('#include <common>', '#include <common>\nattribute vec2 aFrame;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = (vMapUv + aFrame) * ' + (1 / FLIPBOOK_COLS).toFixed(6) + ';\n#endif');
    }
    shader.vertexShader = vs;
  };
}
