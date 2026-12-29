import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { DestructionChunkSet } from '@peak/game-config';
import { cloneGltfScene, enableShadows, loadGltf } from '../../assets/loadGltf';
import { loadShatterAssets } from '../../world/shatterProp';
import { collectFlashMaterials } from '../../world/hitPresentation';
import { markNoCollide } from './cannonModel';

/**
 * Gun post emplacement, built only from existing Kenney Castle wall and rock pieces (all share
 * Textures/colormap.png beside them). Built in cannon-local space: the cannon's home is the origin, the
 * barrel points along +Z. The returned group sits at `at` with rotation `yaw`, so pass the cannon's home
 * x/z and its rest yaw (the flanks then frame the barrel). Keep the rear stand point (0, 0, -1.5) clear:
 * nothing within 1.2 m of it, and the muzzle lane (|x| < 1.2 at z > 0) open.
 *
 * Each element is its own breakable part (cannon.ts): its own collider, its own chunk set, and it wobbles
 * about its foot like the cannon body. Nothing else is on the post.
 */

/** A chunk set and the chunks scene its break spawns from (see `loadShatterAssets`). */
export type ChunkAssets = { chunkSet: DestructionChunkSet; chunksRoot: THREE.Object3D };

export type GunPostElement = {
  name: string;
  /** The intact piece: hidden on break, its chunk set spawns in its place. */
  root: THREE.Object3D;
  /** Tilt pivot at the piece's base centre; the piece's rock wobble tips this group. `root` rides in it. */
  pivot: THREE.Group;
  /** Centre and half size of the element's box, in post-group space. */
  center: THREE.Vector3;
  halfExtents: THREE.Vector3;
  chunks: ChunkAssets;
  /** The piece's own mesh materials (cloned per piece), blinked on a hit like the house walls. */
  flashMaterials: THREE.MeshStandardMaterial[];
};

export type GunPostAssets = { wall: GLTF; rock: GLTF; wallChunks: ChunkAssets; rockChunks: ChunkAssets };

export async function loadGunPostAssets(): Promise<GunPostAssets> {
  const [wall, rock, wallChunks, rockChunks] = await Promise.all([
    loadGltf('/models/destruction/post/wall-narrow.glb'),
    loadGltf('/models/destruction/post/rocks-large.glb'),
    loadShatterAssets('/data/destruction/post_wall.chunks.json'),
    loadShatterAssets('/data/destruction/post_rock.chunks.json'),
  ]);
  return { wall, rock, wallChunks, rockChunks };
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

function element(name: string, root: THREE.Object3D, x: number, z: number, chunks: ChunkAssets): GunPostElement {
  const box = seat(root, x, z);
  enableShadows(root);
  const flashMaterials = collectFlashMaterials(root, { distinct: true });
  // The base centre is (x, 0, z): the pivot sits there so the piece tilts about its foot. Moving `root`
  // by the same amount in the pivot keeps its placement unchanged.
  const pivot = new THREE.Group();
  pivot.name = `post-${name}`;
  pivot.position.set(x, 0, z);
  root.position.x -= x;
  root.position.z -= z;
  pivot.add(root);
  return {
    name,
    root,
    pivot,
    center: box.getCenter(new THREE.Vector3()),
    halfExtents: box.getSize(new THREE.Vector3()).multiplyScalar(0.5),
    chunks,
    flashMaterials,
  };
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
    group.add(el.pivot);
    elements.push(el);
  };
  const wall = (): THREE.Object3D => cloneGltfScene(assets.wall.scene);
  const stone = (): THREE.Object3D => cloneGltfScene(assets.rock.scene);

  // Flanks: two wall pieces per side (x = ±1.5, the inner face at ±1.25 clears the lane |x| < 1.2). The
  // left pair sits either side of the cannonball pile (local x -1.49, z -0.43..0.57), 0.2 m off it.
  // The front pair leaves the embrasure open; the rear pair ends 1.25 m from the rear stand point.
  add(element('flank-left-rear', wall(), -1.5, -1.13, assets.wallChunks));
  add(element('flank-left-front', wall(), -1.5, 1.27, assets.wallChunks));
  add(element('flank-right-rear', wall(), 1.5, -1.13, assets.wallChunks));
  add(element('flank-right-front', wall(), 1.5, 1.27, assets.wallChunks));
  // Rear corner stones, behind the rear flanks (0.3 m gap), 1.5 m+ from the rear stand point.
  add(element('rear-corner-left', stone(), -2.1, -2.6, assets.rockChunks));
  add(element('rear-corner-right', stone(), 2.1, -2.6, assets.rockChunks));

  markNoCollide(group);
  return { group, elements };
}
