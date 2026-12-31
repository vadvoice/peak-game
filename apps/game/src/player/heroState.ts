import { CONFIG } from '@peak/game-config';
import { DEFAULT_COSSACK_RANK, type CossackRank } from '@peak/contracts';
import type { OneShotName } from '../units/characterAnimator';
import type { MainCharacterWeaponKind, WeaponBlade } from '../units/weapon';
import type { CannonPose, HeroDrive } from './heroCarry';
import type { HeroContact, RestActivity, SeatPose } from './mainCharacterTypes';
import { createRevengeState, type RevengeState } from './revengeState';

/** The hero's mutable scalars. One object per hero, read and written by the hero modules. */
export type HeroState = {
  /** Loot weapon blade, set on load and on every equip. */
  weaponBlade: WeaponBlade | null;
  /** Cannon carry pose last sent by `setCarryPose`. */
  carryPose: CannonPose;
  /** Seconds the sword stays hidden after load (crossfade window); cannon.ts asks for it back at once. */
  weaponHoldSec: number;
  /** Seconds of grip hold left before the aim pose (lead-in after load). */
  leadInSec: number;
  rank: CossackRank;
  weaponKind: MainCharacterWeaponKind;
  weaponDamageScale: number;
  weaponDurationScale: number;
  yaw: number;
  prevYaw: number;
  wasGrounded: boolean;
  verticalVelocity: number;
  /** Last grounded spot: where a fall off the map (a sprint past an edge) puts the hero back. */
  safeSpot: { x: number; y: number; z: number } | null;
  jumpCutArmed: boolean;
  /** Set while a combo or stunt is airborne; the next touchdown reads as a heavy landing. */
  comboFlight: boolean;
  speedScale: number;
  drive: HeroDrive | null;
  horizontalSpeed: number;
  forwardAccel: number;
  locoLocalX: number;
  locoLocalZ: number;
  hp: number;
  lastContacts: HeroContact[];
  alive: boolean;
  downed: boolean;
  knockedDown: boolean;
  knockLeft: number;
  knockLanded: boolean;
  fallPeak: number;
  knockAge: number;
  iFrames: number;
  hitstun: number;
  knockVx: number;
  knockVz: number;
  bumpCooldown: number;
  lastMoveX: number;
  lastMoveZ: number;
  sinceHurt: number;
  /** Regenerated HP not yet shown as a number. */
  healShown: number;
  revengeState: RevengeState;
  plantedAt: { x: number; z: number } | null;
  /** Hysteresis for the revenge walk cap: true while the move reads as backwards. */
  revengeReversing: boolean;
  vaultClip: OneShotName;
  /** World dodge direction, captured at the press. */
  vaultX: number;
  vaultZ: number;
  /** Vault bookkeeping: live flag, metres since the last dust, touchdown owed. */
  vaultMove: boolean;
  vaultRunM: number;
  vaultLanding: boolean;
  ghostRunM: number;
  heroDimmed: boolean;
  iFrameFlickT: number;
  restActivity: RestActivity | null;
  campStandUpLeft: number;
  /** Sitting: `down` plays the sit-down clip, `idle` loops, `up` plays the stand-up clip. */
  seat: { phase: 'down' | 'idle' | 'up'; left: number } | null;
  seatTarget: SeatPose | null;
  /** 0 on the feet, 1 on the seat: the mesh eases onto the seat and back. */
  seatBlend: number;
  /** Hit-landed bookkeeping for the live swing: a sword whiff plays one miss cue. */
  swingHit: boolean;
  swingMissed: boolean;
};

/** Starting values. `maxHp` is not state: it is `CONFIG.hp.max` and never changes. */
export function createHeroState(weaponBlade: WeaponBlade | null): HeroState {
  return {
    weaponBlade,
    carryPose: 'none',
    weaponHoldSec: 0,
    leadInSec: 0,
    rank: DEFAULT_COSSACK_RANK,
    weaponKind: 'default',
    weaponDamageScale: 1,
    weaponDurationScale: 1,
    yaw: 0,
    prevYaw: 0,
    wasGrounded: true,
    verticalVelocity: 0,
    safeSpot: null,
    jumpCutArmed: false,
    comboFlight: false,
    speedScale: 1,
    drive: null,
    horizontalSpeed: 0,
    forwardAccel: 0,
    locoLocalX: 0,
    locoLocalZ: 0,
    hp: CONFIG.hp.max,
    lastContacts: [],
    alive: true,
    downed: false,
    knockedDown: false,
    knockLeft: 0,
    knockLanded: false,
    fallPeak: 0,
    knockAge: 0,
    iFrames: 0,
    hitstun: 0,
    knockVx: 0,
    knockVz: 0,
    bumpCooldown: 0,
    lastMoveX: 0,
    lastMoveZ: 0,
    sinceHurt: 999,
    healShown: 0,
    revengeState: createRevengeState(),
    plantedAt: null,
    revengeReversing: false,
    vaultClip: 'dodgeForward',
    vaultX: 0,
    vaultZ: 1,
    vaultMove: false,
    vaultRunM: 0,
    vaultLanding: false,
    ghostRunM: 0,
    heroDimmed: false,
    iFrameFlickT: 0,
    restActivity: null,
    campStandUpLeft: 0,
    seat: null,
    seatTarget: null,
    seatBlend: 0,
    swingHit: false,
    swingMissed: false,
  };
}
