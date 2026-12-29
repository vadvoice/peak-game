/**
 * Hostile brain: data in, decisions out. The body (apps/game units/enemy.ts) fills the percepts,
 * calls `stepHostile`, then applies `out` to Rapier and the animator. Side effects the brain needs
 * (tokens, strings, alarms) go through `io`, so this file has no three.js, Rapier or DOM.
 */
import type { Brain } from '../machine';
import type { ChaseWatch, ChaseWatchTuning } from '../../hostile/chase';

/** The HUD contract: these names are what `brain.phase` reports. */
export type BrainHostilePhase = 'duty' | 'alert' | 'chase' | 'windup' | 'strike' | 'recover' | 'stagger' | 'dead';
export type HostileKind = 'shieldGuard' | 'twoHandBrute' | 'lightRaider';
export type HostileVec2 = { x: number; z: number };

/** Locomotion the body applies this frame. 'hold' is the default (stand still). */
export type HostileLoco =
  | 'hold'
  | 'brake'
  | 'seek'
  | 'ring'
  | 'slide'
  | 'lure'
  | 'duty'
  | 'stagger'
  | 'string';

/** Numbers the brain reads, copied per unit at spawn from CONFIG.enemy, BRAIN_HOSTILE and the archetype profile. */
export type HostileTune = {
  moveSpeed: number;
  canBlock: boolean;
  /** Flank bearing (rad) before the side sign; the body turns it into a slot on the hero's ring. */
  flankBearingRad: number;
  ringRadius: number;
  hurtHpFrac: number;
  hurtRingMult: number;
  alertLingerSec: number;
  leashRadius: number;
  pursuitExtraM: number;
  pursuitLostSec: number;
  stringRestSec: number;
  attackReachM: number;
  knockdownReachMult: number;
  openReachMult: number;
  lureSpeed: number;
  chargeLingerSec: number;
  stuck: ChaseWatchTuning;
  common: {
    lureArriveM: number;
    alertBraceMarginM: number;
    reachFrac: number;
    searchSpeedMult: number;
    searchArriveM: number;
    ringLookM: number;
    slideLookM: number;
  };
  guard: { interceptM: number };
  brute: { pressRingM: number };
  raider: { pullOutSec: number; pullOutRingMult: number; aloneM: number };
};

/**
 * What the body does for the brain. Each is a plain closure from the body. The brain calls them
 * and never reaches into the body.
 */
export type HostileIo = {
  /** Claim an attack token on the current hero. */
  claim: () => boolean;
  /** Start the string on the claimed hero. Returns false when the string cannot start (token is then released by the body). */
  beginString: () => boolean;
  /** The melee executor is mid-string. */
  stringActive: () => boolean;
  /** Cancel an in-flight string (leash, death). */
  cancelString: () => void;
  /** Drop the attack token. */
  release: () => void;
  /** A token-less ring slot on the hero, at `radius`, bearing `rel` (rad, side sign already applied). */
  flankSlot: (rel: number, radius: number) => HostileVec2;
  /** The hero is no longer engaged by duty: release a duty post. */
  leaveDuty: () => void;
  /** Duty → alert edge: the alarm is heard (event + cry). */
  alarmed: () => void;
  /** Stagger can end: any airborne launch has touched down. */
  canRecover: () => boolean;
  /** Stagger ended: the body clears the launch and plays the get-up. */
  staggerEnded: () => void;
};

/** Packmates as the body sees them this frame (alive only, self excluded). */
export type HostilePack = {
  /** Nearest hurt packmate to the hero, or null. */
  hurt: HostileVec2 | null;
  /** Nearest packmate to this unit, or null. */
  any: HostileVec2 | null;
  /** Packmates within `raider.aloneM` of this unit. */
  nearCount: number;
};

export type HostileOut = {
  loco: HostileLoco;
  vx: number;
  vz: number;
  /** Steering look-ahead (m). */
  look: number;
  /** Turn toward this point, or null to keep facing. */
  face: HostileVec2 | null;
  brace: boolean;
  /** Idle-B pose on a long stand; null leaves it alone. */
  idleB: boolean | null;
  /** A side-slide may hop (the body checks its own hop cooldown). */
  hop: boolean;
  /** Duty leg: resume the authored home post if the body is not already on it. */
  resumeHome: boolean;
};

export type HostileCtx = {
  readonly kind: HostileKind;
  readonly tune: HostileTune;
  readonly io: HostileIo;
  /** Home XZ: the leash centre and the place a unit resets to. */
  readonly home: HostileVec2;
  /** +1 or -1: which way this unit circles and flanks. */
  side: 1 | -1;
  /** The state machine; set once by createHostileMind. */
  machine: Brain<HostileCtx>;
  /** Current HUD phase: the machine's state name. */
  readonly phase: BrainHostilePhase;

  // Percepts, written by the body before each step.
  x: number;
  z: number;
  /** A party member is inside the awareness contact ring. */
  contact: boolean;
  /** Current chase target (nearest in pursuit reach), or null. */
  hero: HostileVec2 | null;
  /** The hero is knocked down. */
  heroKnocked: boolean;
  /** The hero is open (knocked down or in a move's recovery). */
  heroOpen: boolean;
  hpFrac: number;
  pack: HostilePack;
  /** Allies in Charge order within reach of this unit, and where the nearest one stands. */
  chargers: number;
  chargerAt: HostileVec2 | null;
  /** A hit staggered this unit. Set by the body, consumed by the interrupt. */
  stagger: boolean;
  /** Killed. Set by the body; forces the dead state. */
  dead: boolean;

  // Brain-owned state.
  timer: number;
  engagedSec: number;
  restLeft: number;
  chargeSetSec: number;
  chargeArmed: boolean;
  lure: { x: number; z: number; timer: number } | null;
  lastSeen: HostileVec2 | null;
  returnHome: boolean;
  chase: ChaseWatch;

  out: HostileOut;
};
