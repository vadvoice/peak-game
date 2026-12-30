// Rules a MapSpec must pass before the builder sees it. Pure: no three.js, no Rapier, no apps/* imports.
import { CONFIG, MISSION_GATE } from '@peak/game-config';
import type { MapSpec, PlacedObject, PoiPlacement, PoiSlot, Vec2 } from '../types';
import {
  dist,
  distPointPolyline,
  distPolylineRect,
  nearestSegmentDir,
  polylineCrossings,
} from '../math';
import {
  CORRIDOR_MARGIN_M,
  MAP_MAX_Z_M,
  MAP_MIN_Z_M,
  OBJECT_MIN_SPACING_M,
  POI_MAX_ROAD_DIST_M,
  POINT_SPACING_M,
  RIVER_CROSS_GATE_M,
  RIVER_CROSS_START_M,
  BREAK_NEAR_M,
  GATE_CLEAR_M,
  NEAR_BREAK_KINDS,
  START_GARRISON_CLEAR_M,
} from './constants';

export type RuleId =
  | 'gate-on-road'
  | 'road-corridor'
  | 'river-corridor'
  | 'object-spacing'
  | 'garrison-in-fort'
  | 'poi-road-band'
  | 'garrison-clear-of-start'
  | 'river-crossing'
  | 'ford-per-crossing'
  | 'river-clear-of-pois'
  | 'river-edge-to-edge'
  | 'point-spacing'
  | 'relied-breakable-near'
  | 'gate-clear'
  | 'gate-opening';

export type Failure = { rule: RuleId; detail: string };

const EPS = 1e-6;
/** A ford is matched to a crossing within this distance (mm rounding in the spec). */
const FORD_TOL_M = 0.05;
const at = (p: Vec2) => `(${p.x}, ${p.z})`;

/** Objects (any kind, scenery included) that stand within GATE_CLEAR_M of the objective gate. Empty when the gate is open. */
export function gateBlockers(spec: MapSpec): PlacedObject[] {
  return spec.objects.filter((o) => dist(o, spec.objective.gate) < GATE_CLEAR_M);
}

