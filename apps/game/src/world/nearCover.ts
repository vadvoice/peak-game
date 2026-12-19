import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { nearCoverDensity } from './groundPaint';
import type { HeightSampler } from './types';

export type NearCover = {
  update(heroX: number, heroZ: number, sampler: HeightSampler): void;
};

const _dummy = new THREE.Object3D();
const _hidden = new THREE.Matrix4().makeScale(0, 0, 0);

function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Two crossed cards, feet at y=0. */
function makeBladeGeometry(heightM: number): THREE.BufferGeometry {
  const w = heightM * 0.34;
  const h = heightM;
  const positions = new Float32Array([
    -w, 0, 0, w, 0, 0, w, h, 0, -w, h, 0,
    0, 0, -w, 0, 0, w, 0, h, w, 0, h, -w,
  ]);
  const normals = new Float32Array([
    0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
    1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0,
  ]);
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);
  const indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Instanced near-camera blades. Non-solid; density LOD around the Hetman.
 * Wind sway is deferred.
 */
export function createNearCover(scene: THREE.Scene): NearCover {
  const cfg = CONFIG.nearCover;
  const maxInstances = Math.max(1, Math.floor(cfg.maxInstances));
  const fadeR = Math.max(cfg.fullRadiusM + 0.5, cfg.fadeRadiusM);
  const fullR = Math.max(1, cfg.fullRadiusM);
  const bladeH = Math.max(0.08, cfg.bladeHeightM);

  const geo = makeBladeGeometry(bladeH);
  const mat = new THREE.MeshStandardMaterial({
    color: CONFIG.groundPaint.grassColor,
    roughness: 0.92,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, maxInstances);
  mesh.name = 'nearCover';
  mesh.castShadow = Boolean(cfg.castShadow);
  mesh.receiveShadow = true;
  mesh.frustumCulled = true;
  mesh.userData.skipCameraCollision = true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  scene.add(mesh);

  // Pack the 700-cap inside the full radius so feet read; fade band uses leftovers.
  const cell = Math.max(
    0.55,
    Math.sqrt((Math.PI * fullR * fullR) / (maxInstances * 0.9)),
  );

  let lastX = Number.POSITIVE_INFINITY;
  let lastZ = Number.POSITIVE_INFINITY;

  const hideRest = (from: number): void => {
    for (let i = from; i < maxInstances; i++) {
      mesh.setMatrixAt(i, _hidden);
    }
  };

  return {
    update(heroX: number, heroZ: number, sampler: HeightSampler): void {
      const dx = heroX - lastX;
      const dz = heroZ - lastZ;
      if (dx * dx + dz * dz < 0.16 && mesh.count > 0) return;
      lastX = heroX;
      lastZ = heroZ;

      const i0 = Math.round(heroX / cell);
      const j0 = Math.round(heroZ / cell);
      const reach = Math.ceil(fadeR / cell) + 1;

      let placed = 0;
      for (let ring = 0; ring <= reach && placed < maxInstances; ring++) {
        for (let ix = i0 - ring; ix <= i0 + ring && placed < maxInstances; ix++) {
          for (let iz = j0 - ring; iz <= j0 + ring && placed < maxInstances; iz++) {
            if (
              ring > 0 &&
              Math.abs(ix - i0) !== ring &&
              Math.abs(iz - j0) !== ring
            ) {
              continue;
            }
            const jx = (hash2(ix, iz) - 0.5) * cell * 0.82;
            const jz = (hash2(ix + 19, iz - 7) - 0.5) * cell * 0.82;
            const x = (ix + 0.5) * cell + jx;
            const z = (iz + 0.5) * cell + jz;
            const dist = Math.hypot(x - heroX, z - heroZ);
            if (dist > fadeR) continue;

            const fade =
              dist <= fullR ? 1 : 1 - smoothstep(fullR, fadeR, dist);
            if (fade < 0.04) continue;

            const density = nearCoverDensity(x, z);
            if (hash2(ix * 3, iz * 5) > density) continue;

            const yaw = hash2(ix - 4, iz + 11) * Math.PI * 2;
            const scale =
              (0.78 + hash2(ix + 2, iz + 8) * 0.4) * (0.35 + 0.65 * fade);
            const y = sampler.sampleHeight(x, z);
            _dummy.position.set(x, y, z);
            _dummy.rotation.set(0, yaw, 0);
            _dummy.scale.set(scale, scale * (0.85 + fade * 0.15), scale);
            _dummy.updateMatrix();
            mesh.setMatrixAt(placed, _dummy.matrix);
            placed++;
          }
        }
      }

      hideRest(placed);
      mesh.count = placed;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    },
  };
}
