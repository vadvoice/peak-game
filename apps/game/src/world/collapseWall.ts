import * as THREE from 'three';
import {
  CONFIG,
  SCALE_TABLE,
  type BreakPieceState,
  type SupportGraphJson,
} from '@peak/game-config';
import {
  cloneGltfScene,
  enableShadows,
  loadGltf,
} from '../assets/loadGltf';
import {
  NO_HIT,
  type Damageable,
  type HitResult,
  type MeleeHit,
  type SmashBounds,
} from '../combat/melee';
import { PropRock } from '../feel/propRock';
import { Layers } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import type { AuthoredChunkSpawn, DebrisPool } from './debrisPool';
import { worldVisibleBounds } from './seatBounds';
import { addSeatedCollider } from './seatSolid';
import { removePropBody, type TrackedCollider } from './staticColliders';
import { createSupportGraph, type SupportGraph } from './supportGraph';

/** Map Quaternius wall asset basename → scale-table collider id. */
const ASSET_COLLIDER: Record<string, string> = {
  'Corner_Exterior_Brick.gltf': 'prop-destruction-wall-corner',
  'Wall_UnevenBrick_Door_Flat.gltf': 'prop-destruction-wall-door-frame',
  'Wall_UnevenBrick_Straight.gltf': 'prop-destruction-wall-straight',
  'Wall_UnevenBrick_Window_Wide_Flat.gltf': 'prop-destruction-wall-window-wide',
  'Wall_UnevenBrick_Window_Thin_Round.gltf': 'prop-destruction-wall-window-thin',
  'Door_1_Flat.gltf': 'prop-destruction-wall-door-leaf',
  'Wall_BottomCover.gltf': 'prop-destruction-wall-skirt',
  'Floor_WoodDark.gltf': 'prop-destruction-wall-floor',
};

const _smashBox = new THREE.Box3();
const _worldPos = new THREE.Vector3();
const _worldQuat = new THREE.Quaternion();
const _worldScale = new THREE.Vector3();

type ReleaseJob = {
  id: string;
  remainingSec: number;
  dirX: number;
  dirZ: number;
  impulse: number;
};

type PieceRuntime = {
  id: string;
  mesh: THREE.Object3D;
  rock: PropRock;
  /** Falling copy on the shared source materials, so rubble can batch it. */
  debrisMesh: THREE.Object3D;
  /** Piece-local bounds centre: kit origins sit at the foot, debris cuboids at the middle. */
  center: THREE.Vector3;
  halfExtents: readonly [number, number, number];
  maxHp: number;
  /** BreakPiece-shaped fields (decision 11). */
  hp: number;
  state: BreakPieceState;
  fallDir: [number, number];
  seed: number;
  alive: boolean;
  tracked: TrackedCollider | null;
  smash: SmashBounds;
  smashCenter: { x: number; y: number; z: number };
  flashMaterials: THREE.MeshStandardMaterial[];
  damageable: Damageable;
};

export type CollapseWall = {
  readonly root: THREE.Group;
  update: (dt: number) => void;
  pushCombatTargets: (out: Damageable[]) => void;
  reset: () => void;
};

export type CreateCollapseWallOptions = {
  physics: PhysicsWorld;
  parent: THREE.Object3D;
  graph: SupportGraphJson;
  debris: DebrisPool;
  /** World pose of the assembled wall frame. */
  origin?: { x: number; y: number; z: number };
  /** Shared per-frame release budget; replaces `collapseReleasesPerFrame` when given. */
  takeSlot?: () => boolean;
};

function colliderIdForAsset(asset: string): string {
  const base = asset.split('/').pop() ?? asset;
  const id = ASSET_COLLIDER[base];
  if (!id) throw new Error(`collapseWall: no collider map for ${asset}`);
  return id;
}

function collectDistinctFlashMaterials(
  root: THREE.Object3D,
): THREE.MeshStandardMaterial[] {
  const map = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  const out: THREE.MeshStandardMaterial[] = [];
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const srcList = Array.isArray(obj.material) ? obj.material : [obj.material];
    const next: THREE.Material[] = [];
    for (const src of srcList) {
      if (!(src instanceof THREE.MeshStandardMaterial)) {
        next.push(src);
        continue;
      }
      let clone = map.get(src);
      if (!clone) {
        clone = src.clone();
        clone.emissive = clone.emissive?.clone?.() ?? new THREE.Color(0x000000);
        map.set(src, clone);
        out.push(clone);
      }
      next.push(clone);
    }
    obj.material = next.length === 1 ? next[0]! : next;
  });
  return out;
}

/**
 * Pilot wall: per-piece Damageable + support-graph collapse into debris pool.
 */
