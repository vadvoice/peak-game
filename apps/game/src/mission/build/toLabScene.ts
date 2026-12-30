// Turns a MapSpec into the lab's LabSceneConfig, so `bootLab` can run a generated mission.
// Step 3a: the ground stays flat (the lab's plane); terrain follows in step 3b.
import type { HostileDutyPoi, HostileSpawn } from '@peak/game-config';
import type {
  LabPoint,
  LabSceneConfig,
  LabScenery,
  LabShatterProp,
  LabShatterPropKind,
  LabTopple,
} from '@peak/scenarios';
import type { MapSpec, ObjectKind } from '@peak/scenarios';

/** Lab points (breakables, hostiles, hero, topples) keep this distance from each other. */
export const LAB_POINT_MIN_M = 3;
/** Flat ground margin beyond the furthest point. */
const GROUND_MARGIN_M = 15;
/** Garrison posts hold this long before they move on. */
const POST_DURATION_SEC = [4, 8] as const;
/** Lab hero heading: 0 points down +z, the road's way. */
const HERO_YAW = 0;

type LayoutKey = 'oaks' | 'barrels' | 'kegs' | 'houses' | 'towers' | 'walls' | 'wells' | 'markets';
type ObjectTarget = { layout: LayoutKey } | { shatter: LabShatterPropKind } | { scenery: LabScenery['kind'] };

/**
 * Every generator object kind maps to one lab key. Typed as a full Record, so a new ObjectKind
 * without a row is a compile error. Hexagon pieces are not in ObjectKind yet (see the step 3a report).
 */
export const OBJECT_TARGET: Record<ObjectKind, ObjectTarget> = {
  barrel: { layout: 'barrels' },
  barrelApples: { shatter: 'barrelApples' },
  keg: { layout: 'kegs' },
  crate: { shatter: 'crate' },
  stool: { shatter: 'stool' },
  wagon: { shatter: 'wagon' },
  house: { layout: 'houses' },
  wall: { layout: 'walls' },
  well: { layout: 'wells' },
  market: { layout: 'markets' },
  watchtower: { layout: 'towers' },
  oak: { layout: 'oaks' },
  tent: { shatter: 'tent' },
  sack: { shatter: 'sack' },
  wheelbarrow: { shatter: 'wheelbarrow' },
  stall: { shatter: 'stall' },
  campfire: { scenery: 'campfire' },
  rock: { scenery: 'rock' },
};

