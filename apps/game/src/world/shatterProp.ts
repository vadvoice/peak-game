import * as THREE from 'three';
import {
  CONFIG,
  type DestructionChunkDef,
  type DestructionChunkSet,
} from '@peak/game-config';
import { cloneGltfScene, enableShadows, loadGltf } from '../assets/loadGltf';
import type { DebrisPool, AuthoredChunkSpawn } from './debrisPool';

export const BARREL_CHUNKS_JSON = '/data/destruction/barrel.chunks.json';

const _worldPos = new THREE.Vector3();
const _worldQuat = new THREE.Quaternion();
const _worldScale = new THREE.Vector3();
const _local = new THREE.Vector3();
const _localQuat = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();

/** Load a DestructionChunkSet JSON (barrel / wall piece sets). */
export async function loadDestructionChunkSet(
  url: string,
): Promise<DestructionChunkSet> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`chunk set ${url}: ${res.status}`);
  return (await res.json()) as DestructionChunkSet;
}

/** Preload a chunk set JSON and its chunks GLB scene. */
export async function loadShatterAssets(chunksJsonUrl: string): Promise<{
  chunkSet: DestructionChunkSet;
  chunksRoot: THREE.Object3D;
}> {
  const chunkSet = await loadDestructionChunkSet(chunksJsonUrl);
  const gltf = await loadGltf(chunkSet.chunksAsset);
  return { chunkSet, chunksRoot: gltf.scene };
}

/** Preload barrel chunk set + chunks GLB scene. */
export function loadBarrelShatterAssets() {
  return loadShatterAssets(BARREL_CHUNKS_JSON);
}

function collectNamedMaterials(
  root: THREE.Object3D,
): Map<string, THREE.Material> {
  const map = new Map<string, THREE.Material>();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m?.name && !map.has(m.name)) map.set(m.name, m);
    }
  });
  return map;
}

/** Chunks GLB ships MI_Trim_* names without textures — steal from intact. */
function applyIntactMaterials(
  chunk: THREE.Object3D,
  intactMats: Map<string, THREE.Material>,
): void {
  chunk.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const src = obj.material;
    if (Array.isArray(src)) {
      obj.material = src.map((m) => intactMats.get(m.name) ?? m);
    } else if (src?.name && intactMats.has(src.name)) {
      obj.material = intactMats.get(src.name)!;
    }
  });
}

function findNamedNode(root: THREE.Object3D, name: string): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((obj) => {
    if (!found && obj.name === name) found = obj;
  });
  return found;
}

function cloneChunkNode(
  chunksRoot: THREE.Object3D,
  def: DestructionChunkDef,
  intactMats: Map<string, THREE.Material>,
): THREE.Object3D {
  const src = findNamedNode(chunksRoot, def.node);
  if (!src) throw new Error(`chunk node missing: ${def.node}`);
  const clone = cloneGltfScene(src);
  // Place in world via pool; node translation lives in the chunk set JSON.
  clone.position.set(0, 0, 0);
  clone.rotation.set(0, 0, 0);
  clone.quaternion.identity();
  applyIntactMaterials(clone, intactMats);
  enableShadows(clone);
  return clone;
}

export type ShatterProp = {
  /** Hide intact (visibility), spawn authored chunks. Returns count. */
  shatter: (dirX: number, dirZ: number, impulseBase: number) => number;
  /** Show intact again. Caller should also `debris.clear()` on lab reset. */
  reset: () => void;
  broken: () => boolean;
  intact: THREE.Object3D;
  chunkSet: DestructionChunkSet;
};

export type CreateShatterPropOptions = {
  debris: DebrisPool;
  intact: THREE.Object3D;
  chunkSet: DestructionChunkSet;
  /** Template scene from `chunkSet.chunksAsset`. */
  chunksRoot: THREE.Object3D;
};

/**
 * Barrel (or similar) shatter helper: intact ↔ authored cuboid chunks.
 *
 * HP when wired as destructible: scale-table `prop-destruction-barrel`
 * (hp 84 / saberDamage 28 ≈ 3 hits).
 *
 * Wire into `createDestructibleProp` finishBreak (orchestrator / follow-up):
 * ```
 * const shatter = createShatterProp({ debris, intact: barrel, chunkSet, chunksRoot });
 * // after removePropBody + hide:
 * root.userData.finishBreak = (hit) => {
 *   alive = false; root.visible = false; removePropBody(...);
 *   shatter.shatter(hit.dirX, hit.dirZ, hit.impulse);
 * };
 * // resetLab: debris.clear(); shatter.reset();
 * ```
 */
