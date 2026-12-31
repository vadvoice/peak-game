import * as THREE from 'three';
import {
  CONFIG,
  SCALE_TABLE,
  type HitReaction,
} from '@peak/game-config';
import {
  type Damageable,
  type MeleeHit,
} from '../../combat/melee';

import type { PhysicsWorld } from '../../physics/world';
import { blast, createChaosBudget, type ChaosBudget } from '../../world/chaosBudget';
import { createChipField, type ChipKind } from '../../world/chipField';
import type { CollapseWall } from '../../world/collapseWall';
import type { DebrisPool } from '../../world/debrisPool';
import type { DestructibleBreakBudget } from '../../world/destructibles';
import type { FellTreeJuiceDeps } from '../../world/fellTree';
import { playTreeShake } from '../../audio/sfx';
import type { LabPoint, LabSceneConfig } from '../config';
import { labTreeKind } from '../../objects/labKinds';
import { sampleHeight } from '../../world/landform';
import type { HeightSampler } from '../../world/types';
import { placeHouseFurniture, type HouseFurnitureBreak } from './placeHouseFurniture';
import type { SeatSource } from '../../seats/seats';
import { breakableId } from '@peak/sim';
import { placeObject, type PlaceObjectDeps, type PlacedObject } from '../../objects/placeObject';
import {
  LAB_KEG_OBJECT,
  LAB_SHATTER_OBJECT,
  LAB_STRUCTURE_OBJECT,
  LAB_TOPPLE_OBJECT,
  type LabStructureKind,
} from '../../objects/labKinds';

/** Fallen canopy centre, measured from the trunk. */
const CANOPY_REACH_M = 3;
/** Palisade pieces are built at native size; the run is scaled by the lab fence scale (its shipped row). */
const FENCE_SCALE = SCALE_TABLE.assets['shipped-fence-wood-straight']!.runtimeScale!;
/** The run sits at native x -1 (Fence_Sections); this origin centres it on the layout point. */
const FENCE_RUN_CENTRE_X = 1;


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
   * untracked state (kegs, fuses, debris, extra breakables); 'all' is the solo reset.
   */
  reset: (scope?: ResetScope) => void;
};

export type ResetScope = 'all' | 'local' | 'shared';

