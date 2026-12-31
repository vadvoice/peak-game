/**
 * Destruction pilot — scripted oak hinge fall (not a dynamic trunk).
 * Orchestrator wires create / update / reset; this module owns the feel.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { seededRandom } from '@peak/sim';
import {
  CONFIG,
  SCALE_TABLE,
  targetHeightFor,
  type BreakPiece,
  type BreakPieceState,
} from '@peak/game-config';
import {
  cloneGltfScene,
  enableShadows,
  loadGltf,
  placeProp,
  temperNatureMaterials,
} from '../assets/loadGltf';
import {
  NO_HIT,
  type Damageable,
  type HitResult,
  type MeleeHit,
  type SmashBounds,
} from '../combat/melee';
import { collectFlashMaterials } from './hitPresentation';
import { PropRock } from '../feel/propRock';
import { Layers } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import type { DebrisPool } from './debrisPool';
import { supportContact } from './seatBounds';
import { addSeatedCollider, solidify } from './seatSolid';
import { removePropBody, type TrackedCollider } from './staticColliders';
import type { HeightSampler } from './types';

/** Match blender-peak-fell-tree.py cut plane. */
const CUT_FRAC = 0.12;
/** Prototype tune — seconds for 0 → ~90° hinge. */
const FALL_DURATION_SEC = 1.35;
const CHIP_COUNT = 2;
const CHIP_HALF = new THREE.Vector3(0.07, 0.035, 0.11);

/** Oak defaults; other tree kinds pass their own urls and height. */
const INTACT_URL = '/models/nature/tree_oak_fall.glb';
const FELL_URL = '/models/destruction/oak_fell.glb';

const TRUNK_HALF_MIN = 0.7;
const TRUNK_HALF_MAX = 1.35;

const FLAT_SAMPLER: HeightSampler = { sampleHeight: () => 0 };

const _hingeAxis = new THREE.Vector3();
const _fallQuat = new THREE.Quaternion();

let nextId = 1;
/** Concurrent hinge animations (cap via destructionPilot.maxTreesFalling). */
let fallingActive = 0;

export type FellTreeLandInfo = {
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
};

/** Optional juice — do not hard-wire the follow camera. */
export type FellTreeJuiceDeps = {
  dust?: { emit: (x: number, y: number, z: number, count: 1 | 2) => void };
  juice?: { emitSmokePuff: (x: number, y: number, z: number, scale?: number) => void };
  onLand?: (info: FellTreeLandInfo) => void;
  /** A blow landed that did not fell the tree, at the trunk's centre. */
  onShake?: (x: number, z: number) => void;
};

export type CreateFellTreeOptions = {
  physics: PhysicsWorld;
  parent: THREE.Object3D;
  /** Object id that owns this tree (ADR-007): tags the root so its bodies read `owner › part`. */
  owner?: string;
  x: number;
  z: number;
  yaw?: number;
  id?: string;
  seed?: number;
  sampler?: HeightSampler;
  debris?: DebrisPool;
  juice?: FellTreeJuiceDeps;
  /** Pre-cloned roots so orchestrator can swap lab's static oak. */
  intactRoot?: THREE.Object3D;
  fellRoot?: THREE.Object3D;
  /** Intact and cut model urls (default: the oak). */
  intactUrl?: string;
  fellUrl?: string;
  /** Metres the models are fitted to (default: the oak's canopy height). Each kind's cut matches its intact model. */
  targetHeight?: number;
};

export type FellTree = Damageable & {
  readonly id: string;
  readonly root: THREE.Group;
  readonly piece: BreakPiece;
  readonly maxHp: number;
  readonly body: RAPIER.RigidBody | null;
  readonly collider: RAPIER.Collider | null;
  update: (dt: number) => void;
  reset: () => void;
  /** BreakPiece-shaped snapshot (mutates with state). */
  snapshot: () => BreakPiece;
  /** Late joiner: the fallen oak at its final pose, no hinge swing, no landing juice. */
  settleBroken: (dirX: number, dirZ: number) => void;
};

/** Unit XZ fall direction: blow travel, away from hitter. */
export function normalizeFallDir(dirX: number, dirZ: number): [number, number] {
  const len = Math.hypot(dirX, dirZ);
  if (len < 1e-6) return [0, 1];
  return [dirX / len, dirZ / len];
}

/** Hinge axis = up × fallDir (right-handed topple away from hitter). */
export function hingeAxisFromFallDir(dirX: number, dirZ: number): THREE.Vector3 {
  return new THREE.Vector3(dirZ, 0, -dirX).normalize();
}

function easeInCubic(t: number): number {
  return t * t * t;
}

