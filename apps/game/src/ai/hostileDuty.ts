import {
  CONFIG,
  type HostileDutyKind,
  type HostileDutyPoi,
  type HostileSpawn,
} from '@peak/game-config';
import {
  createActivitySlotBook,
  type ActivitySlotBook,
} from './activityCycle';

export type HostileDutyPhase = 'travel' | 'act';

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

function posts(): readonly HostileDutyPoi[] {
  return CONFIG.enemy.duty.posts;
}

/** Per-kind POI lists; rebuilt only if the posts array identity changes. Callers must not mutate. */
let poiSource: readonly HostileDutyPoi[] | null = null;
const poiByKind = new Map<HostileDutyKind, HostileDutyPoi[]>();
function poisOf(kind: HostileDutyKind): readonly HostileDutyPoi[] {
  const src = posts();
  if (src !== poiSource) {
    poiSource = src;
    poiByKind.clear();
  }
  let list = poiByKind.get(kind);
  if (!list) {
    list = src.filter((p) => p.kind === kind);
    poiByKind.set(kind, list);
  }
  return list;
}

function pickDuration(poi: HostileDutyPoi): number {
  const [lo, hi] = poi.durationSec;
  return lo + Math.random() * (hi - lo);
}

function pickPoi(
  kind: HostileDutyKind,
  owner: number,
  book: ActivitySlotBook,
  preferId?: string,
): HostileDutyPoi | null {
  if (preferId) {
    const fixed = posts().find((p) => p.id === preferId && p.kind === kind);
    if (fixed) {
      if (fixed.exclusive && !book.tryReserve(fixed.id, owner)) return null;
      return fixed;
    }
  }
  const list = poisOf(kind);
  if (list.length === 0) return null;
  const order = list.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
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

function patrolRoute(): readonly string[] {
  return CONFIG.enemy.duty.patrolRoute;
}

function nextRouteIndex(homePostId: string): number {
  const route = patrolRoute();
  if (route.length === 0) return 0;
  const i = route.indexOf(homePostId);
  return i < 0 ? 0 : (i + 1) % route.length;
}

function pickPatrolRoutePoi(
  state: HostileDutyState,
  owner: number,
  book: ActivitySlotBook,
): HostileDutyPoi | null {
  const route = patrolRoute();
  if (route.length === 0) return null;
  for (let n = 0; n < route.length; n++) {
    const id = route[state.patrolRouteIndex % route.length]!;
    state.patrolRouteIndex = (state.patrolRouteIndex + 1) % route.length;
    const poi = posts().find((p) => p.id === id);
    if (!poi) continue;
    if (poi.exclusive && !book.tryReserve(poi.id, owner)) continue;
    return poi;
  }
  return null;
}

function nearestPostId(homeX: number, homeZ: number): string {
  let best = posts()[0]?.id ?? 'yard_front';
  let bestD = Infinity;
  for (const p of posts()) {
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
  const homePostId =
    spawn.homePostId ?? nearestPostId(spawn.x, spawn.z);
  const homePoi = posts().find((p) => p.id === homePostId);
  const followPatrolRoute = spawn.followPatrolRoute === true;
  return {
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
    patrolRouteIndex: followPatrolRoute ? nextRouteIndex(homePostId) : 0,
  };
}

function travelSpeed(kind: HostileDutyKind): number {
  const cfg = CONFIG.enemy.duty;
  const slow: HostileDutyKind[] = ['post', 'lookout', 'drill'];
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
          kind,
          owner,
          book,
          preferHome ? state.homePostId : undefined,
        );
  if (!poi) {
    abandonCurrent(state, owner, book);
    const patrol = poisOf('patrol');
    if (patrol.length > 0) {
      const w = patrol[Math.floor(Math.random() * patrol.length)]!;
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
  const home = posts().find((p) => p.id === state.homePostId);
  if (home) {
    if (home.exclusive) book.tryReserve(home.id, owner);
    beginTravelTo(state, home);
    state.actKind = home.kind;
    if (state.followPatrolRoute) {
      state.patrolRouteIndex = nextRouteIndex(state.homePostId);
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
      const poi = posts().find((p) => p.id === state.activityId);
      if (poi) {
        state.phase = 'act';
        state.timer = pickDuration(poi);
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