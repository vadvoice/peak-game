import {
  CONFIG,
  type HostileDutyKind,
  type HostileDutyPoi,
  type HostileSpawn,
} from '@peak/game-config';
import { seededRandom } from '@peak/sim';
import {
  createActivitySlotBook,
  type ActivitySlotBook,
} from './activityCycle';
import type { ActivityAnimName } from '../units/characterAnimator';

export type HostileDutyPhase = 'travel' | 'act';

/** Clip a guard plays while acting at each duty kind; null = stand (or Idle_B). Keys are exhaustive. */
export const DUTY_ACTIVITY: Record<HostileDutyKind, ActivityAnimName | null> = {
  patrol: null,
  post: null,
  pace: null,
  skirmish: null,
  lookout: null,
  drill: null,
  sit: 'sitFloorIdle',
  forge: 'hammering',
  trade: 'interact',
  tend: 'interact',
};

export type HostileDutyState = {
  phase: HostileDutyPhase;
  schedule: HostileDutyKind[];
  scheduleIndex: number;
  activityId: string | null;
  actKind: HostileDutyKind;
  timer: number;
  goalX: number;
  goalZ: number;
  faceYaw: number;
  stuckSec: number;
  lastX: number;
  lastZ: number;
  /** Resume target after leash / disengage. */
  homePostId: string;
  followPatrolRoute: boolean;
  patrolRouteIndex: number;
  /** This guard's duty POIs (strip `CONFIG` list unless the spawn sets its own). */
  pois: readonly HostileDutyPoi[];
  route: readonly string[];
  /** Pick count: keys each duty roll so the same hostile makes the same picks on every client. */
  picks: number;
  /** Activity clip currently set on the body; cleared when the leg, duty or life ends. */
  clip: ActivityAnimName | null;
};

const ARRIVE_R = 0.55;
const TRAVEL_TIMEOUT = 14;
const RETRY_SEC = 0.9;
const STUCK_ABORT_SEC = 1.6;
const STUCK_MOVE_EPS = 0.04;

let fortBook: ActivitySlotBook | null = null;

export function fortDutyBook(): ActivitySlotBook {
  if (!fortBook) fortBook = createActivitySlotBook();
  return fortBook;
}

function poisOf(pois: readonly HostileDutyPoi[], kind: HostileDutyKind): HostileDutyPoi[] {
  return pois.filter((p) => p.kind === kind);
}

function dutyRoll(state: HostileDutyState, owner: number): () => number {
  return seededRandom(`duty:${owner}:${state.picks++}`);
}

function pickDuration(poi: HostileDutyPoi, rand: () => number): number {
  const [lo, hi] = poi.durationSec;
  return lo + rand() * (hi - lo);
}

function pickPoi(
  state: HostileDutyState,
  kind: HostileDutyKind,
  owner: number,
  book: ActivitySlotBook,
  preferId?: string,
): HostileDutyPoi | null {
  if (preferId) {
    const fixed = state.pois.find((p) => p.id === preferId && p.kind === kind);
    if (fixed) {
      if (fixed.exclusive && !book.tryReserve(fixed.id, owner)) return null;
      return fixed;
    }
  }
  const list = poisOf(state.pois, kind);
  if (list.length === 0) return null;
  const order = list.slice();
  const rand = dutyRoll(state, owner);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = order[i]!;
    order[i] = order[j]!;
    order[j] = tmp;
  }
  for (const poi of order) {
    if (poi.exclusive) {
      if (!book.tryReserve(poi.id, owner)) continue;
    }
    return poi;
  }
  return null;
}

function nextRouteIndex(route: readonly string[], homePostId: string): number {
  if (route.length === 0) return 0;
  const i = route.indexOf(homePostId);
  return i < 0 ? 0 : (i + 1) % route.length;
}

function pickPatrolRoutePoi(
  state: HostileDutyState,
  owner: number,
  book: ActivitySlotBook,
): HostileDutyPoi | null {
  const route = state.route;
  if (route.length === 0) return null;
  for (let n = 0; n < route.length; n++) {
    const id = route[state.patrolRouteIndex % route.length]!;
    state.patrolRouteIndex = (state.patrolRouteIndex + 1) % route.length;
    const poi = state.pois.find((p) => p.id === id);
    if (!poi) continue;
    if (poi.exclusive && !book.tryReserve(poi.id, owner)) continue;
    return poi;
  }
  return null;
}

