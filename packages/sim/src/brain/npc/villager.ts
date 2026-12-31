import type { BrainDef } from '../machine';
import { createChaseWatch, stepChaseWatch, type ChaseWatch } from '../../hostile/chase';
import { routeLanes, routeLength, type LaneBox, type LaneGraph, type LanePoint } from './lanes';
import type { NpcPoi, NpcThreat, PanicAct, SeatBook, VillagerTuning } from './types';

/**
 * Village routine, built on the enemy brain's pieces: the stuck watch from hostile/chase (side-slide round an obstacle,
 * then give the goal up), and the alert beat (a threat is noticed, the villager turns to it and holds for a moment,
 * then reacts). Job loops, lanes and panic acts are the villager's own.
 */

/** Hub activity cycle: one schedule per villager, POIs taken from the exclusive seat book. */
export type CycleState = {
  schedule: readonly string[];
  scheduleIndex: number;
  activityId: string | null;
  actKind: string;
  timer: number;
  goalX: number;
  goalZ: number;
  /** Waypoints still to walk before the goal (empty: straight to the goal). */
  path: LanePoint[];
  faceYaw: number;
  /** Stuck watch on the walk (enemy stuck tuning): side-slide, then give up the goal. */
  watch: ChaseWatch;
  /** Progress watch: the closest the walk has got to its current waypoint, and seconds without getting closer. */
  bestDist: number;
  noProgressSec: number;
};

export type VillagerCtx = {
  t: VillagerTuning;
  walkSpeed: number;
  /** Injected so checks can be deterministic. Pass Math.random in the app. */
  rand: () => number;
  owner: number;
  seats: SeatBook;
  pois: readonly NpcPoi[];
  cycle: CycleState;
  /** Lane graph for routed walks. Absent: straight walks (the strip hub). */
  lanes?: LaneGraph;
  /** Lanes not built yet: the villager waits at its spot instead of walking straight. */
  lanesPending?: boolean;
  /** Walkable box a screamer zigzags inside. Absent: no edge. */
  bounds?: LaneBox;
  /** Percepts, set by the app before each step. */
  x: number;
  z: number;
  threats: readonly NpcThreat[];
  /** Seconds spent clear of threats while cowering or hiding. */
  clearSec: number;
  /** Scares so far. Each scare picks the next panic act. */
  scares: number;
  panicAct: PanicAct;
  /** True from a scare until the villager is back on its cycle (no re-flee from the same threat). */
  panicking: boolean;
  /** True once the alert beat has ended: the threat is noticed and the villager reacts. Reset on return to travel. */
  noticed: boolean;
  /** Seconds left in the alert beat. */
  alertSec: number;
  /** Seconds since the scare (drives the zigzag and peeks). */
  panicSec: number;
  /** Intents, read by the app after each step. */
  vx: number;
  vz: number;
  faceX: number;
  faceZ: number;
};

/** The three acts a village scare picks from, in order. */
const PANIC_ACTS: readonly PanicAct[] = ['screamer', 'hider', 'homeRunner'];

export function createCycleState(
  ownerIndex: number,
  homeX: number,
  homeZ: number,
  t: VillagerTuning,
  schedule?: readonly string[],
): CycleState {
  const sched = (schedule ?? t.schedules[ownerIndex % t.schedules.length]!).slice();
  return {
    schedule: sched,
    scheduleIndex: 0,
    activityId: null,
    actKind: sched[0]!,
    timer: t.staggerBaseSec + ownerIndex * t.staggerStepSec,
    goalX: homeX,
    goalZ: homeZ,
    path: [],
    faceYaw: 0,
    watch: createChaseWatch(homeX, homeZ),
    bestDist: Infinity,
    noProgressSec: 0,
  };
}

/** Free the seat (if any) and retry soon. Used on flee, on hire, and on abandon. */
export function releaseVillagerSeat(
  cycle: CycleState,
  owner: number,
  seats: SeatBook,
  retrySec: number,
): void {
  if (cycle.activityId) seats.release(cycle.activityId, owner);
  cycle.activityId = null;
  cycle.path = [];
  cycle.watch.stuckSec = 0;
  cycle.timer = retrySec;
}

function abandon(c: VillagerCtx): void {
  releaseVillagerSeat(c.cycle, c.owner, c.seats, c.t.retrySec);
}

/**
 * Waypoints from the villager to (x, z). Straight (empty) when there are no lanes; null when the lanes exist but
 * do not reach the goal, so the caller picks another goal instead of walking through the walls.
 */
function routeTo(c: VillagerCtx, x: number, z: number): LanePoint[] | null {
  if (!c.lanes) return [];
  const r = routeLanes(c.lanes, c.x, c.z, x, z);
  return r && r.length > 0 ? r : null;
}