function resolveMaxHp(seed: number): number {
  const entry = SCALE_TABLE.colliders['prop-destruction-oak'];
  if (entry?.destructible && (entry.hp ?? 0) > 0) return entry.hp!;
  const { oakHitsToFellMin: lo, oakHitsToFellMax: hi } = CONFIG.destructionPilot;
  const span = hi - lo + 1;
  const u = ((seed >>> 0) % 10_000) / 10_000;
  const hits = lo + Math.floor(u * span);
  return hits * CONFIG.combat.saberDamage;
}

function findNamed(root: THREE.Object3D, name: string): THREE.Object3D {
  let found: THREE.Object3D | null = null;
  root.traverse((obj) => {
    if (obj.name === name) found = obj;
  });
  if (!found) throw new Error(`fellTree: missing node "${name}"`);
  return found;
}

function trunkSmashFromContact(root: THREE.Object3D): SmashBounds | null {
  const contact = supportContact(root);
  if (!contact) return null;
  const radius = Math.min(
    CONFIG.physics.trunkRadiusMax,
    Math.max(CONFIG.physics.trunkRadiusMin, contact.span * 0.65),
  );
  const halfHeight = Math.min(
    TRUNK_HALF_MAX,
    Math.max(TRUNK_HALF_MIN, contact.span * 0.9 + 0.45),
  );
  const cy = contact.minY + halfHeight + radius * 0.15;
  const hy = halfHeight + radius;
  return {
    minX: contact.cx - radius,
    maxX: contact.cx + radius,
    minY: cy - hy,
    maxY: cy + hy,
    minZ: contact.cz - radius,
    maxZ: contact.cz + radius,
  };
}

/** Remint edits the cached GLTF's shared materials, so it must run once per URL. */
const templates = new Map<string, Promise<THREE.Object3D>>();
function loadTemplate(url: string): Promise<THREE.Object3D> {
  let pending = templates.get(url);
  if (!pending) {
    pending = loadGltf(url).then(({ scene }) => {
      temperNatureMaterials(scene);
      return scene;
    });
    pending.catch(() => templates.delete(url));
    templates.set(url, pending);
  }
  return pending;
}

const OAK_TARGET_HEIGHT = targetHeightFor('shipped-tree-oak-fall', CONFIG.world);

async function loadIntactRoot(url: string, targetHeight: number): Promise<THREE.Object3D> {
  const root = cloneGltfScene(await loadTemplate(url));
  enableShadows(root);
  placeProp(root, { targetHeight });
  return root;
}

async function loadFellRoot(url: string, targetHeight: number): Promise<{
  root: THREE.Object3D;
  stump: THREE.Object3D;
  hinge: THREE.Group;
}> {
  const root = cloneGltfScene(await loadTemplate(url));
  enableShadows(root);
  placeProp(root, { targetHeight });
  root.updateMatrixWorld(true);

  const stump = findNamed(root, 'stump');
  const log = findNamed(root, 'log');
  const canopy = findNamed(root, 'canopy');

  const hinge = new THREE.Group();
  hinge.name = 'oakFellHinge';
  // Log/canopy origins sit at the cut — hinge there.
  log.getWorldPosition(hinge.position);
  root.worldToLocal(hinge.position);
  root.add(hinge);
  hinge.attach(log);
  hinge.attach(canopy);

  return { root, stump, hinge };
}

/**
 * Spawn a fellable oak. Lab can omit placePilotProps oak and call this instead.
 */
