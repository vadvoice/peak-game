import * as THREE from 'three';
import {
  CONFIG,
  SCALE_TABLE,
  type HitReaction,
  type WorldHeightKey,
} from '@peak/game-config';
import {
  cloneGltfScene,
  enableShadows,
  loadGltf,
  placeProp,
} from '../../assets/loadGltf';
import {
  type Damageable,
  type MeleeHit,
} from '../../combat/melee';

import { Layers } from '../../physics/layers';
import type { PhysicsWorld } from '../../physics/world';
import { blast, createChaosBudget, type ChaosBudget } from '../../world/chaosBudget';
import { createChipField, type ChipKind } from '../../world/chipField';
import { createCollapseWall, loadSupportGraph, type CollapseWall } from '../../world/collapseWall';
import type { DebrisPool } from '../../world/debrisPool';
import {
  createFellTree,
  updateFellTrees,
  type FellTreeJuiceDeps,
} from '../../world/fellTree';
import { solidify } from '../../world/seatSolid';
import { removePropBody, type TrackedCollider } from '../../world/staticColliders';
import { createToppleProp, type ToppleProp } from '../../world/toppleProp';
import { playTreeShake } from '../../audio/sfx';
import type { LabPoint, LabSceneConfig } from '../config';
import { BARREL_SPEC, placeShatterProp, SHATTER_PROP_SPECS, type ShatterBarrel } from '../../world/shatterPlacement';
import { placeHouseFurniture, type HouseFurnitureBreak } from './placeHouseFurniture';
import type { SeatSource } from '../seats';
import { breakableId, pieceBreakableId, TOPPLE_COLLIDER } from '@peak/sim';
import type { LabTopple, LabToppleKind } from '@peak/scenarios';

const FLAT = { sampleHeight: () => 0 };
/** Fallen canopy centre, measured from the trunk. */
const CANOPY_REACH_M = 3;
/** Palisade pieces are built at native size; the run is scaled by the lab fence scale (its shipped row). */
const FENCE_SCALE = SCALE_TABLE.assets['shipped-fence-wood-straight']!.runtimeScale!;
/** The run sits at native x -1 (Fence_Sections); this origin centres it on the layout point. */
const FENCE_RUN_CENTRE_X = 1;
/** Topple models and the world height each is fitted to (CONFIG.world key). */
const TOPPLE_MODEL: Record<LabToppleKind, { url: string; targetKey: WorldHeightKey }> = {
  gate: { url: '/models/environment/fence_wood_straight_gate.gltf', targetKey: 'fenceHeight' },
  target: { url: '/models/props/target.gltf', targetKey: 'allyHeight' },
  flagBlue: { url: '/models/environment/flag_blue.gltf', targetKey: 'bannerHeight' },
  flagRed: { url: '/models/environment/flag_red.gltf', targetKey: 'bannerHeight' },
};


export type DestructionPilotHandles = {
  /** A structure piece's combat target by graph id (DEV hooks and tests). */
  damageableOf: (id: string) => Damageable | undefined;
  /** A structure piece's live mesh by graph id (DEV read-out). */
  meshOf: (id: string) => THREE.Object3D | undefined;
  /** The real (unwrapped) target of a breakable id from `breakables.ts`; kegs have none. */
  targetOf: (id: string) => Damageable | undefined;
  update: (dt: number, viewerX: number, viewerZ: number) => void;
  /** Queue a killing blow on every prop through the shared budget. */
  breakAll: () => void;
  /**
   * Hold E beside an intact keg to light its fuse. Returns the prompt anchor and hold
   * progress (0..1) while a keg is in reach, else null.
   */
  kegIgnite: (dt: number, hero: { x: number; z: number }, held: boolean) => { x: number; z: number; progress: number } | null;
  pushCombatTargets: (out: Damageable[]) => void;
  /** Chairs and stools the hero can sit on (shatter props and house furniture). */
  seats: () => SeatSource[];
  /** Shared break queue; cannon impacts go through it too. */
  budget: ChaosBudget;
  /**
   * 'shared' restores only the server-tracked props (co-op reset notice); 'local' only the
   * untracked state (kegs, fuses, debris); 'all' is the solo reset.
   */
  reset: (scope?: ResetScope) => void;
};

export type ResetScope = 'all' | 'local' | 'shared';

