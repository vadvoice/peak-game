// Far hill ring: one InstancedMesh of low-poly hill hemispheres on an ellipse past the terrain.
// Shared by the standalone world (`standalone-world/worldScene.ts`) and generated maps
// (`mission/build/terrain.ts`). Tunables: `CONFIG.standaloneWorld.farRing*`.
import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

const cfg = CONFIG.standaloneWorld;
const TAU = Math.PI * 2;

export type FarRing = {
  mesh: THREE.InstancedMesh;
  count: number;
  dispose(): void;
};

/** Mulberry32: deterministic PRNG from a 32-bit seed. */
export function makeRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Adds the far ring to `scene` for `seed`; hill colour is the base colour mixed toward `fogColor`. */
export function addFarRing(scene: THREE.Scene, seed: number, fogColor: THREE.Color): FarRing {
  const rand = makeRand(seed);
  const farGeo = new THREE.SphereGeometry(
    1,
    cfg.farRingWidthSegments,
    cfg.farRingHeightSegments,
    0,
    TAU,
    0,
    Math.PI / 2,
  );
  const farMat = new THREE.MeshLambertMaterial();
  const far = new THREE.InstancedMesh(farGeo, farMat, cfg.farRingCount);
  const base = new THREE.Color(cfg.farRingColor).lerp(fogColor, cfg.farRingFogMix);
  const dummy = new THREE.Object3D();
  const c = new THREE.Color();
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
  for (let i = 0; i < cfg.farRingCount; i += 1) {
    const angle = ((i + rand()) / cfg.farRingCount) * TAU;
    const r = lerp(cfg.farRingInnerRadiusM, cfg.farRingOuterRadiusM, rand());
    const w = lerp(cfg.farRingMinWidthM, cfg.farRingMaxWidthM, rand());
    const hgt = lerp(cfg.farRingMinHeightM, cfg.farRingMaxHeightM, rand());
    dummy.position.set(Math.cos(angle) * r, cfg.farRingBaseY, Math.sin(angle) * r * cfg.farRingAspect);
    dummy.scale.set(w, hgt, w);
    dummy.updateMatrix();
    far.setMatrixAt(i, dummy.matrix);
    far.setColorAt(i, c.copy(base).multiplyScalar(0.85 + 0.3 * rand()));
  }
  scene.add(far);
  return {
    mesh: far,
    count: cfg.farRingCount,
    dispose(): void {
      farGeo.dispose();
      farMat.dispose();
    },
  };
}
