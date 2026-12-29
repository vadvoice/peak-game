import * as THREE from 'three';
import type { DestructionChunkSet } from '@peak/game-config';
import { cloneGltfScene, loadGltf } from '../../assets/loadGltf';
import { loadShatterAssets } from '../../world/shatterProp';

/** Trunnion height (m): the barrel's origin in the glTF (cannon_barrel and cannon_pivot sit here). */
export const TRUNNION_Y = 0.9;
export const BALL_R = 0.16;

export const BALL_GEOM = new THREE.SphereGeometry(BALL_R, 10, 8);
// Cast iron: the shared metal maps are set by loadCannonTextures. Shared object, so balls and cannon update together.
export const BALL_MAT = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1 });

// Cannonballs use the shipped metal trim maps (Quaternius Fantasy Props, the same files the wagon and anvil use).
const PROP_TEX = '/models/props/';

/** Lab-only shorthand: a skipCameraCollision mark on every node under obj. */
export function markNoCollide(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    o.userData.skipCameraCollision = true;
  });
}

/** A fresh ball mesh sharing the ball geometry and material (no per-call geometry). */
export function createBallMesh(): THREE.Mesh {
  return new THREE.Mesh(BALL_GEOM, BALL_MAT);
}

/** Loads the cannonball's metal maps once and puts them on the shared ball material. Call before the rig is built. */
export async function loadCannonTextures(): Promise<void> {
  const loader = new THREE.TextureLoader();
  const [metalBase, metalNormal, metalOrm] = await Promise.all([
    loader.loadAsync(`${PROP_TEX}T_Trim_Metal_BaseColor.png`),
    loader.loadAsync(`${PROP_TEX}T_Trim_Metal_Normal.png`),
    loader.loadAsync(`${PROP_TEX}T_Trim_Metal_ORM.png`),
  ]);
  metalBase.colorSpace = THREE.SRGBColorSpace;
  // Roughness and metal are read from the ORM map: green = roughness, blue = metalness (glTF metallicRoughness layout).
  for (const t of [metalBase, metalNormal, metalOrm]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
  }
  Object.assign(BALL_MAT, { map: metalBase, normalMap: metalNormal, roughnessMap: metalOrm, metalnessMap: metalOrm });
  BALL_MAT.needsUpdate = true;
}

/** The modelled cannon's glTF, its chunk set and the chunks scene the break spawns from. */
export type CannonAssets = {
  intact: THREE.Group;
  chunkSet: DestructionChunkSet;
  chunksRoot: THREE.Object3D;
};

export const CANNON_CHUNKS_JSON = '/data/destruction/cannon.chunks.json';

/** Loads the intact cannon (named nodes: cannon_root, cannon_barrel, cannon_muzzle, ...) and its break chunks. */
export async function loadCannonAssets(): Promise<CannonAssets> {
  const chunks = await loadShatterAssets(CANNON_CHUNKS_JSON);
  const gltf = await loadGltf(chunks.chunkSet.intactAsset);
  return { intact: gltf.scene, chunkSet: chunks.chunkSet, chunksRoot: chunks.chunksRoot };
}

/** A fresh copy of the intact cannon's root node (its own materials stay shared with the source). */
export function cloneCannonRoot(assets: CannonAssets): THREE.Object3D {
  const clone = cloneGltfScene(assets.intact);
  const root = clone.getObjectByName('cannon_root');
  if (!root) throw new Error('cannon.gltf has no cannon_root node');
  return root;
}