export async function createFellTree(opts: CreateFellTreeOptions): Promise<FellTree> {
  const {
    physics,
    parent,
    x,
    z,
    yaw = 0,
    debris,
    juice: juiceDeps,
  } = opts;
  const sampler = opts.sampler ?? FLAT_SAMPLER;
  const id = opts.id ?? `fell-oak-${nextId++}`;
  // Shared outcome (HP, fall seed): keyed by tree id so every client fells the same oak in the same hits.
  const seed = opts.seed ?? (seededRandom(`fell:${id}`)() * 0x7fffffff) | 0;
  const maxHp = resolveMaxHp(seed);

  const root = new THREE.Group();
  root.name = id;
  if (opts.owner) root.userData.objectId = opts.owner;
  root.position.set(x, 0, z);
  root.rotation.y = yaw;
  parent.add(root);

  const targetHeight = opts.targetHeight ?? OAK_TARGET_HEIGHT;
  const intact =
    opts.intactRoot ?? (await loadIntactRoot(opts.intactUrl ?? INTACT_URL, targetHeight));
  const fellParts =
    opts.fellRoot != null
      ? (() => {
          const fellRoot = opts.fellRoot!;
          const stump = findNamed(fellRoot, 'stump');
          let hinge = fellRoot.getObjectByName('oakFellHinge') as THREE.Group | null;
          if (!hinge) {
            const log = findNamed(fellRoot, 'log');
            const canopy = findNamed(fellRoot, 'canopy');
            hinge = new THREE.Group();
            hinge.name = 'oakFellHinge';
            fellRoot.updateMatrixWorld(true);
            log.getWorldPosition(hinge.position);
            fellRoot.worldToLocal(hinge.position);
            fellRoot.add(hinge);
            hinge.attach(log);
            hinge.attach(canopy);
          }
          return { root: fellRoot, stump, hinge };
        })()
      : await loadFellRoot(opts.fellUrl ?? FELL_URL, targetHeight);

  intact.name = 'oakIntact';
  fellParts.root.name = 'oakFell';
  fellParts.root.visible = false;
  root.add(intact);
  root.add(fellParts.root);

  const flashMaterials = [
    ...collectFlashMaterials(intact, { distinct: true }),
    ...collectFlashMaterials(fellParts.root, { distinct: true }),
  ];

  let trunkTracked: TrackedCollider | null = solidify(
    physics,
    intact,
    sampler,
    Layers.PROP,
    { colliderBounds: 'trunk' },
  );
  let stumpTracked: TrackedCollider | null = null;

  let smash = trunkSmashFromContact(intact) ?? {
    minX: x - 0.5,
    maxX: x + 0.5,
    minY: 0,
    maxY: 2.2,
    minZ: z - 0.5,
    maxZ: z + 0.5,
  };
  const smashCenter = {
    x: (smash.minX + smash.maxX) * 0.5,
    y: (smash.minY + smash.maxY) * 0.5,
    z: (smash.minZ + smash.maxZ) * 0.5,
  };

  let hp = maxHp;
  let state: BreakPieceState = 'intact';
  let fallDir: [number, number] = [0, 0];
  let fallT = 0;
  let pendingFall = false;
  const rock = new PropRock(intact, CONFIG.destructionPilot.rock.oak);
  const hingeRest = fellParts.hinge.quaternion.clone();

  const piece: BreakPiece = {
    id,
    hp,
    state,
    fallDir: [0, 0],
    seed,
  };

  const syncPiece = (): void => {
    piece.hp = hp;
    piece.state = state;
    piece.fallDir = [fallDir[0], fallDir[1]];
  };

  const releaseFallSlot = (): void => {
    if (fallingActive > 0) fallingActive -= 1;
  };

  const finishLand = (): void => {
    state = 'settled';
    fallT = FALL_DURATION_SEC;
    syncPiece();
    const [dx, dz] = fallDir;
    const info: FellTreeLandInfo = {
      x: smashCenter.x + dx * 0.4,
      y: smash.minY + 0.05,
      z: smashCenter.z + dz * 0.4,
      dirX: dx,
      dirZ: dz,
    };
    juiceDeps?.dust?.emit(info.x, info.y, info.z, 2);
    juiceDeps?.juice?.emitSmokePuff(info.x, info.y + 0.2, info.z, 1.1);
    juiceDeps?.onLand?.(info);
    releaseFallSlot();
  };

  const startFall = (hit: MeleeHit): void => {
    const [dx, dz] = normalizeFallDir(hit.dirX, hit.dirZ);
    fallDir = [dx, dz];
    state = 'falling';
    fallT = 0;
    pendingFall = false;
    fallingActive += 1;
    syncPiece();

    intact.visible = false;
    rock.settle();
    fellParts.root.visible = true;
    fellParts.hinge.quaternion.copy(hingeRest);

    if (trunkTracked) {
      removePropBody(physics, trunkTracked.body);
      trunkTracked = null;
    }
    if (!stumpTracked) {
      stumpTracked = addSeatedCollider(physics, fellParts.stump, Layers.PROP, {
        colliderBounds: 'trunk',
      });
    }
  };

  const tryBeginFall = (hit: MeleeHit): void => {
    if (state === 'falling' || state === 'settled' || state === 'broken') return;
    if (fallingActive >= CONFIG.destructionPilot.maxTreesFalling) {
      pendingFall = true;
      state = 'broken';
      fallDir = normalizeFallDir(hit.dirX, hit.dirZ);
      syncPiece();
      return;
    }
    startFall(hit);
  };

  const tree: FellTree = {
    id,
    root,
    piece,
    maxHp,
    team: 'neutral',
    flashMaterials,
    get body() {
      return stumpTracked?.body ?? trunkTracked?.body ?? null;
    },
    get collider() {
      return stumpTracked?.collider ?? trunkTracked?.collider ?? null;
    },
    get alive() {
      return state === 'intact' || state === 'damaged';
    },
    position: () => ({ ...smashCenter }),
    smashBounds: () => (state === 'intact' || state === 'damaged' ? smash : null),
    snapshot: () => ({
      id: piece.id,
      hp: piece.hp,
      state: piece.state,
      fallDir: [piece.fallDir[0], piece.fallDir[1]] as [number, number],
      seed: piece.seed,
    }),
    takeHit(hit: MeleeHit): HitResult {
      if (hit.damage <= 0) return NO_HIT;
      if (state === 'falling' || state === 'settled') return NO_HIT;
      if (state === 'broken' && pendingFall) {
        return { hit: true, killed: true, propBreak: true };
      }
      hp = Math.max(0, hp - hit.damage);
      if (hp > 0) {
        state = 'damaged';
        syncPiece();
        rock.kick(...normalizeFallDir(hit.dirX, hit.dirZ));
        juiceDeps?.onShake?.(smashCenter.x, smashCenter.z);
        if (debris) {
          debris.spawnBurst(
            smashCenter.x,
            smashCenter.y,
            smashCenter.z,
            hit.dirX,
            hit.dirZ,
            hit.impulse * 0.45,
            CHIP_HALF,
            CHIP_COUNT,
          );
        }
        return { hit: true, killed: false };
      }
      tryBeginFall(hit);
      return { hit: true, killed: true, propBreak: true };
    },
    settleBroken(dirX: number, dirZ: number) {
      if (state === 'settled' || state === 'falling') return;
      pendingFall = false;
      fallDir = normalizeFallDir(dirX, dirZ);
      hp = 0;
      state = 'settled';
      fallT = FALL_DURATION_SEC;
      syncPiece();
      intact.visible = false;
      fellParts.root.visible = true;
      fellParts.hinge.quaternion
        .copy(hingeRest)
        .multiply(_fallQuat.setFromAxisAngle(hingeAxisFromFallDir(fallDir[0], fallDir[1]), Math.PI * 0.5));
      rock.settle();
      if (trunkTracked) {
        removePropBody(physics, trunkTracked.body);
        trunkTracked = null;
      }
      if (!stumpTracked) {
        stumpTracked = addSeatedCollider(physics, fellParts.stump, Layers.PROP, {
          colliderBounds: 'trunk',
        });
      }
    },
    update(dt: number) {
      if (pendingFall && fallingActive < CONFIG.destructionPilot.maxTreesFalling) {
        startFall({
          damage: 0,
          dirX: fallDir[0],
          dirZ: fallDir[1],
          impulse: 0,
          stagger: false,
        });
      }

      if (state === 'falling') {
        fallT += dt;
        const u = Math.min(1, fallT / FALL_DURATION_SEC);
        const angle = easeInCubic(u) * (Math.PI * 0.5);
        const [dx, dz] = fallDir;
        _hingeAxis.set(dz, 0, -dx);
        if (_hingeAxis.lengthSq() < 1e-8) _hingeAxis.set(1, 0, 0);
        else _hingeAxis.normalize();
        _fallQuat.setFromAxisAngle(_hingeAxis, angle);
        fellParts.hinge.quaternion.copy(hingeRest).multiply(_fallQuat);
        if (u >= 1) finishLand();
        return;
      }

      rock.update(dt);
    },
    reset() {
      if (state === 'falling') releaseFallSlot();
      pendingFall = false;
      fallT = 0;
      hp = maxHp;
      state = 'intact';
      fallDir = [0, 0];
      syncPiece();
      fellParts.hinge.quaternion.copy(hingeRest);
      fellParts.root.visible = false;
      intact.visible = true;
      rock.settle();

      if (stumpTracked) {
        removePropBody(physics, stumpTracked.body);
        stumpTracked = null;
      }
      if (!trunkTracked) {
        // Already seated — recreate trunk capsule only (no second lift).
        trunkTracked = addSeatedCollider(physics, intact, Layers.PROP, {
          colliderBounds: 'trunk',
        });
        smash = trunkSmashFromContact(intact) ?? smash;
        smashCenter.x = (smash.minX + smash.maxX) * 0.5;
        smashCenter.y = (smash.minY + smash.maxY) * 0.5;
        smashCenter.z = (smash.minZ + smash.maxZ) * 0.5;
      }
    },
  };

  syncPiece();
  return tree;
}

export function updateFellTrees(trees: readonly FellTree[], dt: number): void {
  for (const t of trees) t.update(dt);
}

/** Active hinge animations (for stats HUD / smoke checks). */
export function fellTreesFallingCount(): number {
  return fallingActive;
}

export const FELL_TREE_TUNING = {
  fallDurationSec: FALL_DURATION_SEC,
  cutFrac: CUT_FRAC,
  intactUrl: INTACT_URL,
  fellUrl: FELL_URL,
} as const;