function nearestPostId(pois: readonly HostileDutyPoi[], homeX: number, homeZ: number): string {
  let best = pois[0]?.id ?? 'yard_front';
  let bestD = Infinity;
  for (const p of pois) {
    const d = Math.hypot(p.x - homeX, p.z - homeZ);
    if (d < bestD) {
      bestD = d;
      best = p.id;
    }
  }
  return best;
}

function defaultSchedule(spawn: HostileSpawn): HostileDutyKind[] {
  const duty = spawn.duty ?? 'post';
  const sched = spawn.schedule?.slice();
  if (sched && sched.length > 0) return sched;
  return [duty, 'patrol'];
}

export function createHostileDutyState(
  spawn: HostileSpawn,
  ownerIndex: number,
): HostileDutyState {
  const schedule = defaultSchedule(spawn);
  const pois = spawn.posts ?? CONFIG.enemy.duty.posts;
  const route = spawn.patrolRoute ?? CONFIG.enemy.duty.patrolRoute;
  const homePostId = spawn.homePostId ?? nearestPostId(pois, spawn.x, spawn.z);
  const homePoi = pois.find((p) => p.id === homePostId);
  const followPatrolRoute = spawn.followPatrolRoute === true;
  return {
    pois,
    route,
    phase: 'travel',
    schedule,
    scheduleIndex: 0,
    activityId: null,
    actKind: schedule[0]!,
    timer: 0.35 + ownerIndex * 0.5,
    goalX: homePoi?.x ?? spawn.x,
    goalZ: homePoi?.z ?? spawn.z,
    faceYaw: homePoi?.faceYaw ?? 0,
    stuckSec: 0,
    lastX: spawn.x,
    lastZ: spawn.z,
    homePostId,
    followPatrolRoute,
    patrolRouteIndex: followPatrolRoute ? nextRouteIndex(route, homePostId) : 0,
    picks: 0,
    clip: null,
  };
}

function travelSpeed(kind: HostileDutyKind): number {
  const cfg = CONFIG.enemy.duty;
  const slow: HostileDutyKind[] = ['post', 'lookout', 'drill', 'sit', 'forge', 'trade', 'tend'];
  return slow.includes(kind) ? cfg.postSpeed : cfg.patrolSpeed;
}

function beginTravelTo(state: HostileDutyState, poi: HostileDutyPoi): void {
  state.phase = 'travel';
  state.activityId = poi.id;
  state.actKind = poi.kind;
  state.goalX = poi.x;
  state.goalZ = poi.z;
  state.faceYaw = poi.faceYaw;
  state.timer = TRAVEL_TIMEOUT;
  state.stuckSec = 0;
}

function advanceSchedule(state: HostileDutyState): HostileDutyKind {
  state.scheduleIndex =
    (state.scheduleIndex + 1) % Math.max(1, state.schedule.length);
  return state.schedule[state.scheduleIndex]!;
}

function abandonCurrent(
  state: HostileDutyState,
  owner: number,
  book: ActivitySlotBook,
): void {
  if (state.activityId) book.release(state.activityId, owner);
  state.activityId = null;
  state.stuckSec = 0;
  state.timer = RETRY_SEC;
  state.phase = 'travel';
}

function tryAssignNext(
  state: HostileDutyState,
  owner: number,
  book: ActivitySlotBook,
  kind: HostileDutyKind,
  preferHome = false,
): boolean {
  const poi =
    kind === 'patrol' && state.followPatrolRoute && !preferHome
      ? pickPatrolRoutePoi(state, owner, book)
      : pickPoi(
          state,
          kind,
          owner,
          book,
          preferHome ? state.homePostId : undefined,
        );
  if (!poi) {
    abandonCurrent(state, owner, book);
    const patrol = poisOf(state.pois, 'patrol');
    if (patrol.length > 0) {
      const w = patrol[Math.floor(dutyRoll(state, owner)() * patrol.length)]!;
      state.goalX = w.x;
      state.goalZ = w.z;
      state.actKind = 'patrol';
    }
    return false;
  }
  beginTravelTo(state, poi);
  return true;
}

