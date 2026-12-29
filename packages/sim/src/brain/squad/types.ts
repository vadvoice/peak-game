/**
 * Squad brain contract: plain data in (percepts), intent out. No three.js, Rapier or DOM here.
 * The app (apps/game/src/ai/hostOrders.ts) fills `SquadPercept`, steps the brain, and turns
 * `SquadIntent` into velocity, yaw, animation and melee calls.
 */
export type SquadOrder = 'none' | 'follow' | 'hold' | 'charge';
export type SquadRole = 'fighter' | 'archer' | 'mage';
export type SquadPt = { x: number; z: number };

/** What an order means to a member: where it anchors, how far it strays, how far it sees. */
export type SquadStance = {
  leashM: number;
  aggroM: number;
  /** 0..1: how hard the member commits to its anchor (scales approach speed). */
  urgency: number;
  /** Cap on approach speed toward the anchor (m/s). */
  maxSpeed: number;
  /** Approach speed per metre of distance to the anchor. */
  catchUp: number;
};

import type { ChargeTuning } from './commands/charge';
import type { FollowTune } from './commands/follow';
import type { SquadHoldTuning } from './commands/hold';

export type SquadTuning = {
  stance: Record<SquadOrder, SquadStance>;
  /** Per-command tunables (commands/*.ts). */
  follow: FollowTune;
  hold: SquadHoldTuning;
  charge: ChargeTuning;
  walkSpeed: number;
  minKeepSpeed: number;
  jogSpeed: number;
  dodgeBurstMult: number;
  windupSec: number;
  ackSec: number;
  ackCloseM: number;
  arriveM: number;
  comfortM: number;
  keepUpRadiusM: number;
  maxAttackers: number;
  overcrowdPenalty: number;
  retargetSec: number;
  engageSlackM: number;
  interceptM: number;
  coverM: number;
  fallbackHp: number;
  fallbackRecoverHp: number;
  kiteM: number;
  kiteStepM: number;
  behindM: number;
};

export type SquadSelf = {
  id: number;
  x: number;
  z: number;
  yaw: number;
  hpFrac: number;
  ranged: boolean;
  speedScale: number;
  fightRange: number;
  /** Personal orbit around the hero (seeded and reseeded by the app). */
  orbitAngle: number;
  orbitR: number;
};

export type SquadThreat = { id: number; x: number; z: number };
export type SquadFriend = {
  id: number;
  x: number;
  z: number;
  hpFrac: number;
  ranged: boolean;
  /** Threat id this friend is fighting, -1 none. */
  focusId: number;
};

export type SquadPercept = {
  self: SquadSelf;
  hero: { x: number; z: number; yaw: number; down: boolean };
  order: SquadOrder;
  /** Member's anchor point: hero (follow/none), Hold line slot, or enemy cluster (charge). */
  anchor: SquadPt;
  /** Hold front facing (settled yaw when no threat is in view). */
  faceYaw: number;
  hornMove: number;
  threats: SquadThreat[];
  friends: SquadFriend[];
};

export type SquadMemory = {
  reactLeft: number;
  ackLeft: number;
  phaseT: number;
  focusId: number;
  retargetCd: number;
};

export type SquadIntent = {
  /** Point to move toward, null = stand. */
  go: SquadPt | null;
  speed: number;
  /** Absolute yaw to face; null = face the movement direction. */
  yaw: number | null;
  /** Threat id to fight, -1 none. */
  focusId: number;
  allowMelee: boolean;
  brace: boolean;
  /** Charge run: app applies rush obstacle avoidance instead of whiskers. */
  jog: boolean;
};

export type SquadCtx = {
  tune: SquadTuning;
  role: SquadRole;
  p: SquadPercept;
  mem: SquadMemory;
  out: SquadIntent;
};
