import { CONFIG, type HubActivityKind, type HubActivityPoi } from '@peak/game-config';

export type ActivityPhase = 'travel' | 'act';

export type ActivityCycleState = {
  phase: ActivityPhase;
  /** Rotating kinds; index advances after each completed act. */
  schedule: HubActivityKind[];
  scheduleIndex: number;
  /** Reserved / current POI id (null while picking). */
  activityId: string | null;
  actKind: HubActivityKind;
  timer: number;
  goalX: number;
  goalZ: number;
  faceYaw: number;
  /** Seconds of near-zero progress while traveling. */
  stuckSec: number;
  lastX: number;
  lastZ: number;
};

/** Shared exclusive-seat book for hub life NPCs. */
export type ActivitySlotBook = {
  tryReserve: (id: string, owner: number) => boolean;
  release: (id: string, owner: number) => void;
  isFree: (id: string) => boolean;
};

const ARRIVE_R = 0.5;
const TRAVEL_TIMEOUT = 12;
const RETRY_SEC = 0.9;
const STUCK_ABORT_SEC = 1.6;
const STUCK_MOVE_EPS = 0.04;

const DEFAULT_SCHEDULES: readonly HubActivityKind[][] = [
  ['walk', 'blacksmith', 'walk', 'relax', 'horseCare'],
  ['relax', 'walk', 'horseCare', 'walk', 'blacksmith'],
  ['horseCare', 'walk', 'blacksmith', 'walk', 'relax'],
  ['walk', 'relax', 'walk', 'blacksmith', 'walk'],
  ['blacksmith', 'walk', 'horseCare', 'walk', 'relax'],
];

/** One book for hire + ambient so exclusive seats stay unique. */
let hubBook: ActivitySlotBook | null = null;

export function hubActivityBook(): ActivitySlotBook {
  if (!hubBook) hubBook = createActivitySlotBook();
  return hubBook;
}

export function createActivitySlotBook(): ActivitySlotBook {
  const owners = new Map<string, number>();
  return {
    tryReserve(id, owner) {
      const cur = owners.get(id);
      if (cur !== undefined && cur !== owner) return false;
      owners.set(id, owner);
      return true;
    },
    release(id, owner) {
      if (owners.get(id) === owner) owners.delete(id);
    },
    isFree(id) {
      return !owners.has(id);
    },
  };
}

function poisOf(kind: HubActivityKind): HubActivityPoi[] {
  return CONFIG.hub.activities.filter((a) => a.kind === kind);
}

function pickDuration(poi: HubActivityPoi): number {
  const [lo, hi] = poi.durationSec;
  return lo + Math.random() * (hi - lo);
}

function pickPoi(
  kind: HubActivityKind,
  owner: number,
  book: ActivitySlotBook,
): HubActivityPoi | null {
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

/**
 * Build cycle state with a staggered schedule so hub NPCs don't sync.
 */
export function createActivityCycleState(
  ownerIndex: number,
  homeX: number,
  homeZ: number,
): ActivityCycleState {
  const schedule =
    DEFAULT_SCHEDULES[ownerIndex % DEFAULT_SCHEDULES.length]!.slice();
  const startKind = schedule[0]!;
  return {
    phase: 'travel',
    schedule,
    scheduleIndex: 0,
    activityId: null,
    actKind: startKind,
    timer: 0.35 + ownerIndex * 0.55,
    goalX: homeX,
    goalZ: homeZ,
    faceYaw: 0,
    stuckSec: 0,
    lastX: homeX,
    lastZ: homeZ,
  };
}

function beginTravelTo(
  state: ActivityCycleState,
  poi: HubActivityPoi,
): void {
  state.phase = 'travel';
  state.activityId = poi.id;
  state.actKind = poi.kind;
  state.goalX = poi.x;
  state.goalZ = poi.z;
  state.faceYaw = poi.faceYaw;
  state.timer = TRAVEL_TIMEOUT;
  state.stuckSec = 0;
}

function advanceSchedule(state: ActivityCycleState): HubActivityKind {
  state.scheduleIndex =
    (state.scheduleIndex + 1) % Math.max(1, state.schedule.length);
  return state.schedule[state.scheduleIndex]!;
}

function abandonCurrent(
  state: ActivityCycleState,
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
  state: ActivityCycleState,
  owner: number,
  book: ActivitySlotBook,
  kind: HubActivityKind,
): boolean {
  const poi = pickPoi(kind, owner, book);
  if (!poi) {
    abandonCurrent(state, owner, book);
    const walk = poisOf('walk');
    if (walk.length > 0) {
      const w = walk[Math.floor(Math.random() * walk.length)]!;
      state.goalX = w.x;
      state.goalZ = w.z;
      state.actKind = 'walk';
    }
    return false;
  }
  beginTravelTo(state, poi);
  return true;
}

/** Release seat when an NPC leaves the pool (hired). */
export function releaseActivitySeat(
  state: ActivityCycleState,
  owner: number,
  book: ActivitySlotBook = hubActivityBook(),
): void {
  if (state.activityId) book.release(state.activityId, owner);
  state.activityId = null;
  state.phase = 'travel';
  state.stuckSec = 0;
}

/**
 * Advance travel/act cycle. Returns desired XZ velocity + face direction.
 */
export function stepActivityCycle(
  state: ActivityCycleState,
  owner: number,
  book: ActivitySlotBook,
  x: number,
  z: number,
  dt: number,
): { vx: number; vz: number; faceX: number; faceZ: number } {
  const speed = CONFIG.hub.walkSpeed;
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
      tryAssignNext(state, owner, book, next === state.actKind ? 'walk' : next);
    }

    const dx = state.goalX - x;
    const dz = state.goalZ - z;
    const dist = Math.hypot(dx, dz);
    let faceX = dx;
    let faceZ = dz;

    if (state.activityId && (dist <= ARRIVE_R || state.timer <= 0)) {
      const poi = CONFIG.hub.activities.find((a) => a.id === state.activityId);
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
      vx = (dx / dist) * speed;
      vz = (dz / dist) * speed;
    }

    return { vx, vz, faceX, faceZ };
  }

  // act — keep lastX/Z fresh so a later travel doesn't false-stuck.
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
  return { vx: 0, vz: 0, faceX, faceZ };
}
