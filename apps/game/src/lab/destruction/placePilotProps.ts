import * as THREE from 'three';
import {
  CONFIG,
  SCALE_TABLE,
  type HitReaction,
  type SupportGraphJson,
  type WorldHeightKey,
} from '@peak/game-config';
import {
  cloneGltfScene,
  enableShadows,
  loadGltf,
  placeProp,
} from '../../assets/loadGltf';
import {
  NO_HIT,
  type Damageable,
  type HitResult,
  type MeleeHit,
  type SmashBounds,
} from '../../combat/melee';

import { PropRock } from '../../feel/propRock';
import { groups, Layers } from '../../physics/layers';
import type { PhysicsWorld } from '../../physics/world';
import { blast, createChaosBudget, type ChaosBudget } from '../../world/chaosBudget';
import { createChipField, type ChipKind } from '../../world/chipField';
import { type BreakProfile } from '../../world/destructibles';
import { collectFlashMaterials, createHitPresentation, type HitPresentation } from '../../world/hitPresentation';
import { createCollapseWall, type CollapseWall } from '../../world/collapseWall';
import type { DebrisPool } from '../../world/debrisPool';
import {
  createFellTree,
  updateFellTrees,
  type FellTreeJuiceDeps,
} from '../../world/fellTree';
import { supportContact, worldVisibleBounds } from '../../world/seatBounds';
import { addSeatedCollider, solidify } from '../../world/seatSolid';
import {
  BARREL_CHUNKS_JSON,
  createShatterProp,
  loadShatterAssets,
} from '../../world/shatterProp';
import { removePropBody, type TrackedCollider } from '../../world/staticColliders';
import { createToppleProp, type ToppleProp } from '../../world/toppleProp';
import { playTreeShake } from '../../audio/sfx';
import type { LabPoint, LabSceneConfig, LabShatterPropKind } from '../config';
import { placeHouseFurniture, type HouseFurnitureBreak } from './placeHouseFurniture';
import type { SeatSource } from '../seats';
import { breakableId, pieceBreakableId, TOPPLE_COLLIDER } from '@peak/sim';
import type { LabTopple, LabToppleKind } from '@peak/scenarios';

const FLAT = { sampleHeight: () => 0 };
const _smashBox = new THREE.Box3();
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

