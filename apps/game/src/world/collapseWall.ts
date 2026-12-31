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
import { collectFlashMaterials } from './hitPresentation';
import { worldVisibleBounds } from './seatBounds';
import { addBoxColliders, addHullCollider, addSeatedCollider, type ColliderBounds } from './seatSolid';
import { removePropBody, type TrackedCollider } from './staticColliders';
import { PIECE_COLLIDER } from '@peak/sim';
import { createSupportGraph, type SupportGraph } from './supportGraph';
import { registerLantern, type LanternLight } from '../rendering/lanternLights';
import { buildLanternModel, LANTERN_URL } from '../rendering/nightLanterns';

/** Thinnest debris cuboid half extent; floors are nearly flat. */
const MIN_DEBRIS_HALF_M = 0.02;

/** Kit files each load their own copy of the same materials; the first of each name wins. */
const sharedMaterials = new Map<string, THREE.Material>();

const _smashBox = new THREE.Box3();
const _worldPos = new THREE.Vector3();
const _worldQuat = new THREE.Quaternion();
const _worldScale = new THREE.Vector3();
const _thin = new THREE.Vector3();

type ReleaseJob = {
  id: string;
  remainingSec: number;
  dirX: number;
  dirZ: number;
  /** Null when the piece lost its support: it drops instead of being kicked. */
  impulse: number | null;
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
  /** Builds the piece's collider: at creation and again after a reset (graph hull, box, or mesh). */
  makeCollider: () => TrackedCollider;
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
  /** Night bulb of a lantern piece (null for wall and house pieces). */
  light: LanternLight | null;
};

export type CollapseWall = {
  readonly root: THREE.Group;
  /** A piece's combat target by id (DEV hooks and tests). */
  damageableOf: (id: string) => Damageable | undefined;
  /** A piece's live mesh by graph id (DEV read-out). */
  meshOf: (id: string) => THREE.Object3D | undefined;
  update: (dt: number) => void;
  pushCombatTargets: (out: Damageable[]) => void;
  reset: () => void;
};

export type CreateCollapseWallOptions = {
  physics: PhysicsWorld;
  parent: THREE.Object3D;
  /** Object id that owns this wall (ADR-007): tags the root so its bodies read `owner › part`. */
  owner?: string;
  graph: SupportGraphJson;
  debris: DebrisPool;
  /** World pose of the assembled structure. */
  origin?: { x: number; y: number; z: number };
  /** Heading of the whole structure (radians). Pieces follow the root's world matrix. */
  rotY?: number;
  /** Shared per-frame release budget; replaces `collapseReleasesPerFrame` when given. */
  takeSlot?: () => boolean;
  /** Lets the caller hand out a wrapped target per piece (co-op routes hits through the server). */
  wrapTarget?: (pieceId: string, target: Damageable) => Damageable;
  /** Piece collider shape. Omitted = one box per piece; `building` = one box per wall/slab mesh (walkable interiors). */
  colliderBounds?: ColliderBounds;
};

function colliderIdForAsset(asset: string): string {
  const base = asset.split('/').pop() ?? asset;
  const id = PIECE_COLLIDER[base];
  if (!id) throw new Error(`collapseWall: no collider map for ${asset}`);
  return id;
}

/** Tips a dropped piece over its thin side; a straight drop leaves tall panels standing. */
function toppleTorque(
  half: readonly [number, number, number],
  quat: THREE.Quaternion,
  dirX: number,
  dirZ: number,
): { torqueX: number; torqueY: number; torqueZ: number } {
  const thin = half.indexOf(Math.min(...half));
  _thin.set(0, 0, 0).setComponent(thin, 1).applyQuaternion(quat).setY(0);
  // Lying flat (floors): no thin side to tip over, follow the hit.
  if (_thin.lengthSq() < 0.01) _thin.set(dirX, 0, dirZ);
  _thin.normalize();
  if (_thin.x * dirX + _thin.z * dirZ < 0) _thin.negate();
  const axis = new THREE.Vector3(_thin.z, 0, -_thin.x);
  // Box inertia about that axis: m / 3 * sum of h^2 across it.
  const local = axis.clone().applyQuaternion(quat.clone().invert()).toArray();
  const across = half.reduce((sum, h, i) => sum + h * h * (1 - local[i]! ** 2), 0);
  const torque =
    (CONFIG.destructionPilot.collapseDrop.toppleRadS *
      CONFIG.destructibles.shardMass *
      across) / 3;
  return { torqueX: axis.x * torque, torqueY: 0, torqueZ: axis.z * torque };
}