function pickPoi(c: VillagerCtx, kind: string): NpcPoi | null {
  const order = c.pois.filter((p) => p.kind === kind);
  if (order.length === 0) return null;
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(c.rand() * (i + 1));
    const tmp = order[i]!;
    order[i] = order[j]!;
    order[j] = tmp;
  }
  for (const poi of order) {
    if (poi.exclusive && !c.seats.tryReserve(poi.id, c.owner)) continue;
    return poi;
  }
  return null;
}

/** Sets the walk goal and its lane route, and grows the travel timeout with the route length. */
function setGoal(c: VillagerCtx, x: number, z: number, path: LanePoint[]): void {
  const cy = c.cycle;
  cy.goalX = x;
  cy.goalZ = z;
  cy.path = path;
  const len = cy.path.length > 0 ? routeLength(c.x, c.z, cy.path) : Math.hypot(x - c.x, z - c.z);
  cy.timer = c.t.travelTimeoutSec + len / Math.max(0.1, c.walkSpeed);
  cy.watch.stuckSec = 0;
  cy.bestDist = Infinity;
  cy.noProgressSec = 0;
}

function tryAssignNext(c: VillagerCtx, kind: string): void {
  const cy = c.cycle;
  if (c.lanesPending) {
    cy.timer = c.t.retrySec;
    return;
  }
  const poi = pickPoi(c, kind);
  if (poi) {
    const path = routeTo(c, poi.x, poi.z);
    if (path !== null) {
      cy.activityId = poi.id;
      cy.actKind = poi.kind;
      cy.faceYaw = poi.faceYaw;
      setGoal(c, poi.x, poi.z, path);
      return;
    }
    // Unreachable on the lanes: give the post back and let the next try pick another.
    if (poi.exclusive) c.seats.release(poi.id, c.owner);
  }
  abandon(c);
  const walks = c.pois.filter((p) => p.kind === 'walk');
  if (walks.length > 0) {
    const w = walks[Math.floor(c.rand() * walks.length)]!;
    const path = routeTo(c, w.x, w.z);
    if (path !== null) {
      setGoal(c, w.x, w.z, path);
      cy.actKind = 'walk';
    }
  }
}

function advanceSchedule(cy: CycleState): string {
  cy.scheduleIndex = (cy.scheduleIndex + 1) % Math.max(1, cy.schedule.length);
  return cy.schedule[cy.scheduleIndex]!;
}

/** Nearest threat whose reach (plus margin) covers the villager, or null. */
function dangerAt(c: VillagerCtx, margin: number): NpcThreat | null {
  for (const th of c.threats) {
    if (Math.hypot(th.x - c.x, th.z - c.z) < th.radiusM + margin) return th;
  }
  return null;
}

function nearestThreat(c: VillagerCtx): NpcThreat | null {
  let best: NpcThreat | null = null;
  let bestD = Infinity;
  for (const th of c.threats) {
    const d = Math.hypot(th.x - c.x, th.z - c.z);
    if (d < bestD) {
      bestD = d;
      best = th;
    }
  }
  return best;
}

function travelTick(c: VillagerCtx, dt: number): string | void {
  const cy = c.cycle;
  const t = c.t;
  cy.timer -= dt;
  if (cy.activityId === null && cy.timer <= 0) {
    tryAssignNext(c, cy.schedule[cy.scheduleIndex]!);
  }
  const wantMove = cy.activityId !== null;
  // The enemy's stuck watch: no progress while walking → side-slide round the obstacle, then give the goal up.
  const stuck = stepChaseWatch(cy.watch, c.x, c.z, dt, wantMove ? c.walkSpeed : 0, t.stuck);
  if (wantMove && stuck === 'home') {
    abandon(c);
    const next = advanceSchedule(cy);
    tryAssignNext(c, next === cy.actKind ? 'walk' : next);
  }

  // Waypoints inside arrive radius are done; the goal itself is judged by straight distance.
  while (cy.path.length > 0 && Math.hypot(cy.path[0]!.x - c.x, cy.path[0]!.z - c.z) <= t.arriveR) {
    cy.path.shift();
    cy.bestDist = Infinity; // a new waypoint starts a new progress count
    cy.noProgressSec = 0;
  }
  const aim = cy.path[0] ?? { x: cy.goalX, z: cy.goalZ };
  const ax = aim.x - c.x;
  const az = aim.z - c.z;
  const aimDist = Math.hypot(ax, az);
  const dx = cy.goalX - c.x;
  const dz = cy.goalZ - c.z;
  const dist = Math.hypot(dx, dz);
  c.faceX = ax;
  c.faceZ = az;
  c.vx = 0;
  c.vz = 0;
  // Progress watch: a walk that stops getting closer to its waypoint is given up, even while it side-slides.
  if (wantMove && dist > t.arriveR) {
    if (aimDist < cy.bestDist - 0.3) {
      cy.bestDist = aimDist;
      cy.noProgressSec = 0;
    } else {
      cy.noProgressSec += dt;
    }
    if (cy.noProgressSec >= t.noProgressSec) {
      cy.noProgressSec = 0;
      abandon(c);
      const next = advanceSchedule(cy);
      tryAssignNext(c, next === cy.actKind ? 'walk' : next);
      return;
    }
  }
  if (cy.activityId && (dist <= t.arriveR || cy.timer <= 0)) {
    const poi = c.pois.find((p) => p.id === cy.activityId);
    if (poi) {
      cy.path = [];
      cy.timer = poi.durationSec[0] + c.rand() * (poi.durationSec[1] - poi.durationSec[0]);
      cy.faceYaw = poi.faceYaw;
      cy.watch.stuckSec = 0;
      c.faceX = Math.sin(poi.faceYaw);
      c.faceZ = Math.cos(poi.faceYaw);
      return 'act';
    }
    abandon(c);
  } else if (stuck === 'slide' && aimDist > 1e-4) {
    // Side-slide round the obstacle, on the side the watch last chose.
    const v = c.walkSpeed * cy.watch.slideSide;
    c.vx = (-az / aimDist) * v;
    c.vz = (ax / aimDist) * v;
  } else if (aimDist > 1e-4) {
    c.vx = (ax / aimDist) * c.walkSpeed;
    c.vz = (az / aimDist) * c.walkSpeed;
  }
}

