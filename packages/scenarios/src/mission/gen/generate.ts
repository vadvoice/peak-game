// Generates a MapSpec from a template and a seed. Same template and seed give the same JSON.
// Pure: no three.js, no Rapier, no apps/* imports.
import type {
  GarrisonUnit,
  MapSpec,
  MissionTemplate,
  PlacedObject,
  PoiAnchor,
  PoiKind,
  PoiLayout,
  PoiPlacement,
  PoiSlot,
  Region,
  RiverSpec,
  Rng,
  Vec2,
} from '../types';
import { POI_MODULES, REGIONS, TEMPLATES } from '../registry';
import { between, mm, pick, pickInt, rngFor, shuffle, xAtZ } from '../math';
import {
  LAYOUT,
  MAP_MAX_Z_M,
  NEAR_BREAK_KINDS,
  MAP_MIN_Z_M,
  MAX_ATTEMPTS,
  MAX_RIVER_TRIES,
  RIVER_CROSS_GATE_M,
  ROAD_HALF_WIDTH_M,
} from './constants';
import { validateMapSpec, type RuleId } from './validate';
import { fordPosts } from '../pois/ford';

/** A template with no fort ends its road at the ford: the crossing is drawn in this z band (its gate). */
const FORD_GATE_ZM = [50, 70] as const;
/** Side points of a fort-less template stay this far short of the ford gate. */
const FORD_SIDE_GATE_M = 6;

const isNear = (kind: PoiKind) => (NEAR_BREAK_KINDS as readonly PoiKind[]).includes(kind);

/** Rules a river candidate must pass (checked against the already placed layout). */
const RIVER_RULES: RuleId[] = ['river-crossing', 'ford-per-crossing', 'river-clear-of-pois', 'river-edge-to-edge', 'river-corridor'];

/**
 * Builds a valid MapSpec. A sub-seed that fails a rule is logged through `onReject` (the failing rules)
 * and the next sub-seed is tried.
 */
export function generateMapSpec(
  templateId: string,
  seed: number,
  onReject: (message: string) => void = () => {},
): MapSpec {
  const template = TEMPLATES[templateId];
  if (!template) throw new Error(`generateMapSpec: unknown template "${templateId}"`);
  const s = seed >>> 0;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const spec = buildSpec(template, s, rngFor(s, attempt));
    if (!spec) {
      onReject(`generateMapSpec ${templateId} seed ${s} attempt ${attempt}: river cannot clear the layout`);
      continue;
    }
    const failures = validateMapSpec(spec);
    if (failures.length === 0) return spec;
    const rules = failures.map((f) => `${f.rule} (${f.detail})`).join('; ');
    onReject(`generateMapSpec ${templateId} seed ${s} attempt ${attempt}: ${rules}`);
  }
  throw new Error(`generateMapSpec: no valid map for ${templateId} seed ${s}`);
}

