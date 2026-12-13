import * as THREE from 'three';
import { CONFIG, targetHeightFor } from '@peak/game-config';
import { enableShadows, loadGltf, placeProp, tintWarmAmber } from '../assets/loadGltf';
import type { PhysicsWorld } from '../physics/world';
import { addLocalTableCollider } from './staticColliders';

const _dummy = new THREE.Object3D();
const _amber = new THREE.Color(0xc47828);

function firstMesh(root: THREE.Object3D): THREE.Mesh | null {
  let found: THREE.Mesh | null = null;
  root.traverse((obj) => {
    if (!found && obj instanceof THREE.Mesh) found = obj;
  });
  return found;
}

function amberMaterial(src: THREE.Material): THREE.Material {
  const mat = src.clone();
  if ('color' in mat && mat.color instanceof THREE.Color) {
    const h = { h: 0, s: 0, l: 0 };
    mat.color.getHSL(h);
    if (h.h > 0.15 && h.h < 0.55) {
      mat.color.lerp(_amber, 0.65);
    } else {
      mat.color.lerp(_amber, 0.28);
    }
  }
  if ('roughness' in mat && typeof mat.roughness === 'number') {
    mat.roughness = Math.max(mat.roughness, 0.85);
  }
  return mat;
}

/**
 * Instanced Kenney grass / leaf clumps along the path verge
 * (replaces Stage-1 cone placeholders).
 */
export async function addGrassClumps(
  scene: THREE.Scene,
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'grassClumps';
  root.userData.skipCameraCollision = true;

  const [grassGltf, largeGltf, leafsGltf, bushGltf, bushLargeGltf] =
    await Promise.all([
      loadGltf('/models/nature/grass.glb'),
      loadGltf('/models/nature/grass_large.glb'),
      loadGltf('/models/nature/grass_leafs.glb'),
      loadGltf('/models/nature/plant_bush.glb'),
      loadGltf('/models/nature/plant_bushLarge.glb'),
    ]);

  const grassH = targetHeightFor('shipped-grass', CONFIG.world);
  const sources: Array<{ scene: THREE.Object3D; count: number; h: number }> = [
    { scene: grassGltf.scene, count: 90, h: grassH },
    { scene: largeGltf.scene, count: 50, h: grassH * 1.15 },
    { scene: leafsGltf.scene, count: 40, h: grassH * 0.9 },
    { scene: bushGltf.scene, count: 28, h: grassH * 1.6 },
    { scene: bushLargeGltf.scene, count: 16, h: grassH * 2.2 },
  ];

  let seed = 17;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (const src of sources) {
    const mesh = firstMesh(src.scene);
    if (!mesh) continue;
    const geo = mesh.geometry;
    const mat = amberMaterial(
      Array.isArray(mesh.material) ? mesh.material[0]! : mesh.material,
    );
    const instanced = new THREE.InstancedMesh(geo, mat, src.count);
    instanced.castShadow = true;
    instanced.receiveShadow = true;
    instanced.userData.skipCameraCollision = true;

    // Fit native height → target once, then bake into instance scales
    const probe = src.scene.clone(true);
    placeProp(probe, { targetHeight: src.h });
    const baseScale = probe.scale.x;

    for (let i = 0; i < src.count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const along = (i / src.count) * 52 - 10;
      const lateral = side * (3.2 + (i % 9) * 0.45 + rand() * 2.4);
      _dummy.position.set(
        lateral + (rand() - 0.5) * 0.8,
        0,
        along + (rand() - 0.5) * 1.2,
      );
      _dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const s = baseScale * (0.75 + rand() * 0.7);
      _dummy.scale.set(s, s * (0.85 + rand() * 0.35), s);
      _dummy.updateMatrix();
      instanced.setMatrixAt(i, _dummy.matrix);
    }
    instanced.instanceMatrix.needsUpdate = true;
    root.add(instanced);
  }

  scene.add(root);
  return root;
}

type TreeKind =
  | 'oak'
  | 'thin'
  | 'cone'
  | 'fat'
  | 'tall'
  | 'simple'
  | 'detailed';

type RockKind = 'smallA' | 'smallB' | 'largeA';

