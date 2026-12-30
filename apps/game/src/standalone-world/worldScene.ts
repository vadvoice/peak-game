// Standalone world builder for world.html. Pure scene construction: no DOM, no renderer.
import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { addFarRing } from '../world/farRing';

const cfg = CONFIG.standaloneWorld;

export type StandaloneWorld = {
  scene: THREE.Scene;
  /** Vertex heights of the terrain grid (for checks). */
  heights: Float32Array;
  /** Hill count in the far ring InstancedMesh. */
  farCount: number;
  /** Mesh objects in the scene = draw calls per frame. */
  drawCalls: number;
  triangles: number;
  dispose(): void;
};

/** Integer lattice hash to [0, 1). */
function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1). */
function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/** Octave sum of value noise, normalised to [0, 1). */
function fbm(x: number, z: number, seed: number): number {
  let sum = 0;
  let norm = 0;
  let amp = 0.5;
  let freq = 1;
  for (let o = 0; o < cfg.terrainOctaves; o += 1) {
    sum += amp * valueNoise(x * freq, z * freq, seed + o * 101);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/** Terrain height (m, >= 0) at world x,z; eases to 0 at the square edge so the haze disc meets it. */
export function terrainHeightAt(x: number, z: number, seed: number): number {
  const half = cfg.terrainSizeM / 2;
  const t = Math.min(1, Math.max(0, Math.min(half - Math.abs(x), half - Math.abs(z)) / cfg.terrainEdgeFadeM));
  const edge = t * t * (3 - 2 * t);
  return cfg.terrainHeightM * fbm(x / cfg.terrainNoiseCellM, z / cfg.terrainNoiseCellM, seed) * edge;
}

/** Builds terrain + far hill ring + haze disc for a seed. Three meshes total, no physics. */
export function buildStandaloneWorld(seed: number): StandaloneWorld {
  const scene = new THREE.Scene();
  const fogColor = new THREE.Color(cfg.fogColor);
  scene.background = fogColor.clone();
  scene.fog = new THREE.Fog(cfg.fogColor, cfg.fogNearM, cfg.fogFarM);
  scene.add(new THREE.AmbientLight(0xffffff, cfg.ambientIntensity));
  const sun = new THREE.DirectionalLight(cfg.sunColor, cfg.sunIntensity);
  sun.position.set(cfg.sunDirection.x, cfg.sunDirection.y, cfg.sunDirection.z);
  scene.add(sun);

  // Terrain: one PlaneGeometry grid lying on XZ, heights and vertex colours only.
  const terrainGeo = new THREE.PlaneGeometry(cfg.terrainSizeM, cfg.terrainSizeM, cfg.terrainSegments, cfg.terrainSegments);
  terrainGeo.rotateX(-Math.PI / 2);
  const pos = terrainGeo.attributes.position;
  const heights = new Float32Array(pos.count);
  const colors = new Float32Array(pos.count * 3);
  const low = new THREE.Color(cfg.terrainLowColor);
  const high = new THREE.Color(cfg.terrainHighColor);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const h = terrainHeightAt(pos.getX(i), pos.getZ(i), seed);
    pos.setY(i, h);
    heights[i] = h;
    c.copy(low).lerp(high, h / cfg.terrainHeightM);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
  const terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  scene.add(new THREE.Mesh(terrainGeo, terrainMat));

  const far = addFarRing(scene, seed, fogColor);

  // Haze: one flat disc under the terrain, in fog colour, so the edge dissolves into the horizon.
  const hazeGeo = new THREE.CircleGeometry(cfg.hazeRadiusM, cfg.hazeSegments);
  hazeGeo.rotateX(-Math.PI / 2);
  const hazeMat = new THREE.MeshBasicMaterial({ color: cfg.fogColor });
  const haze = new THREE.Mesh(hazeGeo, hazeMat);
  haze.position.y = cfg.hazeHeightM;
  scene.add(haze);

  let meshes = 0;
  let triangles = 0;
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    meshes += 1;
    const geo = o.geometry;
    const tris = (geo.index?.count ?? geo.attributes.position.count) / 3;
    triangles += o instanceof THREE.InstancedMesh ? tris * o.count : tris;
  });

  return {
    scene,
    heights,
    farCount: far.count,
    drawCalls: meshes,
    triangles,
    dispose(): void {
      terrainGeo.dispose();
      terrainMat.dispose();
      far.dispose();
      hazeGeo.dispose();
      hazeMat.dispose();
    },
  };
}
