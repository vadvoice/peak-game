import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { riverCenterX } from './landform';
import type { HeightSampler } from './types';

/**
 * Ribbon water surface in the landform meander cut.
 * Y = carved bed (`sampleHeight` at centerline) + small offset — not a tube.
 */
export function addRiverWater(
  scene: THREE.Scene,
  sampler: HeightSampler,
): THREE.Group {
  const root = new THREE.Group();
  root.name = 'riverWater';
  root.userData.skipCameraCollision = true;

  const halfW = CONFIG.landform.riverHalfWidthM * 0.92;
  const yOff = CONFIG.landform.waterSurfaceOffsetM;
  const segments = 48;
  const zStart = 58;
  const zEnd = -50;
  const vertCount = (segments + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const indices = new Uint32Array(segments * 6);

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const z = zStart + (zEnd - zStart) * t;
    const cx = riverCenterX(z);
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
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();

  // Physical + env Fresnel: sky/IBL pops at grazing angles; bed still reads through.
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x3d6a78,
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
  root.add(mesh);

  scene.add(root);
  return root;
}