/** Dense Kenney tree masses + rocks — FG frames, mid verge, fogged rear mass. */
export async function addNatureKitProps(
  physics: PhysicsWorld,
  scene: THREE.Scene,
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'natureKit';
  root.userData.skipCameraCollision = true;

  const [
    oakGltf,
    thinGltf,
    coneGltf,
    fatGltf,
    tallGltf,
    simpleGltf,
    detailedGltf,
    rockAGltf,
    rockBGltf,
    rockLargeGltf,
  ] = await Promise.all([
    loadGltf('/models/nature/tree_oak_fall.glb'),
    loadGltf('/models/nature/tree_thin_fall.glb'),
    loadGltf('/models/nature/tree_cone_fall.glb'),
    loadGltf('/models/nature/tree_fat_fall.glb'),
    loadGltf('/models/nature/tree_tall_fall.glb'),
    loadGltf('/models/nature/tree_simple_fall.glb'),
    loadGltf('/models/nature/tree_detailed_fall.glb'),
    loadGltf('/models/nature/rock_smallA.glb'),
    loadGltf('/models/nature/rock_smallB.glb'),
    loadGltf('/models/nature/rock_largeA.glb'),
  ]);

  const scenes: Record<TreeKind | RockKind, THREE.Object3D> = {
    oak: oakGltf.scene,
    thin: thinGltf.scene,
    cone: coneGltf.scene,
    fat: fatGltf.scene,
    tall: tallGltf.scene,
    simple: simpleGltf.scene,
    detailed: detailedGltf.scene,
    smallA: rockAGltf.scene,
    smallB: rockBGltf.scene,
    largeA: rockLargeGltf.scene,
  };

  const { treeCanopyMin, treeCanopyMax, rockHeight } = CONFIG.world;
  const canopySpan = treeCanopyMax - treeCanopyMin;

  const trees: Array<{
    kind: TreeKind;
    x: number;
    z: number;
    canopyT: number;
    rotY: number;
  }> = [
    // Dark foreground frames (behind camera / near spawn)
    { kind: 'tall', x: -9.5, z: 16, canopyT: 0.95, rotY: 0.3 },
    { kind: 'fat', x: 10.2, z: 15, canopyT: 0.8, rotY: 1.4 },
    { kind: 'oak', x: -11.5, z: 12, canopyT: 0.7, rotY: 2.1 },
    { kind: 'detailed', x: 12.0, z: 11, canopyT: 0.85, rotY: 0.6 },
    { kind: 'cone', x: -8.0, z: 18, canopyT: 0.55, rotY: 1.0 },
    { kind: 'thin', x: 8.5, z: 17.5, canopyT: 0.6, rotY: 2.5 },
    // Mid path verge masses
    { kind: 'oak', x: -7.2, z: 4, canopyT: 0.4, rotY: 0.5 },
    { kind: 'simple', x: 7.8, z: 3, canopyT: 0.5, rotY: 1.2 },
    { kind: 'fat', x: -9.0, z: -1, canopyT: 0.65, rotY: 2.0 },
    { kind: 'tall', x: 9.5, z: -3, canopyT: 0.75, rotY: 0.2 },
    { kind: 'cone', x: -8.5, z: -7, canopyT: 0.35, rotY: 1.7 },
    { kind: 'detailed', x: 8.8, z: -8, canopyT: 0.45, rotY: 2.8 },
    { kind: 'oak', x: -10.5, z: -11, canopyT: 0.55, rotY: 0.9 },
    { kind: 'thin', x: 10.0, z: -13, canopyT: 0.4, rotY: 1.5 },
    { kind: 'fat', x: -9.2, z: -16, canopyT: 0.7, rotY: 2.3 },
    { kind: 'simple', x: 9.8, z: -17, canopyT: 0.5, rotY: 0.4 },
    { kind: 'tall', x: -11.0, z: -20, canopyT: 0.85, rotY: 1.1 },
    { kind: 'cone', x: 11.2, z: -21, canopyT: 0.6, rotY: 2.6 },
    // Gate / fort framing + fogged rear mass
    { kind: 'oak', x: -13.5, z: -24, canopyT: 0.5, rotY: 0.7 },
    { kind: 'detailed', x: 13.0, z: -25, canopyT: 0.55, rotY: 1.9 },
    { kind: 'fat', x: -10.0, z: -29, canopyT: 0.45, rotY: 0.3 },
    { kind: 'tall', x: 10.5, z: -30, canopyT: 0.9, rotY: 2.2 },
    { kind: 'simple', x: -14.0, z: -32, canopyT: 0.35, rotY: 1.4 },
    { kind: 'cone', x: 14.5, z: -33, canopyT: 0.4, rotY: 0.8 },
    { kind: 'thin', x: -6.5, z: -36, canopyT: 0.3, rotY: 2.0 },
    { kind: 'oak', x: 7.0, z: -37, canopyT: 0.25, rotY: 1.0 },
  ];

  const rocks: Array<{
    kind: RockKind;
    x: number;
    z: number;
    h: number;
    rotY: number;
  }> = [
    // FG dark frames
    { kind: 'largeA', x: -5.5, z: 14, h: rockHeight * 1.8, rotY: 0.4 },
    { kind: 'largeA', x: 6.2, z: 13.5, h: rockHeight * 1.6, rotY: 1.7 },
    { kind: 'smallA', x: -4.0, z: 11, h: rockHeight, rotY: 0.2 },
    // Mid verge
    { kind: 'smallB', x: -3.6, z: -2, h: rockHeight * 0.9, rotY: 0.9 },
    { kind: 'smallA', x: 4.0, z: -9, h: rockHeight, rotY: 1.3 },
    { kind: 'smallB', x: -4.5, z: -14, h: rockHeight * 1.1, rotY: 2.0 },
    { kind: 'largeA', x: 5.5, z: -19, h: rockHeight * 1.4, rotY: 0.6 },
    { kind: 'smallA', x: -5.2, z: -23, h: rockHeight, rotY: 1.5 },
  ];

  for (const p of trees) {
    const inst = scenes[p.kind].clone(true);
    enableShadows(inst);
    const targetHeight = treeCanopyMin + canopySpan * p.canopyT;
    inst.rotation.y = p.rotY;
    placeProp(inst, { targetHeight });
    inst.position.x += p.x;
    inst.position.z += p.z;
    root.add(inst);
    // Trunk capsule only — canopy/grass have no collider
    addLocalTableCollider(
      physics,
      'prop-tree-trunk',
      p.x,
      p.z,
      p.rotY,
      targetHeight / treeCanopyMin,
    );
  }

  for (const r of rocks) {
    const inst = scenes[r.kind].clone(true);
    enableShadows(inst);
    inst.rotation.y = r.rotY;
    placeProp(inst, { targetHeight: r.h });
    inst.position.x += r.x;
    inst.position.z += r.z;
    root.add(inst);
  }

  tintWarmAmber(root);
  scene.add(root);
  return root;
}
