// Central dispatcher: places one object-library id. The solid model is built the same way for
// every def; breakage routes to the existing mechanism named by `def.breakage.mode`.
import * as THREE from 'three';
import type { BreakageSpec, ObjectDef, ObjectId } from '@peak/game-config';
import { pieceBreakableId } from '@peak/sim';
import { cloneGltfScene, loadGltf } from '../assets/loadGltf';
import type { Damageable } from '../combat/melee';
import { Layers } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import type { ChaosBudget } from '../world/chaosBudget';
import { createCollapseWall, loadSupportGraph, type CollapseWall } from '../world/collapseWall';
import type { DebrisPool } from '../world/debrisPool';
import { createDestructibleProp, type DestructibleBreakBudget } from '../world/destructibles';
import { createFellTree, type FellTreeJuiceDeps } from '../world/fellTree';
import { createDummiesAt, updateDummies } from '../world/dummies';
import { placeShatterProp, type ShatterPropSpec } from '../world/shatterPlacement';
import { mountSolid, placeOnGround, solidify, type ColliderBounds } from '../world/seatSolid';
import { removePropBody, type TrackedCollider } from '../world/staticColliders';
import { createToppleProp } from '../world/toppleProp';
import type { HeightSampler } from '../world/types';
import { defOf, heightMetres, resolveDef, shatterSpecOf, type PlaceOpts } from './resolve';

const FLAT: HeightSampler = { sampleHeight: () => 0 };

export type PlaceObjectDeps = {
  physics: PhysicsWorld;
  /** Where the object's root is added. */
  parent: THREE.Object3D;
  /** Shatter and fell breaks use wood; collapse uses stone unless the call asks for wood. */
  debris: { wood: DebrisPool; stone: DebrisPool };
  /** Collapse structures draw their release slots from this per-frame budget (the strip passes just `takeSlot`). */
  budget?: Pick<ChaosBudget, 'takeSlot'>;
  /** Needed by `dummy` (its mesh is added to the scene). */
  scene?: THREE.Scene;
  /** `single` breaks share this break-rate budget. */
  breakBudget?: DestructibleBreakBudget;
  juice?: FellTreeJuiceDeps;
  /** A keg (`onBreak: 'keg'`) broke at this point: the caller blasts and fuses it. */
  onKegBreak?: (x: number, z: number) => void;
  /** Co-op: wraps each collapse piece's target by its breakable id (needs `opts.key`). */
  wrapTarget?: (id: string, target: Damageable) => Damageable;
  /** Ground height sampler; flat when omitted. */
  sampler?: HeightSampler;
  /** Needed by `cannon`: the caller's cannon rig adds one cannon per placement. */
  cannons?: { add(at: { x: number; z: number; rotY?: number; pile: { x: number; z: number } }): { root: THREE.Object3D; index: number } };
};

export type PlaceObjectOpts = PlaceOpts & {
  /** Breakable id of this placement, e.g. `breakableId('wall', 0)`. Namespaces collapse piece ids and the fell tree id. */
  key?: string;
  /** Collapse debris: palisade runs are wood. */
  debris?: 'wood' | 'stone';
  /** Solid-only: collider bounds (town buildings use 'building'). */
  colliderBounds?: ColliderBounds;
  /** Solid-only: dress the clone before it is fitted (tint, plaster). */
  dress?: (model: THREE.Object3D) => void;
  /** A `scaleOf` height: the placed object whose uniform scale this one copies. */
  scaleRef?: PlacedObject;
  /** Overrides the def's height (metres), for pieces whose map data sets their own size. */
  heightM?: number;
  /** Cannon: its ball pile's ground point (placement data). Required for the 'cannon' mode. */
  pile?: { x: number; z: number };
};

/** A placed object. `target` is the combat target of a single-piece breakable; `wall` of a collapse structure. */
export type PlacedObject = {
  readonly id: ObjectId;
  readonly def: ObjectDef;
  readonly root: THREE.Object3D;
  readonly target: Damageable | null;
  readonly wall: CollapseWall | null;
  update(dt: number): void;
  reset(): void;
};