export type ShatterBarrel = Damageable & {
  readonly root: THREE.Object3D;
  readonly maxHp: number;
  readonly breakProfile: BreakProfile;
  update: (dt: number) => void;
  reset: () => void;
  /** Late joiner: the finished state with no burst, chunks or fall. */
  settleBroken: (dirX: number, dirZ: number) => void;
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

/** One destructible shatter prop: intact model, chunk set, scale-table collider and height target. */
type ShatterPropSpec = {
  intactUrl: string;
  chunksJsonUrl: string;
  /** Scale-table collider id; its `hp` is the break HP. */
  colliderId: string;
  /** `CONFIG.world` height the intact model is scaled to. */
  targetKey: WorldHeightKey;
  /** Explicit height in metres; overrides `targetKey` (tall town props keep their decor height). */
  height?: number;
  /** Makes it an explosive keg (painted red). */
  onBreak?: (x: number, z: number) => void;
};

const BARREL_SPEC: ShatterPropSpec = {
  intactUrl: '/models/props/Barrel.gltf',
  chunksJsonUrl: BARREL_CHUNKS_JSON,
  colliderId: 'prop-destruction-barrel',
  targetKey: 'propHeight',
};
export const SHATTER_PROP_SPECS: Record<LabShatterPropKind, ShatterPropSpec> = {
  crate: {
    intactUrl: '/models/props/Crate_Wooden.gltf',
    chunksJsonUrl: '/data/destruction/crate.chunks.json',
    colliderId: 'prop-destruction-crate',
    targetKey: 'propHeight',
  },
  barrelApples: {
    intactUrl: '/models/props/Barrel_Apples.gltf',
    chunksJsonUrl: '/data/destruction/barrel_apples.chunks.json',
    colliderId: 'prop-destruction-barrel-apples',
    targetKey: 'propHeight',
  },
  stool: {
    intactUrl: '/models/props/Stool.gltf',
    chunksJsonUrl: '/data/destruction/stool.chunks.json',
    colliderId: 'prop-destruction-stool',
    targetKey: 'stoolHeight',
  },
  chair: {
    intactUrl: '/models/props/Chair_1.gltf',
    chunksJsonUrl: '/data/destruction/chair.chunks.json',
    colliderId: 'prop-destruction-chair',
    targetKey: 'chairHeight',
  },
  table: {
    intactUrl: '/models/props/Table_Large.gltf',
    chunksJsonUrl: '/data/destruction/table.chunks.json',
    colliderId: 'prop-destruction-table',
    targetKey: 'tableHeight',
  },
  stall: {
    intactUrl: '/models/props/Stall_Empty.gltf',
    chunksJsonUrl: '/data/destruction/stall.chunks.json',
    colliderId: 'prop-destruction-stall',
    targetKey: 'propHeight',
    height: 2.4,
  },
  farmCrateApple: {
    intactUrl: '/models/props/FarmCrate_Apple.gltf',
    chunksJsonUrl: '/data/destruction/farm_crate_apple.chunks.json',
    colliderId: 'prop-destruction-farm-crate-apple',
    targetKey: 'propHeight',
    // Low and wide: the hub's apple crate height, not the 1 m wooden crate.
    height: 0.55,
  },
  stallCart: {
    intactUrl: '/models/props/Stall_Cart_Empty.gltf',
    chunksJsonUrl: '/data/destruction/stall_cart.chunks.json',
    colliderId: 'prop-destruction-stall-cart',
    targetKey: 'propHeight',
    height: 1.5,
  },
  wagon: {
    intactUrl: '/models/props/Prop_Wagon.gltf',
    chunksJsonUrl: '/data/destruction/wagon.chunks.json',
    colliderId: 'prop-destruction-wagon',
    targetKey: 'propHeight',
    height: 1.5,
  },
  bench: {
    intactUrl: '/models/props/Bench.gltf',
    chunksJsonUrl: '/data/destruction/bench.chunks.json',
    colliderId: 'prop-destruction-bench',
    targetKey: 'propHeight',
    // Town bench height (the decor bench), not the 1 m crate height.
    height: 0.6,
  },
  bucket: {
    intactUrl: '/models/props/Bucket_Wooden_1.gltf',
    chunksJsonUrl: '/data/destruction/bucket.chunks.json',
    colliderId: 'prop-destruction-bucket',
    targetKey: 'propHeight',
    height: 0.45,
  },
  crateABig: {
    intactUrl: '/models/props/crate_A_big.gltf',
    chunksJsonUrl: '/data/destruction/crate_a_big.chunks.json',
    colliderId: 'prop-destruction-crate-a-big',
    targetKey: 'propHeight',
  },
  crateASmall: {
    intactUrl: '/models/props/crate_A_small.gltf',
    chunksJsonUrl: '/data/destruction/crate_a_small.chunks.json',
    colliderId: 'prop-destruction-crate-a-small',
    targetKey: 'propHeight',
  },
  crateBBig: {
    intactUrl: '/models/props/crate_B_big.gltf',
    chunksJsonUrl: '/data/destruction/crate_b_big.chunks.json',
    colliderId: 'prop-destruction-crate-b-big',
    targetKey: 'propHeight',
  },
  crateBSmall: {
    intactUrl: '/models/props/crate_B_small.gltf',
    chunksJsonUrl: '/data/destruction/crate_b_small.chunks.json',
    colliderId: 'prop-destruction-crate-b-small',
    targetKey: 'propHeight',
  },
  crateLongA: {
    intactUrl: '/models/props/crate_long_A.gltf',
    chunksJsonUrl: '/data/destruction/crate_long_a.chunks.json',
    colliderId: 'prop-destruction-crate-long-a',
    targetKey: 'propHeight',
  },
  crateOpen: {
    intactUrl: '/models/props/crate_open.gltf',
    chunksJsonUrl: '/data/destruction/crate_open.chunks.json',
    colliderId: 'prop-destruction-crate-open',
    targetKey: 'propHeight',
  },
  sack: {
    intactUrl: '/models/props/sack.gltf',
    chunksJsonUrl: '/data/destruction/sack.chunks.json',
    colliderId: 'prop-destruction-sack',
    targetKey: 'propHeight',
  },
  pallet: {
    intactUrl: '/models/props/pallet.gltf',
    chunksJsonUrl: '/data/destruction/pallet.chunks.json',
    colliderId: 'prop-destruction-pallet',
    targetKey: 'propHeight',
  },
  wheelbarrow: {
    intactUrl: '/models/props/wheelbarrow.gltf',
    chunksJsonUrl: '/data/destruction/wheelbarrow.chunks.json',
    colliderId: 'prop-destruction-wheelbarrow',
    targetKey: 'propHeight',
  },
  weaponRack: {
    intactUrl: '/models/props/weaponrack.gltf',
    chunksJsonUrl: '/data/destruction/weaponrack.chunks.json',
    colliderId: 'prop-destruction-weaponrack',
    targetKey: 'propHeight',
  },
  ladder: {
    intactUrl: '/models/props/ladder.gltf',
    chunksJsonUrl: '/data/destruction/ladder.chunks.json',
    colliderId: 'prop-destruction-ladder',
    targetKey: 'propHeight',
  },
  bucketEmpty: {
    intactUrl: '/models/props/bucket_empty.gltf',
    chunksJsonUrl: '/data/destruction/bucket_empty.chunks.json',
    colliderId: 'prop-destruction-bucket-empty',
    targetKey: 'propHeight',
  },
  bucketWater: {
    intactUrl: '/models/props/bucket_water.gltf',
    chunksJsonUrl: '/data/destruction/bucket_water.chunks.json',
    colliderId: 'prop-destruction-bucket-water',
    targetKey: 'propHeight',
  },
  bucketArrows: {
    intactUrl: '/models/props/bucket_arrows.gltf',
    chunksJsonUrl: '/data/destruction/bucket_arrows.chunks.json',
    colliderId: 'prop-destruction-bucket-arrows',
    targetKey: 'propHeight',
  },
  tent: {
    intactUrl: '/models/props/tent.gltf',
    chunksJsonUrl: '/data/destruction/tent.chunks.json',
    colliderId: 'prop-destruction-tent',
    targetKey: 'propHeight',
  },
  // Batch A and B. Long crates take propHeight like crate_long_A; the piles and logs take explicit heights (see notes in scale-table.json).
  barrel: BARREL_SPEC,
  crateLongB: {
    intactUrl: '/models/props/crate_long_B.gltf',
    chunksJsonUrl: '/data/destruction/crate_long_b.chunks.json',
    colliderId: 'prop-destruction-crate-long-b',
    targetKey: 'propHeight',
  },
  crateLongC: {
    intactUrl: '/models/props/crate_long_C.gltf',
    chunksJsonUrl: '/data/destruction/crate_long_c.chunks.json',
    colliderId: 'prop-destruction-crate-long-c',
    targetKey: 'propHeight',
  },
  crateLongEmpty: {
    intactUrl: '/models/props/crate_long_empty.gltf',
    chunksJsonUrl: '/data/destruction/crate_long_empty.chunks.json',
    colliderId: 'prop-destruction-crate-long-empty',
    targetKey: 'propHeight',
  },
  // Native Y 0.0626 m; 0.443 m is the scale the shipped campfire ring uses (shipped-campfire-logs).
  campfireLogs: {
    intactUrl: '/models/nature/campfire_logs.glb',
    chunksJsonUrl: '/data/destruction/campfire_logs.chunks.json',
    colliderId: 'prop-destruction-campfire-logs',
    targetKey: 'propHeight',
    height: 0.443,
  },
  resourceLumber: {
    intactUrl: '/models/props/resource_lumber.gltf',
    chunksJsonUrl: '/data/destruction/resource_lumber.chunks.json',
    colliderId: 'prop-destruction-resource-lumber',
    targetKey: 'propHeight',
    height: 0.5,
  },
  resourceStone: {
    intactUrl: '/models/props/resource_stone.gltf',
    chunksJsonUrl: '/data/destruction/resource_stone.chunks.json',
    colliderId: 'prop-destruction-resource-stone',
    targetKey: 'propHeight',
    height: 0.6,
  },
};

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

async function loadSupportGraph(name: string): Promise<SupportGraphJson> {
  const r = await fetch(`/data/destruction/${name}.support.json`);
  if (!r.ok) throw new Error(`${name}.support.json ${r.status}`);
  return r.json() as Promise<SupportGraphJson>;
}

async function placeShatterProp(
  physics: PhysicsWorld,
  parent: THREE.Object3D,
  debris: DebrisPool,
  at: LabPoint & { rotY?: number },
  spec: ShatterPropSpec,
): Promise<ShatterBarrel> {
  const { onBreak } = spec;
  const entry = SCALE_TABLE.colliders[spec.colliderId];
  if (!entry?.destructible || !(entry.hp! > 0)) {
    throw new Error(`${spec.colliderId} missing or not destructible`);
  }

  const [intactGltf, assets] = await Promise.all([
    loadGltf(spec.intactUrl),
    loadShatterAssets(spec.chunksJsonUrl),
  ]);

  const intact = cloneGltfScene(intactGltf.scene);
  enableShadows(intact);
  placeProp(intact, {
    targetHeight: spec.height ?? CONFIG.world[spec.targetKey],
  });
  // placeProp centres the box on the origin, so turning here keeps the model centred.
  intact.rotation.y = at.rotY ?? 0;
  intact.position.x += at.x;
  intact.position.z += at.z;
  parent.add(intact);

  let tracked: TrackedCollider | null = solidify(
    physics,
    intact,
    FLAT,
    Layers.PROP,
  );

  const shatter = createShatterProp({
    debris,
    intact,
    chunkSet: assets.chunkSet,
    chunksRoot: assets.chunksRoot,
  });

  worldVisibleBounds(intact, _smashBox);
  const smash: SmashBounds = _smashBox.isEmpty()
    ? {
        minX: intact.position.x - 0.3,
        maxX: intact.position.x + 0.3,
        minY: 0,
        maxY: 1,
        minZ: intact.position.z - 0.3,
        maxZ: intact.position.z + 0.3,
      }
    : {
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

  const tune = CONFIG.destructionPilot.rock;
  const rock = new PropRock(intact, tune.barrel, (supportContact(intact)?.span ?? 0) * 0.5);
  /** Total shove since the last reset. */
  let movedX = 0;
  let movedZ = 0;

  const moveBy = (dx: number, dz: number): void => {
    movedX += dx;
    movedZ += dz;
    rock.shift(dx, dz);
    smash.minX += dx;
    smash.maxX += dx;
    smash.minZ += dz;
    smash.maxZ += dz;
    smashCenter.x += dx;
    smashCenter.z += dz;
    if (!tracked) return;
    const t = tracked.body.translation();
    tracked.body.setTranslation({ x: t.x + dx, y: t.y, z: t.z + dz }, false);
  };

  /** Shove along the blow unless a prop or character already stands there. */
  const shove = (dirX: number, dirZ: number): void => {
    if (!tracked) return;
    const { collider } = tracked;
    const dx = dirX * tune.barrelSlideM;
    const dz = dirZ * tune.barrelSlideM;
    const c = collider.translation();
    const blocked = physics.world.intersectionWithShape(
      { x: c.x + dx, y: c.y, z: c.z + dz },
      collider.rotation(),
      collider.shape,
      undefined,
      groups(Layers.PROP, Layers.PROP | Layers.PLAYER),
      collider,
    );
    if (!blocked) moveBy(dx, dz);
  };

  const maxHp = entry.hp!;
  let hp = maxHp;
  let alive = true;
  const flashMaterials = collectFlashMaterials(intact);
  if (onBreak) for (const m of flashMaterials) m.color.set(0xd8301c);
  // Wobble stays off: PropRock already tips this root, and a second rotation writer would fight it.
  const hits: HitPresentation = createHitPresentation({ root: intact, flashMaterials, wobble: false });
  const breakProfile: BreakProfile = entry.breakProfile === 'soft' ? 'soft' : 'wood';

  const barrel: ShatterBarrel = {
    team: 'neutral',
    root: intact,
    maxHp,
    breakProfile,
    flashMaterials,
    get alive() {
      return alive;
    },
    position: () => smashCenter,
    smashBounds: () => (alive ? smash : null),
    // Explosion push: the same non-lethal reaction as a hit, no damage.
    shove(dirX: number, dirZ: number) {
      if (!alive) return;
      rock.kick(dirX, dirZ);
      shove(dirX, dirZ);
    },
    takeHit(hit: MeleeHit): HitResult {
      if (hit.damage <= 0 || !alive) return NO_HIT;
      hp = Math.max(0, hp - hit.damage);
      if (hp > 0) {
        rock.kick(hit.dirX, hit.dirZ);
        shove(hit.dirX, hit.dirZ);
        hits.hit({ dirX: hit.dirX, dirZ: hit.dirZ, hp, maxHp });
        return { hit: true, killed: false };
      }
      alive = false;
      hp = 0;
      if (tracked) {
        removePropBody(physics, tracked.body);
        tracked = null;
      }
      // Squash off first: the chunks take their size from the intact root's scale.
      hits.reset();
      shatter.shatter(hit.dirX, hit.dirZ, hit.impulse);
      onBreak?.(smashCenter.x, smashCenter.z);
      return { hit: true, killed: true, propBreak: true };
    },
    update(dt) {
      rock.update(dt);
      hits.update(dt);
    },
    settleBroken() {
      if (!alive) return;
      alive = false;
      hp = 0;
      if (tracked) {
        removePropBody(physics, tracked.body);
        tracked = null;
      }
      hits.reset();
      shatter.settle();
    },
    reset() {
      shatter.reset();
      hits.reset();
      moveBy(-movedX, -movedZ);
      rock.settle();
      hp = maxHp;
      alive = true;
      intact.visible = true;
      if (!tracked) {
        tracked = addSeatedCollider(physics, intact, Layers.PROP);
      }
    },
  };

  return barrel;
}