export function toLabScene(spec: MapSpec): LabSceneConfig {
  // The garrison holds the fort, or the ford when the template has no fort (the ford's posts).
  const holder = spec.pois.find((p) => p.kind === 'fort') ?? spec.pois.find((p) => p.kind === 'ford');
  if (!holder) throw new Error(`toLabScene: ${spec.templateId} seed ${spec.seed} has no fort or ford`);
  const fort = spec.pois.find((p) => p.kind === 'fort');

  const layout: Record<LayoutKey, LabPoint[]> = {
    oaks: [],
    barrels: [],
    kegs: [],
    houses: [],
    towers: [],
    walls: [],
    wells: [],
    markets: [],
  };
  // Forest trees are breakable lab oaks (fell-tree physics), not static solids.
  for (const layer of spec.features ?? []) {
    for (const p of layer.pieces) if (p.piece.startsWith('tree_')) layout.oaks.push({ x: p.x, z: p.z });
  }
  const shatterProps: LabShatterProp[] = [];
  const scenery: LabScenery[] = [];
  for (const o of spec.objects) {
    const target = OBJECT_TARGET[o.kind];
    if ('shatter' in target) shatterProps.push({ kind: target.shatter, x: o.x, z: o.z, rotY: o.rotY });
    else if ('scenery' in target) scenery.push({ kind: target.scenery, x: o.x, z: o.z, rotY: o.rotY });
    else layout[target.layout].push({ x: o.x, z: o.z, rotY: o.rotY });
  }

  // Palisade: the lab's fence run is north-south with no rotation, so one run stands on each side wall.
  const fences: LabPoint[] = fort
    ? [
        { x: fort.x - fort.footprint.halfXM, z: fort.z },
        { x: fort.x + fort.footprint.halfXM, z: fort.z },
      ]
    : [];
  // The gate sits on the south face: the lab's topple with rotY 0 runs north-south, so turn it east-west.
  const topples: LabTopple[] = [{ kind: 'gate', x: spec.objective.gate.x, z: spec.objective.gate.z, rotY: Math.PI / 2 }];

  // Garrison posts: every post slot of the holder, so each unit's homePostId resolves.
  const posts: HostileDutyPoi[] = holder.slots
    .filter((s) => s.role === 'post')
    .map((s) => ({ id: s.id, kind: 'post', x: s.x, z: s.z, faceYaw: Math.PI, durationSec: POST_DURATION_SEC }));
  const hostiles: HostileSpawn[] = spec.garrison.map((g) => ({
    x: g.x,
    z: g.z,
    archetype: g.archetype,
    duty: 'post',
    schedule: ['post'],
    homePostId: g.homePostId,
    posts,
  }));

  const scene: LabSceneConfig = {
    chromeTitle: `Mission ${spec.templateId} — seed ${spec.seed}`,
    groundHalfExtentM: groundHalfExtent(spec),
    hero: { x: spec.start.x, z: spec.start.z, yaw: HERO_YAW },
    oaks: layout.oaks,
    barrels: layout.barrels,
    kegs: layout.kegs,
    shatterProps,
    walls: layout.walls,
    houses: layout.houses,
    towers: layout.towers,
    topples,
    fences,
    wells: layout.wells,
    markets: layout.markets,
    scenery,
    dummies: [],
    hostiles,
    hostilesAggroOnSpawn: false,
  };
  assertSpacing(scene);
  return scene;
}

function groundHalfExtent(spec: MapSpec): number {
  const reach = [spec.start, spec.objective.gate, ...spec.objects, ...spec.garrison, ...spec.pois];
  return Math.ceil(Math.max(...reach.map((p) => Math.max(Math.abs(p.x), Math.abs(p.z)))) + GROUND_MARGIN_M);
}

/** Throws when two lab points sit closer than LAB_POINT_MIN_M. */
export function assertSpacing(scene: LabSceneConfig): void {
  const pts: { label: string; x: number; z: number }[] = [
    { label: 'hero', x: scene.hero.x, z: scene.hero.z },
    ...scene.oaks.map((p) => ({ label: 'oak', ...p })),
    ...scene.barrels.map((p) => ({ label: 'barrel', ...p })),
    ...scene.kegs.map((p) => ({ label: 'keg', ...p })),
    ...scene.shatterProps.map((p) => ({ label: p.kind, ...p })),
    ...(scene.scenery ?? []).map((p) => ({ label: p.kind, ...p })),
    ...scene.houses.map((p) => ({ label: 'house', ...p })),
    ...scene.towers.map((p) => ({ label: 'watchtower', ...p })),
    ...scene.walls.map((p) => ({ label: 'wall', ...p })),
    ...(scene.wells ?? []).map((p) => ({ label: 'well', ...p })),
    ...(scene.markets ?? []).map((p) => ({ label: 'market', ...p })),
    ...(scene.topples ?? []).map((p) => ({ label: `topple ${p.kind}`, ...p })),
    ...(scene.fences ?? []).map((p) => ({ label: 'fence', ...p })),
    ...scene.hostiles.map((p) => ({ label: `hostile ${p.homePostId ?? ''}`, ...p })),
  ];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const d = Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z);
      if (d < LAB_POINT_MIN_M) {
        throw new Error(
          `toLabScene: ${pts[i].label} at (${pts[i].x}, ${pts[i].z}) is ${d.toFixed(2)} m from ${pts[j].label} at (${pts[j].x}, ${pts[j].z})`,
        );
      }
    }
  }
}