type At = { x: number; z: number; rotY?: number; y?: number };

const noop = (): void => {};

function placed(
  id: ObjectId,
  def: ObjectDef,
  root: THREE.Object3D,
  target: Damageable | null,
  wall: CollapseWall | null,
  update: (dt: number) => void,
  reset: () => void,
): PlacedObject {
  // The owner tag: every body under this root is named `id › part` (see seatBodyName).
  root.userData.objectId = id;
  return { id, def, root, target, wall, update, reset };
}

async function loadModel(id: ObjectId, def: ObjectDef): Promise<THREE.Object3D> {
  if (!def.model || !def.height) throw new Error(`${id}: needs a model and a height to place as a solid`);
  const model = cloneGltfScene((await loadGltf(def.model)).scene);
  // The id is the body name: seatSolid names the collider from root.name, and the dev label reads it back (ADR-007).
  model.name = id;
  model.userData.objectId = id;
  return model;
}

/** Places one object at `at` in `deps.parent`. A flag decides breakage; nothing else does. */
export async function placeObject(
  deps: PlaceObjectDeps,
  id: ObjectId,
  at: At,
  opts: PlaceObjectOpts = {},
): Promise<PlacedObject> {
  const def = defOf(id);
  const { solid, breakage } = resolveDef(def, opts);
  const sampler = deps.sampler ?? FLAT;
  const { physics, parent } = deps;

  if (!breakage) {
    // Solid model (or walk-through) built by the same code path as every breakable one.
    const model = await loadModel(id, def);
    opts.dress?.(model);
    const h = def.height!;
    let targetHeight: number;
    if ('scaleOf' in h) {
      // Same uniform scale as the referenced placed model: fit to its native height times that scale.
      if (!opts.scaleRef) throw new Error(`${id}: scaleOf needs opts.scaleRef`);
      const native = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).y;
      targetHeight = native * opts.scaleRef.root.scale.x;
    } else {
      targetHeight = opts.heightM ?? heightMetres(h);
    }
    const seat = {
      x: at.x,
      z: at.z,
      rotY: at.rotY,
      targetHeight,
      sampler,
      membership: Layers.PROP,
      colliderBounds: opts.colliderBounds,
    };
    if (solid) mountSolid(physics, model, parent, seat);
    else placeOnGround(model, parent, seat);
    return placed(id, def, model, null, null, noop, noop);
  }

  return placeBreakable(deps, id, def, breakage, at, solid, opts);
}