export async function createCollapseWall(
  opts: CreateCollapseWallOptions,
): Promise<CollapseWall> {
  const { physics, parent, graph: graphJson, debris, takeSlot } = opts;
  const origin = opts.origin ?? { x: 0, y: 0, z: 12 };
  const pilot = CONFIG.destructionPilot;
  const dest = CONFIG.destructibles;

  const root = new THREE.Group();
  root.name = 'pilotWall';
  root.position.set(origin.x, origin.y, origin.z);
  parent.add(root);

  const support: SupportGraph = createSupportGraph(graphJson);
  const pieces = new Map<string, PieceRuntime>();
  const queue: ReleaseJob[] = [];
  /** Pieces already released (or queued) so we do not double-spawn. */
  const released = new Set<string>();

  const uniqueAssets = [...new Set(graphJson.pieces.map((p) => p.asset))];
  const templates = new Map(
    await Promise.all(
      uniqueAssets.map(async (url) => {
        const gltf = await loadGltf(url);
        return [url, gltf.scene] as const;
      }),
    ),
  );

  const killPiece = (
    id: string,
    dirX: number,
    dirZ: number,
    impulse: number,
  ): void => {
    const piece = pieces.get(id);
    if (!piece || !piece.alive) return;
    piece.alive = false;
    piece.hp = 0;
    piece.state = 'broken';
    piece.fallDir[0] = dirX;
    piece.fallDir[1] = dirZ;

    const unsupported = support.removePiece(id);
    enqueueRelease(id, dirX, dirZ, impulse, 0);
    if (unsupported.length === 0) return;

    const delays = support.staggerDelays(
      id,
      unsupported,
      pilot.collapseStaggerSecMin,
      pilot.collapseStaggerSecMax,
    );
    for (const { id: uid, delaySec } of delays) {
      enqueueRelease(uid, dirX, dirZ, impulse, delaySec);
    }
  };

  const enqueueRelease = (
    id: string,
    dirX: number,
    dirZ: number,
    impulse: number,
    delaySec: number,
  ): void => {
    if (released.has(id)) return;
    released.add(id);
    const piece = pieces.get(id);
    if (piece?.alive) {
      piece.alive = false;
      piece.hp = 0;
      piece.state = 'falling';
      piece.fallDir[0] = dirX;
      piece.fallDir[1] = dirZ;
      if (!support.isBroken(id)) support.removePiece(id);
    }
    queue.push({ id, remainingSec: delaySec, dirX, dirZ, impulse });
  };

  const spawnDebris = (job: ReleaseJob): void => {
    const piece = pieces.get(job.id);
    if (!piece) return;
    piece.mesh.visible = false;
    // Solid until it drops: a queued piece still looks like standing wall.
    if (piece.tracked) {
      removePropBody(physics, piece.tracked.body);
      piece.tracked = null;
    }
    piece.mesh.updateMatrixWorld(true);
    piece.mesh.matrixWorld.decompose(_worldPos, _worldQuat, _worldScale);
    _worldPos.copy(piece.center).applyMatrix4(piece.mesh.matrixWorld);

    const dLen = Math.hypot(job.dirX, job.dirZ) || 1;
    const fx = job.dirX / dLen;
    const fz = job.dirZ / dLen;
    const baseBoost = job.impulse * dest.shardImpulseScale;
    const horiz =
      dest.burstRadialImpulseMin +
      Math.random() * (dest.burstRadialImpulseMax - dest.burstRadialImpulseMin) +
      baseBoost * 0.35;
    const up =
      dest.burstUpImpulseMin +
      Math.random() * (dest.burstUpImpulseMax - dest.burstUpImpulseMin);

    const spawn: AuthoredChunkSpawn = {
      mesh: piece.debrisMesh,
      halfExtents: piece.halfExtents,
      x: _worldPos.x,
      y: _worldPos.y,
      z: _worldPos.z,
      qx: _worldQuat.x,
      qy: _worldQuat.y,
      qz: _worldQuat.z,
      qw: _worldQuat.w,
      impulseX: fx * horiz,
      impulseY: up,
      impulseZ: fz * horiz,
    };
    debris.spawnAuthoredChunks([spawn]);
    piece.state = 'broken';
  };

  function hashPieceSeed(id: string): number {
    let h = 2166136261;
    for (let i = 0; i < id.length; i += 1) {
      h ^= id.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  for (const def of graphJson.pieces) {
    const src = templates.get(def.asset);
    if (!src) continue;
    const colliderId = colliderIdForAsset(def.asset);
    const entry = SCALE_TABLE.colliders[colliderId];
    if (!entry?.destructible || !(entry.hp! > 0) || !entry.halfExtents) {
      throw new Error(`collapseWall: bad scale-table row ${colliderId}`);
    }
    const he = entry.halfExtents as [number, number, number];

    const mesh = cloneGltfScene(src);
    enableShadows(mesh);
    const [px, py, pz] = def.position;
    mesh.position.set(px, py, pz);
    if (def.rotation) {
      mesh.quaternion.set(
        def.rotation[0],
        def.rotation[1],
        def.rotation[2],
        def.rotation[3],
      );
    }
    root.add(mesh);

    // Pool drives the group at the cuboid centre, so the kit mesh hangs off it.
    const debrisMesh = new THREE.Group();
    const kit = cloneGltfScene(src);
    const center = new THREE.Box3().setFromObject(kit).getCenter(new THREE.Vector3());
    kit.position.sub(center);
    debrisMesh.add(kit);
    enableShadows(debrisMesh);
    debris.prepareChunk(debrisMesh);

    const flashMaterials = collectDistinctFlashMaterials(mesh);
    const maxHp = entry.hp!;
    const smash: SmashBounds = {
      minX: origin.x + px - he[0],
      maxX: origin.x + px + he[0],
      minY: origin.y + py,
      maxY: origin.y + py + he[1] * 2,
      minZ: origin.z + pz - he[2],
      maxZ: origin.z + pz + he[2],
    };
    const smashCenter = {
      x: (smash.minX + smash.maxX) * 0.5,
      y: (smash.minY + smash.maxY) * 0.5,
      z: (smash.minZ + smash.maxZ) * 0.5,
    };

    const runtime: PieceRuntime = {
      id: def.id,
      mesh,
      rock: new PropRock(mesh, pilot.rock.wall),
      debrisMesh,
      center,
      halfExtents: he,
      maxHp,
      hp: maxHp,
      state: 'intact',
      fallDir: [0, 0],
      seed: hashPieceSeed(def.id),
      alive: true,
      tracked: null,
      smash,
      smashCenter,
      flashMaterials:
        flashMaterials.length > 0
          ? flashMaterials
          : [new THREE.MeshStandardMaterial({ color: 0x8b6914 })],
      damageable: null as unknown as Damageable,
    };

    runtime.damageable = {
      team: 'neutral',
      get alive() {
        return runtime.alive;
      },
      flashMaterials: runtime.flashMaterials,
      position: () => runtime.smashCenter,
      smashBounds: () => (runtime.alive ? runtime.smash : null),
      takeHit(hit: MeleeHit): HitResult {
        if (hit.damage <= 0 || !runtime.alive) return NO_HIT;
        runtime.hp = Math.max(0, runtime.hp - hit.damage);
        if (runtime.hp > 0) {
          runtime.rock.kick(hit.dirX, hit.dirZ);
          return { hit: true, killed: false };
        }
        killPiece(runtime.id, hit.dirX, hit.dirZ, hit.impulse);
        return { hit: true, killed: true, propBreak: true };
      },
    };

    pieces.set(def.id, runtime);
  }

  root.updateMatrixWorld(true);
  for (const piece of pieces.values()) {
    piece.tracked = addSeatedCollider(physics, piece.mesh, Layers.PROP);
    worldVisibleBounds(piece.mesh, _smashBox);
    if (!_smashBox.isEmpty()) {
      piece.smash.minX = _smashBox.min.x;
      piece.smash.maxX = _smashBox.max.x;
      piece.smash.minY = _smashBox.min.y;
      piece.smash.maxY = _smashBox.max.y;
      piece.smash.minZ = _smashBox.min.z;
      piece.smash.maxZ = _smashBox.max.z;
      piece.smashCenter.x = (_smashBox.min.x + _smashBox.max.x) * 0.5;
      piece.smashCenter.y = (_smashBox.min.y + _smashBox.max.y) * 0.5;
      piece.smashCenter.z = (_smashBox.min.z + _smashBox.max.z) * 0.5;
    }
  }

  return {
    root,
    update(dt: number) {
      for (const piece of pieces.values()) piece.rock.update(dt);
      if (queue.length === 0) return;
      for (const job of queue) job.remainingSec -= dt;
      let releasedThisFrame = 0;
      const cap = pilot.collapseReleasesPerFrame;
      queue.sort((a, b) => a.remainingSec - b.remainingSec);
      while (queue.length > 0 && (takeSlot || releasedThisFrame < cap)) {
        const job = queue[0]!;
        if (job.remainingSec > 0) break;
        if (takeSlot && !takeSlot()) break;
        queue.shift();
        spawnDebris(job);
        releasedThisFrame += 1;
      }
    },
    pushCombatTargets(out: Damageable[]) {
      for (const piece of pieces.values()) {
        if (piece.alive) out.push(piece.damageable);
      }
    },
    reset() {
      queue.length = 0;
      released.clear();
      support.reset();
      for (const piece of pieces.values()) {
        piece.hp = piece.maxHp;
        piece.state = 'intact';
        piece.fallDir[0] = 0;
        piece.fallDir[1] = 0;
        piece.alive = true;
        piece.mesh.visible = true;
        piece.rock.settle();
        if (!piece.tracked) {
          piece.tracked = addSeatedCollider(physics, piece.mesh, Layers.PROP);
        }
      }
    },
  };
}