function actTick(c: VillagerCtx, dt: number): string | void {
  const cy = c.cycle;
  cy.timer -= dt;
  c.vx = 0;
  c.vz = 0;
  c.faceX = Math.sin(cy.faceYaw);
  c.faceZ = Math.cos(cy.faceYaw);
  if (cy.timer <= 0) {
    if (cy.activityId) c.seats.release(cy.activityId, c.owner);
    cy.activityId = null;
    tryAssignNext(c, advanceSchedule(cy));
    return 'travel';
  }
}

/** Notice beat: the villager turns to the threat and holds still, then reacts. A threat that leaves is not noticed. */
function alertTick(c: VillagerCtx, dt: number): string | void {
  c.vx = 0;
  c.vz = 0;
  const near = nearestThreat(c);
  if (!near || !dangerAt(c, 0)) return 'travel';
  c.faceX = near.x - c.x;
  c.faceZ = near.z - c.z;
  c.alertSec -= dt;
  if (c.alertSec <= 0) {
    c.noticed = true;
    return 'flee';
  }
}

/** Run directly away from every threat still inside its reach plus margin. Null when none is. */
function awayFromThreats(c: VillagerCtx): { x: number; z: number } | null {
  const { fleeMarginM } = c.t;
  let ax = 0;
  let az = 0;
  for (const th of c.threats) {
    let dx = c.x - th.x;
    let dz = c.z - th.z;
    let d = Math.hypot(dx, dz);
    if (d >= th.radiusM + fleeMarginM) continue;
    // Standing on the threat: any direction is away.
    if (d < 1e-4) {
      dx = 1;
      dz = 0;
      d = 1;
    }
    ax += dx / d;
    az += dz / d;
  }
  const len = Math.hypot(ax, az);
  return len < 1e-4 ? null : { x: ax / len, z: az / len };
}

/** Panic act for the next scare: plain flee in a village with no hide spots or homes (the strip hub). */
function pickPanicAct(c: VillagerCtx): PanicAct {
  if (!c.pois.some((p) => p.kind === 'hide') || !c.pois.some((p) => p.kind === 'home')) return 'plain';
  return PANIC_ACTS[(c.owner + c.scares) % PANIC_ACTS.length]!;
}

function fleeEnter(c: VillagerCtx): void {
  abandon(c);
  c.scares += 1;
  c.panicAct = pickPanicAct(c);
  c.panicking = c.panicAct !== 'plain';
  c.panicSec = 0;
}

function fleeTick(c: VillagerCtx, dt: number): string | void {
  if (c.panicAct === 'hider' || c.panicAct === 'homeRunner') return 'dash';
  const away = awayFromThreats(c);
  if (!away) return 'cower';
  const { fleeSpeed } = c.t;
  c.panicSec += dt;
  let vx = away.x;
  let vz = away.z;
  let speed = fleeSpeed;
  if (c.panicAct === 'screamer') {
    // Zigzag: the heading swings side to side, the stride is faster than the plain run.
    const swing = Math.sin(c.panicSec * Math.PI * 2 * c.t.panic.zigzagHz) * c.t.panic.zigzagRad;
    const cs = Math.cos(swing);
    const sn = Math.sin(swing);
    vx = away.x * cs - away.z * sn;
    vz = away.x * sn + away.z * cs;
    speed = c.t.panic.runSpeed;
    const b = c.bounds;
    if (b) {
      // Stay inside the village: a heading into an edge turns back.
      if ((c.x < b.x0 && vx < 0) || (c.x > b.x1 && vx > 0)) vx = -vx;
      if ((c.z < b.z0 && vz < 0) || (c.z > b.z1 && vz > 0)) vz = -vz;
    }
  }
  c.vx = vx * speed;
  c.vz = vz * speed;
  c.faceX = c.vx;
  c.faceZ = c.vz;
}