async function placeBreakable(
  deps: PlaceObjectDeps,
  id: ObjectId,
  def: ObjectDef,
  breakage: BreakageSpec,
  at: At,
  solid: boolean,
  opts: PlaceObjectOpts,
): Promise<PlacedObject> {
  const { physics, parent } = deps;
  const sampler = deps.sampler ?? FLAT;

  switch (breakage.mode) {
    case 'shatter': {
      const spec: ShatterPropSpec = shatterSpecOf(def);
      spec.owner = id;
      if (breakage.onBreak === 'keg') {
        const onKeg = deps.onKegBreak;
        if (!onKeg) throw new Error(`${id}: a keg needs deps.onKegBreak`);
        spec.onBreak = onKeg;
      }
      // placeShatterProp builds the same solid (load, fit, seat, PROP collider) and adds the chunk set.
      const barrel = await placeShatterProp(physics, parent, deps.debris.wood, at, spec, sampler);
      return placed(id, def, barrel.root, barrel, null, (dt) => barrel.update(dt), () => barrel.reset());
    }

    case 'collapse': {
      if (deps.wrapTarget && !opts.key) throw new Error(`${id}: co-op wrapping needs opts.key`);
      const key = opts.key;
      const wrap = deps.wrapTarget;
      const wall = await createCollapseWall({
        physics,
        parent,
        graph: await loadSupportGraph(breakage.graph),
        debris: opts.debris === 'wood' ? deps.debris.wood : deps.debris.stone,
        origin: { x: at.x, y: sampler.sampleHeight(at.x, at.z), z: at.z },
        rotY: at.rotY,
        takeSlot: deps.budget?.takeSlot,
        wrapTarget: wrap && key ? (pid, d) => wrap(pieceBreakableId(key, pid), d) : undefined,
        owner: id,
        colliderBounds: breakage.colliderBounds,
      });
      if (def.groundLayer) {
        // A static base node (sand disc, plinth) that nothing else draws: cloned at the structure's point.
        const { model, node } = def.groundLayer;
        const base = (await loadGltf(model)).scene.getObjectByName(node);
        if (!base) throw new Error(`${id}: ${model} has no ${node} node`);
        const ground = base.clone(true);
        ground.position.set(at.x, 0, at.z);
        parent.add(ground);
      }
      return placed(id, def, wall.root, null, wall, (dt) => wall.update(dt), () => wall.reset());
    }

    case 'single': {
      if (!deps.breakBudget) throw new Error(`${id}: a single breakable needs deps.breakBudget`);
      const model = await loadModel(id, def);
      opts.dress?.(model);
      placeOnGround(model, parent, { x: at.x, z: at.z, rotY: at.rotY, targetHeight: opts.heightM ?? heightMetres(def.height!) });
      // createDestructibleProp seats and blocks the model itself; its presentation ticks in updateDestructibles.
      const prop = createDestructibleProp(physics, deps.debris.wood, deps.breakBudget, breakage.collider, model, 1, sampler, {
        mode: 'upright',
        colliderBounds: breakage.colliderBounds,
      });
      return placed(id, def, model, prop, null, noop, () => prop.reset());
    }

    case 'topple': {
      const row = breakage.collider;
      const model = await loadModel(id, def);
      const seat = { x: at.x, z: at.z, rotY: at.rotY, targetHeight: heightMetres(def.height!), sampler, membership: Layers.PROP };
      let tracked: TrackedCollider | null = null;
      if (solid) tracked = mountSolid(physics, model, parent, seat);
      else placeOnGround(model, parent, seat);
      const prop = createToppleProp({ id: opts.key ?? id, root: model, parent, rowId: row });
      return placed(
        id,
        def,
        model,
        prop,
        null,
        (dt) => {
          prop.update(dt);
          // The standing collider leaves on the fall and returns on reset.
          if (tracked && prop.state !== 'intact' && prop.state !== 'damaged') {
            removePropBody(physics, tracked.body);
            tracked = null;
          }
        },
        () => {
          prop.reset();
          if (solid) tracked ??= solidify(physics, model, sampler, Layers.PROP);
        },
      );
    }

    case 'fell': {
      const tree = await createFellTree({
        physics,
        parent,
        x: at.x,
        z: at.z,
        yaw: at.rotY,
        id: opts.key,
        sampler,
        debris: deps.debris.wood,
        juice: deps.juice,
        owner: id,
        intactUrl: def.model,
        fellUrl: breakage.fellModel,
        targetHeight: heightMetres(def.height!),
      });
      return placed(id, def, tree.root, tree, null, (dt) => tree.update(dt), () => tree.reset());
    }

    case 'dummy': {
      if (!deps.scene) throw new Error(`${id}: a dummy needs deps.scene`);
      // Dynamic capsule with its own respawn: the dummy owns its body and mesh.
      const [dummy] = createDummiesAt(physics, deps.scene, [{ x: at.x, y: at.y ?? 1, z: at.z }]);
      if (!dummy) throw new Error(`${id}: createDummiesAt returned nothing`);
      return placed(id, def, dummy.mesh, dummy, null, (dt) => updateDummies([dummy], dt), noop);
    }

    case 'cannon': {
      if (!deps.cannons) throw new Error(`${id}: a cannon needs deps.cannons (the cannon rig)`);
      if (!opts.pile) throw new Error(`${id}: a cannon needs its pile point (opts.pile)`);
      // The rig owns the cannon's colliders, break targets and per-frame update, so no target here.
      const handle = deps.cannons.add({ x: at.x, z: at.z, rotY: at.rotY, pile: opts.pile });
      return placed(id, def, handle.root, null, null, noop, noop);
    }
  }
}