export type PlacePilotPropsOptions = {
  layout: Pick<
    LabSceneConfig,
    'oaks' | 'barrels' | 'kegs' | 'shatterProps' | 'walls' | 'houses' | 'towers' | 'castleTowers' | 'mills' | 'wells' | 'markets' | 'homesA' | 'fences' | 'topples'
  >;
  debris: DebrisPool;
  juice: FellTreeJuiceDeps;
  onBlast: (x: number, z: number) => void;
  /** Live hero and hostiles: a blast hits them with knockdown or launch, not the prop damage. */
  people?: () => Damageable[];
  /** A keg's fuse was lit at this point. */
  onLit?: (x: number, z: number) => void;
  /** Co-op: wraps each shared breakable's target (by id) so hits go through the server. */
  wrapTarget?: (id: string, target: Damageable) => Damageable;
};

const kegCfg = CONFIG.destructionPilot.keg;
const PERSON_REACTION: HitReaction = {
  hitstunSec: kegCfg.personHitstunSec,
  knockback: kegCfg.personKnockback,
  launchVy: kegCfg.personLaunchVy,
};
/** Kills a keg outright: its break runs the blast through `onBreak`. */
const KEG_BURST: MeleeHit = { damage: Infinity, dirX: 0, dirZ: -1, impulse: kegCfg.impulse, stagger: false };

