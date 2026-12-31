import type { SeatPose } from '../player/mainCharacterController';
import type { AmbientPeople } from '../villages/ambientPeople';
import type { FaunaSystem } from '../life/fauna';

/** Per-frame values the frame systems share (set by the systems in order, read by later ones). */
export interface Frame {
  /** Horn press of this frame (the cannon reads it in its fixed step). */
  hornPressed: boolean;
  /** Hero is moving on the stick this frame (camera follow). */
  moving: boolean;
  /** Hero translation, read once after the physics steps. */
  hero: { x: number; y: number; z: number };
}

/** One named step of the frame; `dt` is the clamped frame delta in seconds. */
export interface FrameSystem {
  name: string;
  update(dt: number): void;
}

/** Mutable strip run state, one object instead of loose closure lets. */
export interface StripState {
  missionRecorded: boolean;
  missionReturnAt: number;
  campTableau: boolean;
  campFollowOnce: boolean;
  hornCooldown: number;
  hornBuffRemaining: number;
  hireBusy: boolean;
  /** Villager mid promote: still needs animator ticks until `tryHire` settles. */
  hirePendingAnim: { animator: { update: (d: number, s: number) => void } } | null;
  interactAvailable: boolean;
  /** Seconds E has been held on a villager (hire hold). */
  hireHold: number;
  seatedPose: SeatPose | null;
  helpClock: number;
  aimingCamera: boolean;
  eagleLift: number;
  accumulator: number;
  ambientPeople: AmbientPeople;
  fauna: FaunaSystem;
}

const EMPTY_AMBIENT: AmbientPeople = {
  npcs: [],
  update() {},
  updateAnim() {},
  sync() {},
  noise() {},
  probe: () => [],
  setLanes: () => {},
  nearestHireable: () => null,
  take: () => false,
  restore() {},
};

const EMPTY_FAUNA: FaunaSystem = {
  animals: [],
  update() {},
  updateAnim() {},
  sync() {},
};

export function createStripState(): StripState {
  return {
    missionRecorded: false,
    missionReturnAt: 0,
    campTableau: false,
    campFollowOnce: false,
    hornCooldown: 0,
    hornBuffRemaining: 0,
    hireBusy: false,
    hirePendingAnim: null,
    interactAvailable: false,
    hireHold: 0,
    seatedPose: null,
    helpClock: 0,
    aimingCamera: false,
    eagleLift: 0,
    accumulator: 0,
    ambientPeople: EMPTY_AMBIENT,
    fauna: EMPTY_FAUNA,
  };
}