/** Null when a drawn river cannot clear the layout: the sub-seed is rejected, not left without its river. */
function buildSpec(t: MissionTemplate, seed: number, rng: Rng): MapSpec | null {
  // A template with a fort ends its road at the fort's gate. Without one, the ford is the gate (and is required).
  const hasFort = t.required.includes('fort');
  if (!hasFort && !t.required.includes('ford')) throw new Error(`template ${t.id}: needs a fort or a ford to end the road`);
  const region = REGIONS[pick(rng, t.regionPool)];
  const lightPreset = pick(rng, region.lightPresets);
  const start: Vec2 = { x: 0, z: 0 };

  // Fort first: its gate ends the road. Without a fort, the gate is drawn here and the river is cut across it below.
  const placements: PoiPlacement[] = [];
  const layouts: PoiLayout[] = [];
  let fortLayout: PoiLayout | null = null;
  let gate: Vec2;
  if (hasFort) {
    const fortAnchor: PoiAnchor = { id: 'fort', x: 0, z: between(rng, LAYOUT.fortZM[0], LAYOUT.fortZM[1]), rotY: 0 };
    fortLayout = build('fort', rng, fortAnchor);
    const gateSlot = fortLayout.slots.find((s) => s.id === 'gate');
    if (!gateSlot) throw new Error('fort layout has no gate slot');
    gate = { x: gateSlot.x, z: gateSlot.z };
    placements.push(placement('fort', fortAnchor, fortLayout));
    layouts.push(fortLayout);
  } else {
    gate = { x: 0, z: between(rng, FORD_GATE_ZM[0], FORD_GATE_ZM[1]) };
  }

  // Road: start to gate, with an optional bend at mid-road.
  const bend = rng() < region.bendChance;
  const bendX = pick(rng, LAYOUT.bendSign) * between(rng, region.bendOffsetM[0], region.bendOffsetM[1]);
  const road: Vec2[] = bend ? [start, { x: bendX, z: mm(gate.z / 2) }, gate] : [start, gate];

  // Side points of interest: the first on a random side, later ones on the opposite side. Each point is offset
  // from the road at its own z (the bend moves the road), and the points on one side take separate z bands
  // of the side span, so two points on a side never stack.
  const mainSide = rng() < 0.5 ? -1 : 1;
  const sideKinds: PoiKind[] = [
    ...t.required.filter((k) => k !== 'fort' && k !== 'ford'),
    ...drawOptional(t, rng),
  ];
  const sideOf = (i: number) => (i % 2 === 0 ? mainSide : -mainSide);
  // Near kinds (breakables the mission relies on) take their own band inside the chaos radius; the rest share the far band.
  const zOf = new Map<number, number>();
  for (const side of [mainSide, -mainSide]) {
    for (const near of [true, false]) {
      const idx = sideKinds.map((_, i) => i).filter((i) => sideOf(i) === side && isNear(sideKinds[i]) === near);
      const m = idx.length;
      const [zLo, zRange] = near ? LAYOUT.nearZM : LAYOUT.sideZM;
      const zHi = hasFort ? zRange : Math.min(zRange, gate.z - FORD_SIDE_GATE_M);
      const bands = shuffle(rng, idx.map((_, j) => j));
      idx.forEach((i, j) => {
        const span = zHi - zLo;
        const lo = zLo + (span * bands[j]) / m;
        const hi = zLo + (span * (bands[j] + 1)) / m;
        zOf.set(i, between(rng, lo + LAYOUT.sideBandMarginM, hi - LAYOUT.sideBandMarginM));
      });
    }
  }
  sideKinds.forEach((kind, i) => {
    const side = sideOf(i);
    const z = zOf.get(i) ?? 0;
    const anchor: PoiAnchor = {
      id: i === 0 ? kind : `${kind}.${i}`,
      x: mm(xAtZ(road, z) + side * between(rng, LAYOUT.sideOffsetM[0], LAYOUT.sideOffsetM[1])),
      z,
      rotY: 0,
    };
    const layout = build(kind, rng, anchor);
    placements.push(placement(kind, anchor, layout));
    layouts.push(layout);
  });

  // Garrison (with a fort): a random subset of the fort's posts, each with an archetype from the template.
  // Without a fort, it is drawn from the ford's posts once the river is placed.
  const objects: PlacedObject[] = layouts.flatMap((l) => l.objects);
  const base: MapSpec = {
    version: 1,
    seed,
    templateId: t.id,
    regionId: region.id,
    lightPreset,
    start,
    road: { points: road, halfWidthM: ROAD_HALF_WIDTH_M },
    river: null,
    pois: placements,
    objects,
    garrison: fortLayout ? garrisonFrom(fortLayout.slots, t, rng) : [],
    objective: { kind: t.objective, gate },
  };

  // River and ford last: the river is drawn around the placed layout, and its crossing is the ford POI.
  // A template with no fort always has its river (its ford is required), so the river chance is not drawn.
  const riverDrawn = hasFort ? rng() < region.riverChance : true;
  if (!riverDrawn) return base;
  const drawn = riverFor(region, rng, base);
  if (!drawn) return null;
  const garrison = fortLayout ? base.garrison : garrisonFrom(drawn.ford.slots, t, rng);
  return { ...base, river: drawn.river, pois: [...placements, drawn.ford], garrison };
}