/** Oaks, shatter barrels and props, collapse walls and houses at the scene's layout points. */
export async function placePilotProps(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  opts: PlacePilotPropsOptions,
): Promise<DestructionPilotHandles> {
  const { layout, debris, juice, onBlast, people, onLit } = opts;
  const budget = createChaosBudget();
  const chips = createChipField(scene);
  const fuses: { x: number; z: number; sec: number }[] = [];
  /** Lit kegs and their seconds left to burn. */
  const lit = new Map<ShatterBarrel, number>();
  let igniting: ShatterBarrel | null = null;
  let igniteSec = 0;
  /** Hold E after a light: the hold must be let go before the next keg takes it. */
  let spent = false;

  /** Every spawned chunk sheds chips; far ones shed only chips. */
  const debrisWithChips = (kind: ChipKind, perChunk: number): DebrisPool => ({
    ...debris,
    spawnAuthoredChunks(chunks) {
      for (const c of chunks) {
        const len = Math.hypot(c.impulseX, c.impulseZ) || 1;
        chips.emit(kind, c.x, c.y, c.z, c.impulseX / len, c.impulseZ / len, perChunk);
      }
      return debris.spawnAuthoredChunks(chunks.filter((c) => !budget.isFar(c.x, c.z)));
    },
  });
  const woodDebris = debrisWithChips('wood', 6);
  const stoneDebris = debrisWithChips('stone', 12);
  const oakJuice: FellTreeJuiceDeps = {
    ...juice,
    onShake: playTreeShake,
    onLand(info) {
      juice.onLand?.(info);
      const { x, z, dirX, dirZ } = info;
      chips.emit('leaf', x + dirX * CANOPY_REACH_M, 0.8, z + dirZ * CANOPY_REACH_M, dirX, dirZ, 24);
    },
  };
  const root = new THREE.Group();
  root.name = 'destructionPilotProps';
  scene.add(root);

  const structures = new Map<string, CollapseWall>();
  const wrapTarget = opts.wrapTarget;
  // The ground layer (sand disc, plinth) is the static `<kind>_base` node: nothing else draws it.
  const addGroundLayer = async (kind: 'well' | 'market', { x, z }: LabPoint) => {
    const url = `/models/destruction/${kind}/${kind === 'well' ? 'Well' : 'Market'}_Sections.gltf`;
    const base = (await loadGltf(url)).scene.getObjectByName(`${kind}_base`);
    if (!base) throw new Error(`placePilotProps: ${url} has no ${kind}_base node`);
    const ground = base.clone(true);
    ground.position.set(x, 0, z);
    root.add(ground);
  };
  const placeStructure = async (
    name: 'wall' | 'house' | 'home_A' | 'watchtower' | 'castle' | 'lumbermill' | 'well' | 'market' | 'fence',
    { x, z, rotY }: LabPoint,
    sid: string,
  ): Promise<CollapseWall> => {
    // A palisade run is one scaled group, so its pieces, colliders and fall keep one scale.
    const fence = name === 'fence';
    let host: THREE.Object3D = root;
    if (fence) {
      host = new THREE.Group();
      host.position.set(x, 0, z);
      host.scale.setScalar(FENCE_SCALE);
      root.add(host);
    }
    const wall = await createCollapseWall({
      physics,
      parent: host,
      graph: await loadSupportGraph(name),
      debris: fence ? woodDebris : stoneDebris,
      origin: fence ? { x: FENCE_RUN_CENTRE_X, y: 0, z: 0 } : { x, y: 0, z },
      rotY,
      takeSlot: budget.takeSlot,
      wrapTarget: wrapTarget ? (pid, d) => wrapTarget(pieceBreakableId(sid, pid), d) : undefined,
    });
    structures.set(sid, wall);
    return wall;
  };
  const houseFurniture: HouseFurnitureBreak[] = [];
  const seats: SeatSource[] = [];
  const [oaks, barrels, kegs, walls] = await Promise.all([
    Promise.all(
      layout.oaks.map(({ x, z }) =>
        createFellTree({ physics, parent: root, x, z, debris, juice: oakJuice }),
      ),
    ),
    Promise.all([
      ...layout.barrels.map((at) => placeShatterProp(physics, root, woodDebris, at, BARREL_SPEC)),
      ...layout.shatterProps.map(async ({ kind, x, z, rotY }) => {
        const prop = await placeShatterProp(physics, root, woodDebris, { x, z, rotY }, SHATTER_PROP_SPECS[kind]);
        if (kind === 'chair' || kind === 'stool') {
          seats.push({ kind, root: prop.root, get alive() { return prop.alive; } });
        }
        return prop;
      }),
    ]),
    Promise.all(
      layout.kegs.map((at) =>
        placeShatterProp(physics, root, woodDebris, at, {
          ...BARREL_SPEC,
          onBreak: (x, z) => {
            onBlast(x, z);
            fuses.push({ x, z, sec: CONFIG.destructionPilot.keg.fuseSec });
          },
        }),
      ),
    ),
    Promise.all([
      ...layout.walls.map((at, i) => placeStructure('wall', at, breakableId('wall', i))),
      ...(layout.fences ?? []).map((at, i) => placeStructure('fence', at, breakableId('fence', i))),
      ...layout.towers.map((at, i) => placeStructure('watchtower', at, breakableId('tower', i))),
      ...(layout.castleTowers ?? []).map((at, i) => placeStructure('castle', at, breakableId('castle', i))),
      ...(layout.mills ?? []).map((at, i) => placeStructure('lumbermill', at, breakableId('mill', i))),
      ...(layout.wells ?? []).map(async (at, i) => {
        await addGroundLayer('well', at);
        return placeStructure('well', at, breakableId('well', i));
      }),
      ...(layout.markets ?? []).map(async (at, i) => {
        await addGroundLayer('market', at);
        return placeStructure('market', at, breakableId('market', i));
      }),
      ...(layout.homesA ?? []).map((at, i) => placeStructure('home_A', at, breakableId('homeA', i))),
      ...layout.houses.map(async (at, i) => {
        const house = await placeStructure('house', at, breakableId('house', i));
        houseFurniture.push(...(await placeHouseFurniture(physics, root, at, woodDebris, i)));
        return house;
      }),
    ]),
  ]);

  const topples = await Promise.all((layout.topples ?? []).map((at, i) => placeTopple(physics, root, at, i)));

  const furnitureById = new Map(houseFurniture.map((f) => [f.breakId, f]));
  for (const piece of houseFurniture) {
    if (piece.seat) seats.push({ kind: piece.seat, root: piece.root, get alive() { return piece.alive; } });
  }

  const damageableOf = (id: string): Damageable | undefined => {
    for (const wall of walls) {
      const d = wall.damageableOf(id);
      if (d) return d;
    }
    return undefined;
  };
  const meshOf = (id: string): THREE.Object3D | undefined => {
    for (const wall of walls) {
      const m = wall.meshOf(id);
      if (m) return m;
    }
    return undefined;
  };
  // Oaks, barrels and shatter props by breakable id. `barrels` holds the barrels, then the shatter props.
  const direct = new Map<string, Damageable>();
  oaks.forEach((d, i) => direct.set(breakableId('oak', i), d));
  barrels.forEach((d, i) =>
    direct.set(
      i < layout.barrels.length ? breakableId('barrel', i) : breakableId('shatter', i - layout.barrels.length),
      d,
    ),
  );
  topples.forEach((t, i) => direct.set(breakableId('topple', i), t.prop));
  const targetOf = (id: string): Damageable | undefined => {
    const furniture = furnitureById.get(id);
    if (furniture) return furniture;
    const slash = id.indexOf('/');
    if (slash >= 0) return structures.get(id.slice(0, slash))?.damageableOf(id.slice(slash + 1));
    return direct.get(id);
  };
  const pushCombatTargets = (out: Damageable[]): void => {
    for (const [id, d] of direct) {
      if (!d.alive) continue;
      out.push(wrapTarget ? wrapTarget(id, d) : d);
    }
    for (const keg of kegs) if (keg.alive) out.push(keg);
    for (const wall of walls) wall.pushCombatTargets(out);
    for (const piece of houseFurniture) if (piece.alive) out.push(wrapTarget ? wrapTarget(piece.breakId, piece) : piece);
  };
  const aliveTargets = (): Damageable[] => {
    const out: Damageable[] = [];
    pushCombatTargets(out);
    return out;
  };

  return {
    damageableOf,
    meshOf,
    targetOf,
    update(dt, viewerX, viewerZ) {
      for (const fuse of fuses) fuse.sec -= dt;
      while (fuses.length > 0 && fuses[0]!.sec <= 0) {
        const { x, z } = fuses.shift()!;
        blast(budget, aliveTargets(), x, z);
        if (people) {
          blast(budget, people(), x, z, {
            damage: kegCfg.personDamage,
            knockdown: true,
            reaction: PERSON_REACTION,
          });
        }
      }
      for (const [keg, sec] of lit) {
        if (!keg.alive) lit.delete(keg);
        else if (sec <= dt) {
          lit.delete(keg);
          keg.takeHit(KEG_BURST);
        } else lit.set(keg, sec - dt);
      }
      budget.update(dt, viewerX, viewerZ);
      updateFellTrees(oaks, dt);
      for (const barrel of barrels) barrel.update(dt);
      for (const t of topples) t.update(dt);
      for (const keg of kegs) keg.update(dt);
      for (const wall of walls) wall.update(dt);
      chips.update(dt);
    },
    kegIgnite(dt, hero, held) {
      let best: ShatterBarrel | null = null;
      let bestD = kegCfg.igniteReachM;
      for (const keg of kegs) {
        if (!keg.alive || lit.has(keg)) continue;
        const p = keg.position();
        const d = Math.hypot(p.x - hero.x, p.z - hero.z);
        if (d <= bestD) {
          best = keg;
          bestD = d;
        }
      }
      if (!best) {
        igniting = null;
        igniteSec = 0;
        return null;
      }
      if (best !== igniting) {
        igniting = best;
        igniteSec = 0;
      }
      if (!held) {
        igniteSec = 0;
        spent = false;
      } else if (!spent) {
        igniteSec += dt;
        if (igniteSec >= kegCfg.lightHoldSec) {
          const p = best.position();
          lit.set(best, kegCfg.burnSec);
          onLit?.(p.x, p.z);
          igniting = null;
          igniteSec = 0;
          spent = true;
        }
      }
      if (spent && held) return null;
      const p = best.position();
      return { x: p.x, z: p.z, progress: igniteSec / kegCfg.lightHoldSec };
    },
    breakAll() {
      const hit = { damage: Infinity, dirX: 0, dirZ: -1, impulse: 6, stagger: false };
      for (const t of aliveTargets()) {
        const { x, z } = t.position();
        budget.request(x, z, () => t.takeHit(hit), () => t.alive);
      }
    },
    pushCombatTargets,
    seats: () => seats,
    budget,
    reset(scope: ResetScope = 'all') {
      // Caller clears debris first; then restore the props in scope.
      budget.clear();
      if (scope !== 'shared') {
        fuses.length = 0;
        lit.clear();
        igniting = null;
        igniteSec = 0;
        spent = false;
        chips.clear();
        for (const keg of kegs) keg.reset();
      }
      if (scope === 'local') return;
      for (const oak of oaks) oak.reset();
      for (const barrel of barrels) barrel.reset();
      for (const t of topples) t.reset();
      for (const wall of walls) wall.reset();
      for (const piece of houseFurniture) piece.reset();
    },
  };
}

