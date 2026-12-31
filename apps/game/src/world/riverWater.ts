import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { stripCoverageMap, type CoverageMap } from './coverageMap';
import type { HeightSampler } from './types';

const STREAK_N = 64;
let streakTex: THREE.CanvasTexture | null = null;

/**
 * One periodic streak tile, baked once. Lines run along the flow (v), so
 * scrolling v reads as current. Brightness stays near 1, so the water colour holds.
 */
function getStreakTexture(): THREE.CanvasTexture {
  if (streakTex) return streakTex;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = STREAK_N;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('riverWater: 2d context unavailable');
  const img = ctx.createImageData(STREAK_N, STREAK_N);
  for (let y = 0; y < STREAK_N; y++) {
    for (let x = 0; x < STREAK_N; x++) {
      const phase = (2 * Math.PI * 3 * y) / STREAK_N + 2.2 * Math.sin((2 * Math.PI * x) / STREAK_N);
      const g = Math.round(255 * (0.86 + 0.14 * Math.sin(phase)));
      const o = (y * STREAK_N + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = g;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  streakTex = tex;
  return tex;
}

/**
 * Ribbon water surface in the landform meander cut.
 * Y = carved bed (`sampleHeight` at centerline) + small offset — not a tube.
 * Flow is a texture scroll only: no per-frame geometry or allocation.
 */
export function addRiverWater(
  scene: THREE.Scene,
  sampler: HeightSampler,
  map: CoverageMap = stripCoverageMap(),
): THREE.Group {
  const root = new THREE.Group();
  root.name = 'riverWater';
  root.userData.skipCameraCollision = true;
  const river = map.river;
  if (!river) {
    scene.add(root);
    return root;
  }

  const halfW = river.halfWidthM * 0.92;
  const yOff = CONFIG.landform.waterSurfaceOffsetM;
  const segments = 48;
  const zStart = river.waterZ.from;
  const zEnd = river.waterZ.to;
  const vertCount = (segments + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const tileM = CONFIG.landform.waterStreakTileM;
  const indices = new Uint32Array(segments * 6);

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const z = zStart + (zEnd - zStart) * t;
    const cx = river.centreline(z);
    // Bed height from the same heightfield that carved the cut
    const bedY = sampler.sampleHeight(cx, z);
    const y = bedY + yOff;
    const li = i * 2;
    const ri = li + 1;
    positions[li * 3] = cx - halfW;
    positions[li * 3 + 1] = y;
    positions[li * 3 + 2] = z;
    positions[ri * 3] = cx + halfW;
    positions[ri * 3 + 1] = y;
    positions[ri * 3 + 2] = z;
    const v = (zStart - z) / tileM;
    uvs[li * 2] = 0;
    uvs[li * 2 + 1] = v;
    uvs[ri * 2] = 1;
    uvs[ri * 2 + 1] = v;
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    const o = i * 6;
    indices[o] = a;
    indices[o + 1] = c;
    indices[o + 2] = b;
    indices[o + 3] = b;
    indices[o + 4] = c;
    indices[o + 5] = d;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();

  root.add(waterMesh(geo));

  scene.add(root);
  return root;
}

/**
 * Moat ring water: one ribbon per `CoverageMap.moats` entry, open at the gate sector. Same bed
 * rule as the river: the surface sits on the carved bed (`sampleHeight` at the ring) plus offset.
 */
export function addMoatWater(
  scene: THREE.Scene,
  sampler: HeightSampler,
  map: CoverageMap = stripCoverageMap(),
): THREE.Group {
  const root = new THREE.Group();
  root.name = 'moatWater';
  root.userData.skipCameraCollision = true;
  const yOff = CONFIG.landform.waterSurfaceOffsetM;
  const tileM = CONFIG.landform.waterStreakTileM;
  const segments = 96;
  for (const m of map.moats) {
    const a0 = m.gapRad;
    const a1 = Math.PI * 2 - m.gapRad;
    const vertCount = (segments + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices = new Uint32Array(segments * 6);
    // A site outline scales the ring by bearing (see landform's warpToRound); unset means round.
    const scaleAt = (th: number) => map.site?.scale(th) ?? 1;
    const bedY = sampler.sampleHeight(m.x + m.radiusM * scaleAt(0), m.z) + yOff;
    for (let i = 0; i <= segments; i++) {
      const th = a0 + ((a1 - a0) * i) / segments;
      const c = Math.cos(th);
      const s = Math.sin(th);
      const v = (m.radiusM * (th - a0)) / tileM;
      const sc = scaleAt(th);
      for (let k = 0; k < 2; k++) {
        const r = (m.radiusM + (k === 0 ? -1 : 1) * m.halfWidthM * 0.92) * sc;
        const vi = (i * 2 + k) * 3;
        positions[vi] = m.x + r * c;
        positions[vi + 1] = bedY;
        positions[vi + 2] = m.z + r * s;
        uvs[(i * 2 + k) * 2] = k;
        uvs[(i * 2 + k) * 2 + 1] = v;
      }
    }
    for (let i = 0; i < segments; i++) {
      const a = i * 2;
      const o = i * 6;
      indices.set([a, a + 2, a + 1, a + 1, a + 2, a + 3], o);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();
    root.add(waterMesh(geo));
  }
  scene.add(root);
  return root;
}

/** Physical water surface with the flow scroll; shared by the river ribbon and the moat. */
function waterMesh(geo: THREE.BufferGeometry): THREE.Mesh {
  // Physical + env Fresnel: sky/IBL pops at grazing angles; bed still reads through.
  const tex = getStreakTexture();
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x3d6a78,
    map: tex,
    roughness: 0.22,
    metalness: 0.02,
    clearcoat: 0.55,
    clearcoatRoughness: 0.18,
    envMapIntensity: 1.1,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.userData.skipCameraCollision = true;
  // Reduced motion keeps the still water; the scroll is a uv offset, so no geometry changes.
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const speedTiles = CONFIG.landform.waterFlowMps / CONFIG.landform.waterStreakTileM;
    mesh.onBeforeRender = () => {
      tex.offset.y = ((-performance.now() / 1000) * speedTiles) % 1;
    };
  }
  return mesh;
}
