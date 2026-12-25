import { CONFIG } from '@peak/game-config';

/**
 * Help requests: the hero calls for help and allies answer. Pure state, no three,
 * no Rapier, so `check-help` can assert every rule. Design: docs/design/help-requests.md.
 *
 *   fihury    (G)  beacon at the hero's spot; allies within radius answer, sworn brothers answer from anywhere.
 *   answers arrive after a delay that grows with distance; sworn answers skip most of it.
 *   toloka: once enough answers have arrived, the communal boon runs for a set time.
 */

/** Only the beacon for now. The H decree is parked; see docs/design/help-requests.md. */
export type HelpKind = 'fihury';

export type Responder = {
  id: string;
  x: number;
  z: number;
  /** Sworn brothers: the first allies by seat. */
  sworn: boolean;
};

export type HelpRequest = {
  id: number;
  kind: HelpKind;
  x: number;
  z: number;
  raisedAt: number;
  expiresAt: number;
  /** Responder id -> time that responder arrives. Set once; an answer is never revoked. */
  answers: Map<string, number>;
};

/** A kindling ritual in progress. It lights a beacon at `readyAt`. */
export type Ritual = {
  x: number;
  z: number;
  startedAt: number;
  readyAt: number;
};

export type HelpBoard = {
  nextId: number;
  requests: HelpRequest[];
  rituals: Ritual[];
};

const H = CONFIG.help;

export function createHelpBoard(): HelpBoard {
  return { nextId: 1, requests: [], rituals: [] };
}

/** Start kindling at (x, z). One ritual at a time; returns null while another is kindling. */
export function startRitual(board: HelpBoard, x: number, z: number, now: number): Ritual | null {
  if (board.rituals.length > 0) return null;
  const ritual: Ritual = { x, z, startedAt: now, readyAt: now + H.fihury.ritualSec };
  board.rituals.push(ritual);
  return ritual;
}

/** Light every ritual that has finished kindling. Each beacon is timed from its own `readyAt`. */
export function completeRituals(board: HelpBoard, now: number): HelpRequest[] {
  const lit: HelpRequest[] = [];
  board.rituals = board.rituals.filter((r) => {
    if (now < r.readyAt) return true;
    lit.push(raiseRequest(board, 'fihury', r.x, r.z, r.readyAt));
    return false;
  });
  return lit;
}

/** 0..1 growth of a beacon's flame since it lit. */
export function ignitionProgress(request: HelpRequest, now: number): number {
  return Math.min(1, Math.max(0, (now - request.raisedAt) / H.fihury.ignitionSec));
}

/** Raise a beacon at (x, z) immediately (no ritual). */
export function raiseRequest(
  board: HelpBoard,
  kind: HelpKind,
  x: number,
  z: number,
  now: number,
): HelpRequest {
  const lifeSec = H.fihury.lifeSec;
  const request: HelpRequest = {
    id: board.nextId++,
    kind,
    x,
    z,
    raisedAt: now,
    expiresAt: now + lifeSec,
    answers: new Map(),
  };
  board.requests.push(request);
  return request;
}

/** Whether this responder may answer this request at all. */
export function canAnswer(request: HelpRequest, responder: Responder): boolean {
  if (responder.sworn) return true;
  return Math.hypot(responder.x - request.x, responder.z - request.z) <= H.fihury.radiusM;
}

/** Seconds from the call until this responder arrives. */
export function answerDelaySec(request: HelpRequest, responder: Responder): number {
  if (responder.sworn) return H.answer.swornBaseSec;
  const dist = Math.hypot(responder.x - request.x, responder.z - request.z);
  return H.answer.baseSec + dist * H.answer.perMeterSec;
}

/** Record the first answer from each eligible responder. Later calls do not move an answer. */
export function offerAnswers(board: HelpBoard, responders: readonly Responder[], now: number): void {
  for (const request of board.requests) {
    if (now >= request.expiresAt) continue;
    for (const responder of responders) {
      if (request.answers.has(responder.id)) continue;
      if (!canAnswer(request, responder)) continue;
      request.answers.set(responder.id, now + answerDelaySec(request, responder));
    }
  }
}

/** Answers that have arrived by `now`, in arrival order. */
export function arrivedTimes(request: HelpRequest, now: number): number[] {
  return [...request.answers.values()].filter((t) => t <= now).sort((a, b) => a - b);
}

/** Toloka boon: starts when the minimum number of answers has arrived, lasts `boonSec`. */
export function tolokaBoonActive(request: HelpRequest, now: number): boolean {
  const arrived = arrivedTimes(request, now);
  if (arrived.length < H.toloka.minAnswers) return false;
  const start = arrived[H.toloka.minAnswers - 1]!;
  return now < start + H.toloka.boonSec;
}

/** Damage multiplier for the squad while a request's toloka boon is running. */
export function tolokaDamageMult(request: HelpRequest, now: number): number {
  return tolokaBoonActive(request, now) ? H.toloka.damageMult : 1;
}

/** Drop requests that have expired. Requests that were answered but still alive stay until expiry. */
export function pruneBoard(board: HelpBoard, now: number): void {
  board.requests = board.requests.filter((r) => now < r.expiresAt);
}