export function createShatterProp(opts: CreateShatterPropOptions): ShatterProp {
  const { debris, intact, chunkSet, chunksRoot } = opts;
  const intactMats = collectNamedMaterials(intact);
  const cfg = CONFIG.destructibles;
  // Built once and reused by every break: cloning mid-fight costs a frame.
  const meshes = chunkSet.chunks.map((def) => {
    const mesh = cloneChunkNode(chunksRoot, def, intactMats);
    debris.prepareChunk(mesh);
    return mesh;
  });
  let isBroken = false;

  const shatter: ShatterProp['shatter'] = (dirX, dirZ, impulseBase) => {
    if (isBroken) return 0;
    isBroken = true;
    intact.visible = false;

    intact.updateMatrixWorld(true);
    intact.matrixWorld.decompose(_worldPos, _worldQuat, _worldScale);
    const sx = Math.abs(_worldScale.x) || 1;
    const sy = Math.abs(_worldScale.y) || 1;
    const sz = Math.abs(_worldScale.z) || 1;
    const uniform = (sx + sy + sz) / 3;

    const dLen = Math.hypot(dirX, dirZ) || 1;
    const fx = dirX / dLen;
    const fz = dirZ / dLen;
    const baseBoost = impulseBase * cfg.shardImpulseScale;

    const spawns: AuthoredChunkSpawn[] = [];
    for (const [i, def] of chunkSet.chunks.entries()) {
      const mesh = meshes[i]!;
      mesh.scale.setScalar(uniform);

      _local.set(def.localPosition[0], def.localPosition[1], def.localPosition[2]);
      _local.applyMatrix4(intact.matrixWorld);

      let qx = _worldQuat.x;
      let qy = _worldQuat.y;
      let qz = _worldQuat.z;
      let qw = _worldQuat.w;
      if (def.localRotation) {
        const [lx, ly, lz, lw] = def.localRotation;
        _localQuat.set(lx, ly, lz, lw);
        _mat4.extractRotation(intact.matrixWorld);
        _worldQuat.setFromRotationMatrix(_mat4).multiply(_localQuat);
        qx = _worldQuat.x;
        qy = _worldQuat.y;
        qz = _worldQuat.z;
        qw = _worldQuat.w;
        intact.matrixWorld.decompose(_worldPos, _worldQuat, _worldScale);
      }

      const theta = Math.random() * Math.PI * 2;
      const radialWeight = 0.2 + Math.random() * 0.55;
      const dirWeight = 0.45 + Math.random() * 0.4;
      let ix = fx * dirWeight + Math.cos(theta) * radialWeight;
      let iz = fz * dirWeight + Math.sin(theta) * radialWeight;
      const iLen = Math.hypot(ix, iz) || 1;
      ix /= iLen;
      iz /= iLen;

      const horiz =
        cfg.burstRadialImpulseMin +
        Math.random() * (cfg.burstRadialImpulseMax - cfg.burstRadialImpulseMin) +
        baseBoost * (0.2 + Math.random() * 0.35);
      const up =
        cfg.burstUpImpulseMin +
        Math.random() * (cfg.burstUpImpulseMax - cfg.burstUpImpulseMin);

      spawns.push({
        mesh,
        halfExtents: [
          def.halfExtents[0] * sx,
          def.halfExtents[1] * sy,
          def.halfExtents[2] * sz,
        ],
        x: _local.x,
        y: _local.y,
        z: _local.z,
        qx,
        qy,
        qz,
        qw,
        impulseX: ix * horiz,
        impulseY: up,
        impulseZ: iz * horiz,
      });
    }

    return debris.spawnAuthoredChunks(spawns);
  };

  const reset: ShatterProp['reset'] = () => {
    isBroken = false;
    intact.visible = true;
  };

  return {
    shatter,
    reset,
    broken: () => isBroken,
    intact,
    chunkSet,
  };
}