/** Dash to a free hide spot or home door (picked by act), then hide there. No free spot: plain flee. */
function dashEnter(c: VillagerCtx): void {
  const kind = c.panicAct === 'hider' ? 'hide' : 'home';
  const poi = pickPoi(c, kind);
  const cy = c.cycle;
  cy.activityId = poi?.id ?? null;
  cy.actKind = kind;
  if (poi) setGoal(c, poi.x, poi.z, routeTo(c, poi.x, poi.z) ?? []);
}

function dashTick(c: VillagerCtx, dt: number): string | void {
  const cy = c.cycle;
  if (cy.activityId === null) {
    c.panicAct = 'plain';
    return 'flee';
  }
  c.panicSec += dt;
  while (cy.path.length > 0 && Math.hypot(cy.path[0]!.x - c.x, cy.path[0]!.z - c.z) <= c.t.arriveR) cy.path.shift();
  const aim = cy.path[0] ?? { x: cy.goalX, z: cy.goalZ };
  const ax = aim.x - c.x;
  const az = aim.z - c.z;
  const d = Math.hypot(ax, az);
  c.faceX = ax;
  c.faceZ = az;
  if (Math.hypot(cy.goalX - c.x, cy.goalZ - c.z) <= c.t.arriveR) {
    cy.path = [];
    cy.watch.stuckSec = 0;
    return 'hide';
  }
  c.vx = d > 1e-4 ? (ax / d) * c.t.panic.runSpeed : 0;
  c.vz = d > 1e-4 ? (az / d) * c.t.panic.runSpeed : 0;
}

/** Crouched at the spot: peeks at the nearest threat now and then, and stays until the threats are clear. */
function hideTick(c: VillagerCtx, dt: number): string | void {
  c.vx = 0;
  c.vz = 0;
  c.panicSec += dt;
  const near = dangerAt(c, c.t.fleeMarginM);
  if (near) {
    c.clearSec = 0;
  } else {
    c.clearSec += dt;
    if (c.clearSec >= c.t.cowerClearSec) {
      abandon(c); // free the hide spot or door before walking the cycle again
      return 'travel';
    }
  }
  const threat = nearestThreat(c);
  const { peekEverySec, peekSec } = c.t.panic;
  const peeking = threat !== null && c.panicSec % peekEverySec < peekSec;
  if (peeking && threat) {
    c.faceX = threat.x - c.x;
    c.faceZ = threat.z - c.z;
  } else {
    c.faceX = Math.sin(c.cycle.faceYaw);
    c.faceZ = Math.cos(c.cycle.faceYaw);
  }
}

function cowerTick(c: VillagerCtx, dt: number): string | void {
  c.vx = 0;
  c.vz = 0;
  const near = dangerAt(c, c.t.fleeMarginM);
  if (near) {
    c.clearSec = 0;
    c.faceX = near.x - c.x;
    c.faceZ = near.z - c.z;
    return;
  }
  c.clearSec += dt;
  if (c.clearSec >= c.t.cowerClearSec) return 'travel';
}

/**
 * Villager (ambient and hireable): the village cycle as travel / act. A threat inside its reach is first noticed
 * (alert: turn and hold), then starts a scare: a plain flee in the strip hub; in the castle village one of three
 * comic acts (screamer, hider, home-runner). Panic acts run until the threats are clear, then back to the cycle.
 */
export const VILLAGER_BRAIN: BrainDef<VillagerCtx> = {
  initial: 'travel',
  interrupt: (c) => {
    if (c.panicking) return null;
    if (!dangerAt(c, 0)) return null;
    return c.noticed ? 'flee' : 'alert';
  },
  states: {
    travel: {
      enter: (c) => {
        c.panicking = false;
        c.noticed = false;
      },
      tick: travelTick,
    },
    act: { tick: actTick },
    alert: {
      enter: (c) => {
        c.alertSec = c.t.alertLingerSec;
      },
      tick: alertTick,
    },
    flee: { enter: fleeEnter, tick: fleeTick },
    dash: { enter: dashEnter, tick: dashTick },
    hide: { tick: hideTick },
    cower: {
      enter: (c) => {
        c.clearSec = 0;
      },
      tick: cowerTick,
    },
  },
};