type PlacedTopple = { prop: ToppleProp; update(dt: number): void; reset(): void };

/**
 * A toppling prop: fitted and placed like a shatter prop, struck until its HP is gone. Its standing
 * collider leaves on the fall and returns on reset.
 */
async function placeTopple(
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  at: LabTopple,
  index: number,
): Promise<PlacedTopple> {
  const spec = TOPPLE_MODEL[at.kind];
  const model = cloneGltfScene((await loadGltf(spec.url)).scene);
  enableShadows(model);
  placeProp(model, { targetHeight: CONFIG.world[spec.targetKey] });
  model.rotation.y = at.rotY ?? 0;
  model.position.x += at.x;
  model.position.z += at.z;
  parent.add(model);
  const prop = createToppleProp({
    id: breakableId('topple', index),
    root: model,
    parent,
    rowId: TOPPLE_COLLIDER[at.kind]!,
  });
  let tracked: TrackedCollider | null = solidify(physics, model, FLAT, Layers.PROP);
  return {
    prop,
    update(dt) {
      prop.update(dt);
      if (tracked && prop.state !== 'intact' && prop.state !== 'damaged') {
        removePropBody(physics, tracked.body);
        tracked = null;
      }
    },
    reset() {
      prop.reset();
      tracked ??= solidify(physics, model, FLAT, Layers.PROP);
    },
  };
}