export type PlacePilotPropsOptions = {
  layout: Pick<
    LabSceneConfig,
    'oaks' | 'barrels' | 'kegs' | 'shatterProps' | 'walls' | 'houses' | 'towers' | 'citadels' | 'mills' | 'wells' | 'markets' | 'homesA' | 'fences' | 'topples' | 'tents'
  >;
  debris: DebrisPool;
  juice: FellTreeJuiceDeps;
  onBlast: (x: number, z: number) => void;
  /** A tree was struck and did not fall (x, z at the trunk). */
  onTreeHit?: (x: number, z: number) => void;
  /** Live hero and hostiles: a blast hits them with knockdown or launch, not the prop damage. */
  people?: () => Damageable[];
  /** A keg's fuse was lit at this point. */
  onLit?: (x: number, z: number) => void;
  /** Co-op: wraps each shared breakable's target (by id) so hits go through the server. */
  wrapTarget?: (id: string, target: Damageable) => Damageable;
  /** Shared single-break budget (a walk-in tent is a single breakable). */
  breakBudget: DestructibleBreakBudget;
  /** Placed breakables outside the pilot's layout (lab decor, town cover): hit, blasted, ticked and reset with the pilot. The array may fill after the call. */
  extraBreakables?: readonly PlacedObject[];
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
  const { layout, debris, juice, onBlast, onTreeHit, people, onLit } = opts;
  const budget = createChaosBudget();
  const chips = createChipField(scene, sampleHeight);
  const fuses: { x: number; z: number; sec: number }[] = [];
  /** Lit kegs and their seconds left to burn. */
  const lit = new Map<PlacedObject, number>();
  let igniting: PlacedObject | null = null;
  let igniteSec = 0;
  /** Hold E after a light: the hold must be let go before the next keg takes it. */
  let spent = false;
  const extra = opts.extraBreakables ?? [];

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
    onShake(x, z) {
      playTreeShake();
      onTreeHit?.(x, z);
    },
    onLand(info) {
      juice.onLand?.(info);
      const { x, z, dirX, dirZ } = info;
      chips.emit('leaf', x + dirX * CANOPY_REACH_M, 0.8, z + dirZ * CANOPY_REACH_M, dirX, dirZ, 24);
    },
  };
  const root = new THREE.Group();
  root.name = 'destructionPilotProps';
  scene.add(root);

  const wrapTarget = opts.wrapTarget;
  const deps: PlaceObjectDeps = {
    physics,
    parent: root,
    debris: { wood: woodDebris, stone: stoneDebris },
    budget,
    sampler: { sampleHeight },
    wrapTarget,
    breakBudget: opts.breakBudget,
    onKegBreak(x, z) {
      onBlast(x, z);
      fuses.push({ x, z, sec: CONFIG.destructionPilot.keg.fuseSec });
    },
  };
  const structureById = new Map<string, CollapseWall>();
  /** Single-body structures (the walk-in tent): no wall, one combat target. */
  const singleTargets = new Map<string, Damageable>();
  const placeStructure = async (
    name: LabStructureKind,
    at: LabPoint & { stretch?: number },
    sid: string,
  ): Promise<PlacedObject> => {
    // A palisade run is one scaled group, so its pieces, colliders and fall keep one scale.
    let placedAt: PlacedObject;
    if (name !== 'fence') {
      placedAt = await placeObject(deps, LAB_STRUCTURE_OBJECT[name], at, { key: sid });
    } else {
      // Heading turns the host so the run's long axis (local z) follows it; stretch lengthens that axis only.
      const host = new THREE.Group();
      host.position.set(at.x, 0, at.z);
      host.rotation.y = at.rotY ?? 0;
      host.scale.set(FENCE_SCALE, FENCE_SCALE, FENCE_SCALE * (at.stretch ?? 1));
      root.add(host);
      host.updateMatrixWorld(true);
      // Collapse pieces sample ground at their local origin. The host scales that origin, so the sampler maps
      // local to world ground and divides out the run scale: a run on a slope seats at the ground under it.
      const runGround: HeightSampler = {
        sampleHeight: (lx, lz) => {
          const w = new THREE.Vector3(lx, 0, lz).applyMatrix4(host.matrixWorld);
          return sampleHeight(w.x, w.z) / FENCE_SCALE;
        },
      };
      placedAt = await placeObject(
        { ...deps, parent: host, sampler: runGround },
        LAB_STRUCTURE_OBJECT.fence,
        { x: FENCE_RUN_CENTRE_X, z: 0 },
        { key: sid, debris: 'wood' },
      );
    }
    if (placedAt.wall) structureById.set(sid, placedAt.wall);
    else if (placedAt.target) singleTargets.set(sid, placedAt.target);
    return placedAt;
  };
  const houseFurniture: HouseFurnitureBreak[] = [];
  const seats: SeatSource[] = [];
  const [oaks, barrels, shatters, kegs, structures] = await Promise.all([
    Promise.all(
      layout.oaks.map(({ x, z }, i) =>
        placeObject(
          { ...deps, debris: { wood: debris, stone: stoneDebris }, juice: oakJuice },
          labTreeKind(i),
          { x, z },
          { key: breakableId('oak', i) },
        ),
      ),
    ),
    Promise.all(layout.barrels.map((at, i) => placeObject(deps, 'barrel', at, { key: breakableId('barrel', i) }))),
    Promise.all(
      layout.shatterProps.map(async ({ kind, x, z, rotY }, i) => {
        const prop = await placeObject(deps, LAB_SHATTER_OBJECT[kind], { x, z, rotY }, { key: breakableId('shatter', i) });
        if (prop.def.seat) {
          seats.push({ kind: prop.def.seat, root: prop.root, get alive() { return prop.target!.alive; } });
        }
        return prop;
      }),
    ),
    Promise.all(
      layout.kegs.map((at, i) => placeObject(deps, LAB_KEG_OBJECT, at, { key: breakableId('keg', i) })),
    ),
    Promise.all([
      ...layout.walls.map((at, i) => placeStructure('wall', at, breakableId('wall', i))),
      ...(layout.fences ?? []).map((at, i) => placeStructure('fence', at, breakableId('fence', i))),
      ...layout.towers.map((at, i) => placeStructure('watchtower', at, breakableId('tower', i))),
      ...(layout.citadels ?? []).map((at, i) => placeStructure('citadel', at, breakableId('citadel', i))),
      ...(layout.mills ?? []).map((at, i) => placeStructure('lumbermill', at, breakableId('mill', i))),
      ...(layout.wells ?? []).map((at, i) => placeStructure('well', at, breakableId('well', i))),
      ...(layout.markets ?? []).map((at, i) => placeStructure('market', at, breakableId('market', i))),
      ...(layout.homesA ?? []).map((at, i) => placeStructure('home_A', at, breakableId('homeA', i))),
      ...(layout.tents ?? []).map((at, i) => placeStructure('tent_large', at, breakableId('tent', i))),
      ...layout.houses.map(async (at, i) => {
        const house = await placeStructure('house', at, breakableId('house', i));
        houseFurniture.push(...(await placeHouseFurniture(physics, root, at, woodDebris, i, { sampleHeight })));
        return house;
      }),
    ]),
  ]);
  const walls = structures.flatMap((s) => (s.wall ? [s.wall] : []));

  const topples = await Promise.all(
    (layout.topples ?? []).map((at, i) => placeObject(deps, LAB_TOPPLE_OBJECT[at.kind], at, { key: breakableId('topple', i) })),
  );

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
  // Oaks, barrels, shatter props and topples by breakable id.
  const direct = new Map<string, Damageable>();
  oaks.forEach((o, i) => direct.set(breakableId('oak', i), o.target!));
  barrels.forEach((b, i) => direct.set(breakableId('barrel', i), b.target!));
  shatters.forEach((s, i) => direct.set(breakableId('shatter', i), s.target!));
  topples.forEach((t, i) => direct.set(breakableId('topple', i), t.target!));
  const targetOf = (id: string): Damageable | undefined => {
    const furniture = furnitureById.get(id);
    if (furniture) return furniture;
    const single = singleTargets.get(id);
    if (single) return single;
    const slash = id.indexOf('/');
    if (slash >= 0) return structureById.get(id.slice(0, slash))?.damageableOf(id.slice(slash + 1));
    return direct.get(id);
  };
  const pushCombatTargets = (out: Damageable[]): void => {
    for (const [id, d] of direct) {
      if (!d.alive) continue;
      out.push(wrapTarget ? wrapTarget(id, d) : d);
    }
    for (const keg of kegs) if (keg.target!.alive) out.push(keg.target!);
    for (const wall of walls) wall.pushCombatTargets(out);
    for (const [id, d] of singleTargets) if (d.alive) out.push(wrapTarget ? wrapTarget(id, d) : d);
    for (const piece of houseFurniture) if (piece.alive) out.push(wrapTarget ? wrapTarget(piece.breakId, piece) : piece);
    for (const p of extra) if (p.target?.alive) out.push(p.target);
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
        if (!keg.target!.alive) lit.delete(keg);
        else if (sec <= dt) {
          lit.delete(keg);
          keg.target!.takeHit(KEG_BURST);
        } else lit.set(keg, sec - dt);
      }
      budget.update(dt, viewerX, viewerZ);
      for (const o of oaks) o.update(dt);
      for (const barrel of barrels) barrel.update(dt);
      for (const s of shatters) s.update(dt);
      for (const t of topples) t.update(dt);
      for (const keg of kegs) keg.update(dt);
      for (const wall of walls) wall.update(dt);
      for (const p of extra) p.update(dt);
      chips.update(dt);
    },
    kegIgnite(dt, hero, held) {
      let best: PlacedObject | null = null;
      let bestD = kegCfg.igniteReachM;
      for (const keg of kegs) {
        if (!keg.target!.alive || lit.has(keg)) continue;
        const p = keg.target!.position();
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
          const p = best.target!.position();
          lit.set(best, kegCfg.burnSec);
          onLit?.(p.x, p.z);
          igniting = null;
          igniteSec = 0;
          spent = true;
        }
      }
      if (spent && held) return null;
      const p = best.target!.position();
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
        for (const p of extra) p.reset();
      }
      if (scope === 'local') return;
      for (const oak of oaks) oak.reset();
      for (const barrel of barrels) barrel.reset();
      for (const s of shatters) s.reset();
      for (const t of topples) t.reset();
      for (const wall of walls) wall.reset();
      for (const piece of houseFurniture) piece.reset();
    },
  };
}
