import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { cloneGltfScene, enableShadows, fitHeight, loadGltf } from '../../assets/loadGltf';
import { BALL_GEOM, BALL_MAT, BALL_R, markNoCollide } from './cannonModel';

/**
 * Gun post emplacement, built only from existing models: Kenney Castle wall, rock and log pieces (all
 * share Textures/colormap.png beside them), and the shipped Quaternius barrel and bucket (Kenney has
 * neither). Built in cannon-local space: the cannon's home is the origin, the barrel points along +Z. The
 * returned group sits at `at` with rotation `yaw`, so pass the cannon's home x/z and its rest yaw (the
 * flanks then frame the barrel). Keep the
 * rear stand point (0, 0, -1.5) clear: nothing within 1.2 m of it, and the muzzle lane (|x| < 1.2 at
 * z > 0) open.
 *
 * Each element is its own part (cannon.ts): one collider box and one mesh, measured from the placed
 * model, so a hit on one piece never takes out its neighbour.
 */

export type GunPostElement = {
  name: string;
  /** 'wall' takes CONFIG.cannon.postWallHp, 'prop' takes postPropHp. */
  kind: 'wall' | 'prop';
  root: THREE.Object3D;
  /** Centre and half size of the element's box, in post-group space. */
  center: THREE.Vector3;
  halfExtents: THREE.Vector3;
};

export type GunPostAssets = { wall: GLTF; rock: GLTF; log: GLTF; barrel: GLTF; bucket: GLTF };

/** A rammer is one log stood on end. The log's native length (its z extent) is stretched to this height. */
const RAMMER_LEN_M = 1.6;

export async function loadGunPostAssets(): Promise<GunPostAssets> {
  const [wall, rock, log, barrel, bucket] = await Promise.all([
    loadGltf('/models/destruction/post/wall-narrow.glb'),
    loadGltf('/models/destruction/post/rocks-large.glb'),
    loadGltf('/models/destruction/post/tree-log.glb'),
    loadGltf('/models/props/Barrel.gltf'),
    loadGltf('/models/props/Bucket_Wooden_1.gltf'),
  ]);
  return { wall, rock, log, barrel, bucket };
}

/** Puts the feet on the ground at (x, z) with the box centre there. Returns the box, post-group space. */
function seat(root: THREE.Object3D, x: number, z: number): THREE.Box3 {
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(root);
  const c = b.getCenter(new THREE.Vector3());
  root.position.set(x - c.x, -b.min.y, z - c.z);
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(root);
}

function element(
  name: string,
  kind: GunPostElement['kind'],
  root: THREE.Object3D,
  x: number,
  z: number,
): GunPostElement {
  const box = seat(root, x, z);
  enableShadows(root);
  return {
    name,
    kind,
    root,
    center: box.getCenter(new THREE.Vector3()),
    halfExtents: box.getSize(new THREE.Vector3()).multiplyScalar(0.5),
  };
}

/** A log stood on end and leaning back against the flank: a rammer. The log is stretched along its length only. */
function rammerRoot(log: THREE.Object3D): THREE.Object3D {
  const shaft = cloneGltfScene(log);
  const len = new THREE.Box3().setFromObject(shaft).getSize(new THREE.Vector3()).z;
  shaft.scale.z = RAMMER_LEN_M / len;
  const upright = new THREE.Group();
  upright.rotation.x = Math.PI / 2;
  upright.add(shaft);
  const lean = new THREE.Group();
  lean.rotation.z = -0.25;
  lean.add(upright);
  return lean;
}

/** A loose ball stack: three on the ground and one on top, as one part. */
function ballStackRoot(): THREE.Object3D {
  const stack = new THREE.Group();
  for (const [dx, dy, dz] of [
    [0, BALL_R, 0],
    [0.32, BALL_R, 0],
    [0.16, BALL_R, 0.277],
    [0.16, BALL_R + 0.26, 0.092],
  ] as const) {
    const m = new THREE.Mesh(BALL_GEOM, BALL_MAT);
    m.position.set(dx, dy, dz);
    stack.add(m);
  }
  return stack;
}

export function buildGunPost(
  at: { x: number; z: number },
  yaw: number,
  assets: GunPostAssets,
): { group: THREE.Group; elements: GunPostElement[] } {
  const group = new THREE.Group();
  group.name = 'lab-gun-post';
  group.position.set(at.x, 0, at.z);
  group.rotation.y = yaw;

  const elements: GunPostElement[] = [];
  const add = (el: GunPostElement) => {
    group.add(el.root);
    elements.push(el);
  };
  const wall = (): THREE.Object3D => cloneGltfScene(assets.wall.scene);

  // Flanks: two stone pieces per side, open embrasure at the front.
  add(element('flank-left-rear', 'wall', wall(), -1.5, -0.4));
  add(element('flank-left-front', 'wall', wall(), -1.5, 0.6));
  add(element('flank-right-rear', 'wall', wall(), 1.5, -0.4));
  add(element('flank-right-front', 'wall', wall(), 1.5, 0.6));
  // Rear corner stones.
  add(element('rear-corner-left', 'wall', cloneGltfScene(assets.rock.scene), -2.3, -2.3));
  add(element('rear-corner-right', 'wall', cloneGltfScene(assets.rock.scene), 2.3, -2.3));

  // Powder keg and bucket: existing shipped props, fitted to a height.
  const keg = cloneGltfScene(assets.barrel.scene);
  fitHeight(keg, 0.6, 'y');
  add(element('keg', 'prop', keg, -2.2, 0.9));
  const bucket = cloneGltfScene(assets.bucket.scene);
  fitHeight(bucket, 0.3, 'y');
  add(element('bucket', 'prop', bucket, 2.2, 0.8));

  add(element('rammer', 'prop', rammerRoot(assets.log.scene), -2.2, -0.3));
  add(element('ball-stack', 'prop', ballStackRoot(), 2.2, -0.3));

  markNoCollide(group);
  return { group, elements };
}