/** Safe to repeat on a cached scene: a shared material maps to itself. */
function shareMaterials(root: THREE.Object3D): void {
  const share = (mat: THREE.Material): THREE.Material => {
    if (!mat.name) return mat;
    const shared = sharedMaterials.get(mat.name);
    if (!shared) sharedMaterials.set(mat.name, mat);
    return shared ?? mat;
  };
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.material = Array.isArray(obj.material)
      ? obj.material.map(share)
      : share(obj.material);
  });
}

/** Copy at the piece origin: the graph, not the asset, places it. */
function clonePiece(src: THREE.Object3D): THREE.Object3D {
  const piece = cloneGltfScene(src);
  piece.position.set(0, 0, 0);
  piece.quaternion.identity();
  return piece;
}

/** Graph collider box (piece space) as a three.js box. */
function colliderBox(c: NonNullable<SupportGraphJson['pieces'][number]['collider']>): THREE.Box3 {
  return new THREE.Box3(new THREE.Vector3(...c.min), new THREE.Vector3(...c.max));
}

/** Hidden "door" box that `addSeatedCollider` cuts out of the piece's collider. */
function addOpening(
  piece: THREE.Object3D,
  bounds: THREE.Box3,
  opening: NonNullable<SupportGraphJson['pieces'][number]['opening']>,
): void {
  const cut = new THREE.Box3(
    new THREE.Vector3(...opening.min),
    new THREE.Vector3(...opening.max),
  );
  // Full thickness picks the cut axis; down to the base leaves no sill.
  const size = bounds.getSize(new THREE.Vector3());
  const thin = size.x < size.z ? 'x' : 'z';
  cut.min[thin] = bounds.min[thin];
  cut.max[thin] = bounds.max[thin];
  cut.min.y = bounds.min.y;

  const box = new THREE.Mesh(new THREE.BoxGeometry(...cut.getSize(size).toArray()));
  cut.getCenter(box.position);
  box.name = 'door_opening';
  box.visible = false;
  // Raycasts ignore `visible`, so the camera would stop at the doorway.
  box.raycast = () => {};
  piece.add(box);
}

/** A support graph from `public/data/destruction/<name>.support.json`. */
export async function loadSupportGraph(name: string): Promise<SupportGraphJson> {
  const r = await fetch(`/data/destruction/${name}.support.json`);
  if (!r.ok) throw new Error(`${name}.support.json ${r.status}`);
  return r.json() as Promise<SupportGraphJson>;
}

/**
 * Wall or house: per-piece Damageable + support-graph collapse into debris pool.
 */