/** A random subset of the holder's post slots (at most the garrison count), each with an archetype from the template. */
function garrisonFrom(slots: PoiSlot[], t: MissionTemplate, rng: Rng): GarrisonUnit[] {
  const posts = slots.filter((s) => s.role === 'post');
  const count = Math.min(pickInt(rng, t.threat.garrison[0], t.threat.garrison[1]), posts.length);
  return shuffle(rng, posts)
    .slice(0, count)
    .map((p) => ({ x: p.x, z: p.z, archetype: pick(rng, t.threat.archetypes), homePostId: p.id }));
}

function build(kind: PoiKind, rng: Rng, anchor: PoiAnchor): PoiLayout {
  const mod = POI_MODULES[kind];
  if (!mod.implemented) throw new Error(`point of interest ${kind} is not implemented`);
  return mod.build(rng, anchor);
}

function placement(kind: PoiKind, anchor: PoiAnchor, layout: PoiLayout): PoiPlacement {
  return {
    id: anchor.id,
    kind,
    x: anchor.x,
    z: anchor.z,
    rotY: 0,
    footprint: layout.footprint,
    slots: layout.slots,
  };
}

/** Draws optional points by weight, skipping any not yet implemented. No duplicates. */
function drawOptional(t: MissionTemplate, rng: Rng): PoiKind[] {
  const count = pickInt(rng, t.optionalCount[0], t.optionalCount[1]);
  let pool = t.optional.filter((o) => POI_MODULES[o.kind].implemented);
  const picked: PoiKind[] = [];
  for (let i = 0; i < count && pool.length > 0; i++) {
    const total = pool.reduce((sum, o) => sum + o.weight, 0);
    let r = rng() * total;
    const chosen = pool.find((o) => (r -= o.weight) < 0) ?? pool[pool.length - 1];
    picked.push(chosen.kind);
    pool = pool.filter((o) => o !== chosen);
  }
  return picked;
}

/**
 * A river that crosses the road once. The bank runs from the south edge to a crossing on the road, bends to
 * the far side and runs north to the north edge. Its z always rises, so the builder can read it as x(z).
 * Candidates are drawn from the seed until one clears the placed layout; none clearing rejects the sub-seed.
 */
function riverFor(region: Region, rng: Rng, base: MapSpec): { river: RiverSpec; ford: PoiPlacement } | null {
  // Without a fort the crossing is the gate itself, so the river is cut at the gate's z and the ford holds the garrison.
  const fordless = !base.pois.some((p) => p.kind === 'fort');
  const lo = LAYOUT.riverCrossMinZM;
  const hi = base.objective.gate.z - RIVER_CROSS_GATE_M;
  if (!fordless && hi <= lo) return null;
  for (let tries = 0; tries < MAX_RIVER_TRIES; tries++) {
    const z = fordless ? base.objective.gate.z : between(rng, lo, hi);
    const at: Vec2 = { x: fordless ? base.objective.gate.x : mm(xAtZ(base.road.points, z)), z };
    const side = rng() < 0.5 ? -1 : 1;
    const x = between(rng, region.riverXM[0], region.riverXM[1]);
    // Two straight north legs at the map's sides, joined by a short diagonal across the road at the crossing.
    // The diagonal is the only part that can meet the layout, so the legs do not sweep across the side points.
    const dz = LAYOUT.riverBendDzM;
    const river: RiverSpec = {
      centreline: [
        { x: mm(at.x - side * x), z: MAP_MIN_Z_M },
        { x: mm(at.x - side * x), z: mm(z - dz) },
        { x: mm(at.x + side * x), z: mm(z + dz) },
        { x: mm(at.x + side * x), z: MAP_MAX_Z_M },
      ],
      halfWidthM: region.riverHalfWidthM,
      depthM: region.riverDepthM,
    };
    const fordAnchor: PoiAnchor = { id: 'ford', x: at.x, z: at.z, rotY: 0 };
    const fordPoi = placement('ford', fordAnchor, build('ford', rng, fordAnchor));
    const ford = fordless ? { ...fordPoi, slots: [...fordPoi.slots, ...fordPosts(fordAnchor)] } : fordPoi;
    const failures = validateMapSpec({ ...base, river, pois: [...base.pois, ford] });
    if (failures.every((f) => !RIVER_RULES.includes(f.rule))) return { river, ford };
  }
  return null;
}

