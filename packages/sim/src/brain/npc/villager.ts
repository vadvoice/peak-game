import type { BrainDef } from '../machine';
import type { NpcPoi, NpcThreat, SeatBook, VillagerTuning } from './types';

/** Hub activity cycle: one schedule per villager, POIs taken from the exclusive seat book. */
export type CycleState = {
  schedule: readonly string[];
  scheduleIndex: number;
  activityId: string | null;
  actKind: string;
  timer: number;
  goalX: number;
  goalZ: number;
  faceYaw: number;
  stuckSec: number;
  lastX: number;
  lastZ: number;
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
  /** Percepts, set by the app before each step. */
  x: number;
  z: number;
  threats: readonly NpcThreat[];
  /** Seconds spent clear of threats while cowering. */
  clearSec: number;
  /** Intents, read by the app after each step. */
  vx: number;
  vz: number;
  faceX: number;
  faceZ: number;
};

export function createCycleState(
  ownerIndex: number,
  homeX: number,
  homeZ: number,
  t: VillagerTuning,
): CycleState {
  const schedule = t.schedules[ownerIndex % t.schedules.length]!.slice();
  return {
    schedule,
    scheduleIndex: 0,
    activityId: null,
    actKind: schedule[0]!,
    timer: t.staggerBaseSec + ownerIndex * t.staggerStepSec,
    goalX: homeX,
    goalZ: homeZ,
    faceYaw: 0,
    stuckSec: 0,
    lastX: homeX,
    lastZ: homeZ,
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
  cycle.stuckSec = 0;
  cycle.timer = retrySec;
}

function abandon(c: VillagerCtx): void {
  releaseVillagerSeat(c.cycle, c.owner, c.seats, c.t.retrySec);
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

function tryAssignNext(c: VillagerCtx, kind: string): void {
  const cy = c.cycle;
  const poi = pickPoi(c, kind);
  if (poi) {
    cy.activityId = poi.id;
    cy.actKind = poi.kind;
    cy.goalX = poi.x;
    cy.goalZ = poi.z;
    cy.faceYaw = poi.faceYaw;
    cy.timer = c.t.travelTimeoutSec;
    cy.stuckSec = 0;
    return;
  }
  abandon(c);
  const walks = c.pois.filter((p) => p.kind === 'walk');
  if (walks.length > 0) {
    const w = walks[Math.floor(c.rand() * walks.length)]!;
    cy.goalX = w.x;
    cy.goalZ = w.z;
    cy.actKind = 'walk';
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

function travelTick(c: VillagerCtx, dt: number): string | void {
  const cy = c.cycle;
  const t = c.t;
  cy.timer -= dt;
  if (cy.activityId === null && cy.timer <= 0) {
    tryAssignNext(c, cy.schedule[cy.scheduleIndex]!);
  }
  const moved = Math.hypot(c.x - cy.lastX, c.z - cy.lastZ);
  const wantMove = cy.activityId !== null;
  cy.stuckSec = wantMove && moved < t.stuckMoveEps ? cy.stuckSec + dt : 0;
  cy.lastX = c.x;
  cy.lastZ = c.z;
  if (wantMove && cy.stuckSec >= t.stuckAbortSec) {
    abandon(c);
    const next = advanceSchedule(cy);
    tryAssignNext(c, next === cy.actKind ? 'walk' : next);
  }

  const dx = cy.goalX - c.x;
  const dz = cy.goalZ - c.z;
  const dist = Math.hypot(dx, dz);
  c.faceX = dx;
  c.faceZ = dz;
  c.vx = 0;
  c.vz = 0;
  if (cy.activityId && (dist <= t.arriveR || cy.timer <= 0)) {
    const poi = c.pois.find((p) => p.id === cy.activityId);
    if (poi) {
      cy.timer = poi.durationSec[0] + c.rand() * (poi.durationSec[1] - poi.durationSec[0]);
      cy.faceYaw = poi.faceYaw;
      cy.stuckSec = 0;
      c.faceX = Math.sin(poi.faceYaw);
      c.faceZ = Math.cos(poi.faceYaw);
      return 'act';
    }
    abandon(c);
  } else if (dist > 1e-4) {
    c.vx = (dx / dist) * c.walkSpeed;
    c.vz = (dz / dist) * c.walkSpeed;
  }
}

function actTick(c: VillagerCtx, dt: number): string | void {
  const cy = c.cycle;
  cy.timer -= dt;
  cy.lastX = c.x;
  cy.lastZ = c.z;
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

function fleeTick(c: VillagerCtx): string | void {
  const { fleeMarginM, fleeSpeed } = c.t;
  // Run directly away from every threat still inside its reach plus margin.
  let ax = 0;
  let az = 0;
  let any = false;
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
    any = true;
  }
  if (!any) return 'cower';
  const len = Math.hypot(ax, az);
  if (len < 1e-4) return 'cower';
  c.vx = (ax / len) * fleeSpeed;
  c.vz = (az / len) * fleeSpeed;
  c.faceX = c.vx;
  c.faceZ = c.vz;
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
 * Villager (ambient and hireable): the hub activity cycle as travel / act. A threat inside
 * its reach interrupts into flee, then cower until clear, then back to travel.
 */
export const VILLAGER_BRAIN: BrainDef<VillagerCtx> = {
  initial: 'travel',
  interrupt: (c) => (dangerAt(c, 0) ? 'flee' : null),
  states: {
    travel: { tick: travelTick },
    act: { tick: actTick },
    flee: { enter: (c) => abandon(c), tick: fleeTick },
    cower: { enter: (c) => { c.clearSec = 0; }, tick: cowerTick },
  },
};