export async function createCollapseWall(
  opts: CreateCollapseWallOptions,
): Promise<CollapseWall> {
  const { physics, parent, graph: graphJson, debris, takeSlot, wrapTarget } = opts;
  const origin = opts.origin ?? { x: 0, y: 0, z: 12 };
  const pilot = CONFIG.destructionPilot;
  const dest = CONFIG.destructibles;

  const root = new THREE.Group();
  root.name = 'pilotWall';
  if (opts.owner) root.userData.objectId = opts.owner;
  root.position.set(origin.x, origin.y, origin.z);
  root.rotation.y = opts.rotY ?? 0;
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
        shareMaterials(gltf.scene);
        // A lantern is built as its own model (bulb inside the cage); other kit files are used as loaded.
        const scene = url === LANTERN_URL ? buildLanternModel(gltf.scene) : gltf.scene;
        return [url, scene] as const;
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
    // A hit puts a lantern out; a lantern that only falls with its wall keeps burning.
    if (piece.light) piece.light.lit = false;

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
      enqueueRelease(uid, dirX, dirZ, null, delaySec);
    }
  };

  const enqueueRelease = (
    id: string,
    dirX: number,
    dirZ: number,
    impulse: number | null,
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
    // Solid until it drops: a queued piece still looks like it stands.
    if (piece.tracked) {
      removePropBody(physics, piece.tracked.body);
      piece.tracked = null;
    }
    piece.mesh.updateMatrixWorld(true);
    piece.mesh.matrixWorld.decompose(_worldPos, _worldQuat, _worldScale);
    _worldPos.copy(piece.center).applyMatrix4(piece.mesh.matrixWorld);
    // Hiding is not enough: camera raycasts ignore `visible`.
    piece.mesh.removeFromParent();

    const dLen = Math.hypot(job.dirX, job.dirZ) || 1;
    const fx = job.dirX / dLen;
    const fz = job.dirZ / dLen;
    let horiz = pilot.collapseDrop.impulse;
    let up = 0;
    let topple: Pick<AuthoredChunkSpawn, 'torqueX' | 'torqueY' | 'torqueZ'> = {};
    if (job.impulse === null) {
      topple = toppleTorque(piece.halfExtents, _worldQuat, fx, fz);
    } else {
      horiz =
        dest.burstRadialImpulseMin +
        Math.random() * (dest.burstRadialImpulseMax - dest.burstRadialImpulseMin) +
        job.impulse * dest.shardImpulseScale * 0.35;
      up =
        dest.burstUpImpulseMin +
        Math.random() * (dest.burstUpImpulseMax - dest.burstUpImpulseMin);
    }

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
      ...topple,
    };
    // The light follows the falling copy, not the piece mesh that was just removed.
    if (piece.light) {
      const b = piece.debrisMesh.getObjectByName('lanternBulb');
      if (b) piece.light.bulb = b;
    }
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
    const scene = templates.get(def.asset);
    if (!scene) continue;
    // GLTFLoader strips characters such as dots and spaces from node names.
    const src = def.node
      ? scene.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(def.node))
      : scene;
    if (!src) throw new Error(`collapseWall: no node ${def.node} in ${def.asset}`);
    const colliderId = colliderIdForAsset(def.asset);
    const entry = SCALE_TABLE.colliders[colliderId];
    if (!entry?.destructible || !(entry.hp! > 0)) {
      throw new Error(`collapseWall: bad scale-table row ${colliderId}`);
    }

    const mesh = clonePiece(src);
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
    const kit = clonePiece(src);
    const bounds = new THREE.Box3().setFromObject(kit);
    const center = bounds.getCenter(new THREE.Vector3());
    const half = bounds
      .getSize(new THREE.Vector3())
      .multiplyScalar(0.5)
      .max(new THREE.Vector3().setScalar(MIN_DEBRIS_HALF_M));
    kit.position.sub(center);
    debrisMesh.add(kit);
    enableShadows(debrisMesh);
    debris.prepareChunk(debrisMesh);

    const flashMaterials = collectFlashMaterials(mesh, { distinct: true });
    const maxHp = entry.hp!;
    if (def.opening) addOpening(mesh, bounds, def.opening);
    worldVisibleBounds(mesh, _smashBox);
    const smash: SmashBounds = {
      minX: _smashBox.min.x,
      maxX: _smashBox.max.x,
      minY: _smashBox.min.y,
      maxY: _smashBox.max.y,
      minZ: _smashBox.min.z,
      maxZ: _smashBox.max.z,
    };
    const smashCenter = {
      x: (smash.minX + smash.maxX) * 0.5,
      y: (smash.minY + smash.maxY) * 0.5,
      z: (smash.minZ + smash.maxZ) * 0.5,
    };

    const makeCollider = (): TrackedCollider =>
      def.hull
        ? addHullCollider(physics, mesh, def.hull, Layers.PROP)
        : def.collider
          ? addBoxColliders(physics, mesh, [colliderBox(def.collider)], Layers.PROP)
          : addSeatedCollider(physics, mesh, Layers.PROP, { colliderBounds: opts.colliderBounds });

    const runtime: PieceRuntime = {
      id: def.id,
      mesh,
      rock: new PropRock(mesh, pilot.rock.wall),
      debrisMesh,
      center,
      halfExtents: half.toArray(),
      maxHp,
      hp: maxHp,
      state: 'intact',
      fallDir: [0, 0],
      seed: hashPieceSeed(def.id),
      alive: true,
      makeCollider,
      tracked: makeCollider(),
      smash,
      smashCenter,
      flashMaterials:
        flashMaterials.length > 0
          ? flashMaterials
          : [new THREE.MeshStandardMaterial({ color: 0x8b6914 })],
      damageable: null as unknown as Damageable,
      light: null,
    };
    const bulb = mesh.getObjectByName('lanternBulb');
    if (bulb) runtime.light = registerLantern(bulb);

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

  return {
    root,
    damageableOf: (id: string) => pieces.get(id)?.damageable,
    meshOf: (id: string) => pieces.get(id)?.mesh,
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
      for (const [pieceId, piece] of pieces) {
        if (piece.alive) out.push(wrapTarget ? wrapTarget(pieceId, piece.damageable) : piece.damageable);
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
        root.add(piece.mesh);
        if (piece.light) {
          piece.light.lit = true;
          const b = piece.mesh.getObjectByName('lanternBulb');
          if (b) piece.light.bulb = b;
        }
        piece.rock.settle();
        if (!piece.tracked) {
          piece.tracked = piece.makeCollider();
        }
      }
    },
  };
}