/** Returns every failed rule; an empty array means the spec is valid. */
export function validateMapSpec(spec: MapSpec): Failure[] {
  const out: Failure[] = [];
  const fail = (rule: RuleId, detail: string) => out.push({ rule, detail });
  const pts = spec.road.points;
  const gate = spec.objective.gate;
  const fort: PoiPlacement | undefined = spec.pois.find((p) => p.kind === 'fort');
  // The gate holder: the fort, or the ford when the template has no fort. It also holds the garrison posts.
  const holder: PoiPlacement | undefined = fort ?? spec.pois.find((p) => p.kind === 'ford');
  if (!holder) return [{ rule: 'gate-on-road', detail: 'no fort or ford placed' }];

  // Gate: the road runs from the start to the gate, and the objective gate is the holder's gate slot
  // (the fort gate, or the ford crossing).
  const gateSlot = holder.slots.find((s) => s.role === 'gate' || s.role === 'ford');
  if (dist(pts[0], spec.start) > EPS || dist(pts[pts.length - 1], gate) > EPS) {
    fail('gate-on-road', 'road does not run from start to gate');
  }
  if (!gateSlot || dist(gateSlot, gate) > EPS) fail('gate-on-road', 'objective gate is not the gate slot');
  // The gate is an open approach: inside the holder's footprint, and no object stands on or beside it.
  // The gate sits on the south face; millimetre rounding of the placed fort centre gets a 1 mm tolerance.
  if (Math.abs(gate.x - holder.x) > holder.footprint.halfXM + 1e-3 || Math.abs(gate.z - holder.z) > holder.footprint.halfZM + 1e-3) {
    fail('gate-clear', 'gate is outside the gate yard');
  }
  for (const o of gateBlockers(spec)) fail('gate-clear', `${o.kind} at ${at(o)} blocks the gate`);
  // The gate's door cut must pass the hero's capsule (diameter) plus a margin. Config-level: the same answer for every seed.
  const { openingM, heroMarginM } = MISSION_GATE;
  const heroWidthM = 2 * CONFIG.player.capsuleRadius;
  if (openingM < heroWidthM + heroMarginM) {
    fail('gate-opening', `gate opening ${openingM} m is under the hero width ${heroWidthM} m plus ${heroMarginM} m`);
  }

  // Corridors: nothing on the road, nothing in the river.
  const roadClear = spec.road.halfWidthM + CORRIDOR_MARGIN_M;
  for (const o of spec.objects) {
    const d = distPointPolyline(o, pts);
    if (d < roadClear) fail('road-corridor', `${o.kind} at ${at(o)} is ${d.toFixed(2)} m from the road`);
  }
  if (spec.river) {
    const riverClear = spec.river.halfWidthM + CORRIDOR_MARGIN_M;
    for (const o of spec.objects) {
      const d = distPointPolyline(o, spec.river.centreline);
      if (d < riverClear) fail('river-corridor', `${o.kind} at ${at(o)} is ${d.toFixed(2)} m from the river`);
    }
  }

  // Spacing: centres of any two objects at least 2 m apart.
  const objs: readonly PlacedObject[] = spec.objects;
  for (let i = 0; i < objs.length; i++) {
    for (let j = i + 1; j < objs.length; j++) {
      const d = dist(objs[i], objs[j]);
      if (d < OBJECT_MIN_SPACING_M) {
        fail('object-spacing', `${objs[i].kind} and ${objs[j].kind} are ${d.toFixed(2)} m apart`);
      }
    }
  }

  // Point spacing: objects, POI slots and garrison posts keep POINT_SPACING_M from every other point.
  // A POI's own well and houses stand on their slots, so those pairs are the same point, not a clash.
  const points: { label: string; p: Vec2; obj?: PlacedObject; slot?: PoiSlot }[] = [
    ...spec.objects.map((o) => ({ label: o.kind, p: o, obj: o })),
    ...spec.pois.flatMap((poi) => poi.slots.map((s) => ({ label: `${poi.kind} ${s.id}`, p: s, slot: s }))),
  ];
  const ownSlot = (a: (typeof points)[number], b: (typeof points)[number]) => {
    const obj = a.obj ?? b.obj;
    const slot = a.slot ?? b.slot;
    return !!obj && !!slot && ((obj.kind === 'well' && slot.role === 'well') || (obj.kind === 'house' && slot.role === 'lot'));
  };
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const a = points[i];
      const b = points[j];
      const d = dist(a.p, b.p);
      if (d < POINT_SPACING_M && !ownSlot(a, b)) {
        fail('point-spacing', `${a.label} and ${b.label} are ${d.toFixed(2)} m apart`);
      }
    }
  }

  // Relied-on breakables: the khutir's and the camp's breakables (not scenery) stand within the chaos radius of
  // the start, so their breaks throw chunks, not only chips. The fort is exempt: its gate is >= 80 m out and its
  // garrison is hostiles, which take no chaos. A point belongs to a POI when it lies inside that POI's footprint.
  for (const o of spec.objects) {
    if (o.kind === 'campfire' || o.kind === 'rock') continue;
    const owner = spec.pois.find(
      (p) => (NEAR_BREAK_KINDS as readonly string[]).includes(p.kind) &&
        Math.abs(o.x - p.x) <= p.footprint.halfXM && Math.abs(o.z - p.z) <= p.footprint.halfZM,
    );
    if (owner && dist(o, spec.start) > BREAK_NEAR_M) {
      fail('relied-breakable-near', `${o.kind} of the ${owner.kind} at ${at(o)} is ${dist(o, spec.start).toFixed(2)} m from the start (max ${BREAK_NEAR_M})`);
    }
  }

  // Garrison: every unit inside the holder's footprint (inset), on a real post.
  const { halfXM, halfZM, insetM } = holder.footprint;
  for (const g of spec.garrison) {
    const inside = Math.abs(g.x - holder.x) <= halfXM - insetM && Math.abs(g.z - holder.z) <= halfZM - insetM;
    if (!inside) fail('garrison-in-fort', `${g.homePostId} unit at ${at(g)} is outside the ${holder.kind}`);
    if (!holder.slots.some((s) => s.id === g.homePostId)) {
      fail('garrison-in-fort', `${g.homePostId} is not a ${holder.kind} post`);
    }
    if (dist(g, spec.start) < START_GARRISON_CLEAR_M) {
      fail('garrison-clear-of-start', `unit at ${at(g)} is within ${START_GARRISON_CLEAR_M} m of the start`);
    }
  }

  // Side points of interest: off the road, but within reach of it. A ford sits on the road.
  for (const p of spec.pois) {
    if (p.kind === 'fort' || p.kind === 'ford') continue;
    const d = distPointPolyline(p, pts);
    const minD = spec.road.halfWidthM + CORRIDOR_MARGIN_M + Math.max(p.footprint.halfXM, p.footprint.halfZM);
    if (d < minD || d > POI_MAX_ROAD_DIST_M) {
      fail('poi-road-band', `${p.kind} at ${at(p)} is ${d.toFixed(2)} m from the road (band ${minD.toFixed(2)}..${POI_MAX_ROAD_DIST_M})`);
    }
  }

  // River crossing: the river meets the road inside the map, between the start and the gate.
  const fords = spec.pois.filter((p) => p.kind === 'ford');
  const crossings = spec.river ? polylineCrossings(pts, spec.river.centreline) : [];
  if (spec.river) {
    if (crossings.length === 0) fail('river-crossing', 'river does not cross the road');
    for (const c of crossings) {
      // With a fort the crossing is kept short of the gate; without one the crossing is the gate.
      if (c.z < spec.start.z || (fort && c.z > gate.z)) fail('river-crossing', `crossing at ${at(c)} is beyond the start or the gate`);
      if (dist(c, spec.start) < RIVER_CROSS_START_M) fail('river-crossing', `crossing at ${at(c)} is within ${RIVER_CROSS_START_M} m of the start`);
      if (fort && dist(c, gate) < RIVER_CROSS_GATE_M) fail('river-crossing', `crossing at ${at(c)} is within ${RIVER_CROSS_GATE_M} m of the gate`);
    }
  }

  // Fords: exactly one ford per crossing, at it, wider than the bed along the road, and clear of objects
  // and other points of interest so the road can be walked over it.
  if (fords.length !== crossings.length) fail('ford-per-crossing', `${fords.length} fords for ${crossings.length} crossings`);
  for (const c of crossings) {
    const here = fords.filter((f) => dist(f, c) < FORD_TOL_M);
    if (here.length !== 1) fail('ford-per-crossing', `crossing at ${at(c)} has ${here.length} fords`);
  }
  for (const f of fords) {
    if (!spec.river) break;
    const dir = nearestSegmentDir(pts, f);
    const fx = f.footprint.halfXM;
    const fz = f.footprint.halfZM;
    const along = fx * Math.abs(dir.x) + fz * Math.abs(dir.z);
    if (along <= spec.river.halfWidthM) {
      fail('ford-per-crossing', `ford at ${at(f)} spans ${along.toFixed(2)} m along the road, not more than the bed half-width ${spec.river.halfWidthM}`);
    }
    const inside = (p: Vec2) => Math.abs(p.x - f.x) <= fx && Math.abs(p.z - f.z) <= fz;
    for (const o of spec.objects) {
      if (inside(o)) fail('ford-per-crossing', `${o.kind} at ${at(o)} stands in the ford`);
    }
    for (const p of spec.pois) {
      if (p === f) continue;
      const overlap =
        Math.abs(p.x - f.x) < p.footprint.halfXM + fx && Math.abs(p.z - f.z) < p.footprint.halfZM + fz;
      if (overlap) fail('ford-per-crossing', `${p.kind} footprint overlaps the ford at ${at(f)}`);
    }
  }

  // River clear of points of interest and of the start; river edge to edge and z always rising.
  if (spec.river) {
    const hw = spec.river.halfWidthM;
    const c = spec.river.centreline;
    for (const p of spec.pois) {
      if (p.kind === 'ford') continue;
      const d = distPolylineRect(c, p.x, p.z, p.footprint.halfXM, p.footprint.halfZM);
      // Banks sit 1.5 half-widths out and the flat stamp ring reaches past them; keep a footprint
      // clear of both so the bed stays carved below its banks.
      if (d < hw * 2) fail('river-clear-of-pois', `${p.kind} footprint is ${d.toFixed(2)} m from the river (need ${hw * 2} m)`);
    }
    const dStart = distPointPolyline(spec.start, c);
    if (dStart < START_GARRISON_CLEAR_M) {
      fail('river-clear-of-pois', `river centreline is ${dStart.toFixed(2)} m from the start`);
    }
    if (c[0].z > MAP_MIN_Z_M || c[c.length - 1].z < MAP_MAX_Z_M) {
      fail('river-edge-to-edge', `river runs z ${c[0].z}..${c[c.length - 1].z}, map is ${MAP_MIN_Z_M}..${MAP_MAX_Z_M}`);
    }
    for (let i = 0; i + 1 < c.length; i++) {
      if (!(c[i + 1].z > c[i].z)) fail('river-edge-to-edge', `river z does not rise from ${at(c[i])} to ${at(c[i + 1])}`);
    }
  }

  return out;
}
