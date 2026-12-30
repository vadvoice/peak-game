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

export type VillagerTuning = {
  schedules: readonly (readonly string[])[];
  staggerBaseSec: number;
  staggerStepSec: number;
  arriveR: number;
  travelTimeoutSec: number;
  retrySec: number;
  stuckAbortSec: number;
  stuckMoveEps: number;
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