/** After leash — travel back to authored home post. */
export function resumeHostileDutyHome(
  state: HostileDutyState,
  owner: number,
  book: ActivitySlotBook,
): void {
  if (state.activityId) book.release(state.activityId, owner);
  state.activityId = null;
  state.scheduleIndex = 0;
  state.phase = 'travel';
  state.stuckSec = 0;
  state.timer = TRAVEL_TIMEOUT;
  const home = state.pois.find((p) => p.id === state.homePostId);
  if (home) {
    if (home.exclusive) book.tryReserve(home.id, owner);
    beginTravelTo(state, home);
    state.actKind = home.kind;
    if (state.followPatrolRoute) {
      state.patrolRouteIndex = nextRouteIndex(state.route, state.homePostId);
    }
    return;
  }
  state.actKind = state.schedule[0]!;
  tryAssignNext(state, owner, book, state.actKind, true);
}

export function releaseHostileDutySeat(
  state: HostileDutyState,
  owner: number,
  book: ActivitySlotBook = fortDutyBook(),
): void {
  if (state.activityId) book.release(state.activityId, owner);
  state.activityId = null;
}

export type HostileDutyStep = {
  vx: number;
  vz: number;
  faceX: number;
  faceZ: number;
  speed: number;
  acting: boolean;
  actKind: HostileDutyKind;
  actTimer: number;
};

export function stepHostileDuty(
  state: HostileDutyState,
  owner: number,
  book: ActivitySlotBook,
  x: number,
  z: number,
  dt: number,
): HostileDutyStep {
  let vx = 0;
  let vz = 0;

  state.timer -= dt;

  if (state.phase === 'travel') {
    if (state.activityId === null && state.timer <= 0) {
      const kind = state.schedule[state.scheduleIndex]!;
      tryAssignNext(state, owner, book, kind);
    }

    const moved = Math.hypot(x - state.lastX, z - state.lastZ);
    const wantMove = state.activityId !== null;
    if (wantMove && moved < STUCK_MOVE_EPS) {
      state.stuckSec += dt;
    } else {
      state.stuckSec = 0;
    }
    state.lastX = x;
    state.lastZ = z;

    if (wantMove && state.stuckSec >= STUCK_ABORT_SEC) {
      abandonCurrent(state, owner, book);
      const next = advanceSchedule(state);
      tryAssignNext(
        state,
        owner,
        book,
        next === state.actKind ? 'patrol' : next,
      );
    }

    const dx = state.goalX - x;
    const dz = state.goalZ - z;
    const dist = Math.hypot(dx, dz);
    let faceX = dx;
    let faceZ = dz;
    const travel = travelSpeed(state.actKind);

    if (state.activityId && (dist <= ARRIVE_R || state.timer <= 0)) {
      const poi = state.pois.find((p) => p.id === state.activityId);
      if (poi) {
        state.phase = 'act';
        state.timer = pickDuration(poi, dutyRoll(state, owner));
        state.faceYaw = poi.faceYaw;
        state.stuckSec = 0;
        faceX = Math.sin(poi.faceYaw);
        faceZ = Math.cos(poi.faceYaw);
      } else {
        abandonCurrent(state, owner, book);
      }
    } else if (dist > 1e-4) {
      vx = (dx / dist) * travel;
      vz = (dz / dist) * travel;
    }

    return {
      vx,
      vz,
      faceX,
      faceZ,
      speed: Math.hypot(vx, vz),
      acting: false,
      actKind: state.actKind,
      actTimer: state.timer,
    };
  }

  state.lastX = x;
  state.lastZ = z;
  const faceX = Math.sin(state.faceYaw);
  const faceZ = Math.cos(state.faceYaw);
  if (state.timer <= 0) {
    if (state.activityId) book.release(state.activityId, owner);
    state.activityId = null;
    const next = advanceSchedule(state);
    tryAssignNext(state, owner, book, next);
  }

  return {
    vx: 0,
    vz: 0,
    faceX,
    faceZ,
    speed: 0,
    acting: true,
    actKind: state.actKind,
    actTimer: state.timer,
  };
}