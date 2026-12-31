import type { ChaseWatchTuning } from '../../hostile/chase';
/**
 * Shared shapes for Npc brains (villager, militia). Pure data: the app fills percepts
 * (positions, threats, foes) before each step and reads intents (velocity, face, strike) after.
 * Tunables are passed in (BRAIN_NPC in @peak/game-config); sim has no config dependency.
 */

/** Seat book: exclusive hub seats keyed by POI id. Same contract as apps/game ActivitySlotBook. */
export type SeatBook = {
  tryReserve: (id: string, owner: number) => boolean;
  release: (id: string, owner: number) => void;
};

export type NpcPoi = {
  id: string;
  kind: string;
  x: number;
  z: number;
  faceYaw: number;
  durationSec: readonly [number, number];
  exclusive?: boolean;
};

/** Something a villager runs from: a hostile body or a noise blast, with its own reach. */
export type NpcThreat = { x: number; z: number; radiusM: number };

/** A hostile a militia can fight. `alive` is read each step. */
export type NpcFoe = { x: number; z: number; alive: boolean };

/** Panic acts for a scare (screamer runs zigzag, hider hides at a spot, home-runner runs to its door). */
export type PanicAct = 'plain' | 'screamer' | 'hider' | 'homeRunner';

/** Comic panic tunables: dash speed, screamer zigzag, hide and huddle timing. */
export type PanicTuning = {
  runSpeed: number;
  zigzagHz: number;
  /** Half swing of the screamer's zigzag from the straight-away heading (rad). */
  zigzagRad: number;
  /** Seconds between hider peeks, and how long each peek lasts. */
  peekEverySec: number;
  peekSec: number;
};

export type VillagerTuning = {
  schedules: readonly (readonly string[])[];
  panic: PanicTuning;
  staggerBaseSec: number;
  staggerStepSec: number;
  arriveR: number;
  travelTimeoutSec: number;
  retrySec: number;
  /** The enemy's stuck watch (hostile/chase): side-slide when stuck, give the goal up after more. */
  stuck: ChaseWatchTuning;
  /** The notice beat before a threat is reacted to (the enemy's alert linger). */
  alertLingerSec: number;
  /** Seconds a walk may go without getting closer to its waypoint before the goal is given up. */
  noProgressSec: number;
  fleeSpeed: number;
  fleeMarginM: number;
  cowerClearSec: number;
};

export type MilitiaTuning = {
  sightM: number;
  leashM: number;
  arriveR: number;
  runSpeed: number;
  alarmSec: number;
  attackRangeM: number;
  attackIntervalSec: number;
  downSec: number;
};

/** Wander brain (travellers and wildlife): leash walk, idle, flee from the hero. Per species profile plus shared keys. */
export type WanderTuning = {
  walkSpeed: number;
  idleSec: readonly [number, number];
  leashM: number;
  fleeRadiusM: number;
  fleeSpeed: number;
  fleeMarginM: number;
  arriveR: number;
};

export type NpcTuning = { villager: VillagerTuning; militia: MilitiaTuning; wander: WanderTuning };
