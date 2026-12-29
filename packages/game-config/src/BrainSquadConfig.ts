import { CONFIG } from './config';

/**
 * Squad brain tunables. Read by apps/game/src/ai/hostOrders.ts and passed into packages/sim/src/brain/squad.
 * Existing values point at CONFIG.party / CONFIG.orders; only new knobs are literals here.
 */
export const BRAIN_SQUAD = {
  /** Per-order stance: leash to the anchor, threat aggro radius, commitment, approach caps. */
  stance: {
    none: {
      leashM: CONFIG.party.looseLeash,
      aggroM: 6,
      urgency: 0.4,
      maxSpeed: CONFIG.party.looseMaxSpeed,
      catchUp: CONFIG.party.looseCatchUp,
    },
    follow: {
      leashM: CONFIG.party.keepUpRadius,
      aggroM: 10,
      urgency: 1,
      maxSpeed: CONFIG.party.formCatchUp,
      catchUp: CONFIG.party.followCatchUp,
    },
    hold: {
      leashM: 4,
      aggroM: 9,
      urgency: 1,
      maxSpeed: CONFIG.party.holdShuffle,
      catchUp: CONFIG.party.followCatchUp,
    },
    charge: {
      leashM: 30,
      aggroM: CONFIG.party.chargeAggroRadius,
      urgency: 1,
      maxSpeed: CONFIG.party.chargeJog,
      catchUp: CONFIG.party.followCatchUp,
    },
  },
  walkSpeed: CONFIG.party.formWalk,
  minKeepSpeed: CONFIG.party.formMinKeepSpeed,
  jogSpeed: CONFIG.party.chargeJog,
  dodgeBurstMult: CONFIG.party.chargeDodgeBurstMult,
  windupSec: CONFIG.party.chargeWindupSec,
  ackSec: CONFIG.party.orderAckSec,
  /** Ack step toward the hero only while further than this. */
  ackCloseM: 1.2,
  arriveM: CONFIG.party.followArriveRadius,
  comfortM: CONFIG.party.keepUpComfort,
  keepUpRadiusM: CONFIG.party.keepUpRadius,
  maxAttackers: CONFIG.party.chargeMaxAttackers,
  overcrowdPenalty: 4,
  retargetSec: CONFIG.party.chargeRetargetSec,
  /** Charge engage keeps fighting this far past reach before it jogs back in. */
  engageSlackM: 0.5,
  /** Charge target choice (commands/charge.ts): pull toward the hero, bonuses for a foe on the hero or on a hurt friend. */
  charge: {
    heroPullW: 0.5,
    heroThreatBonus: 3,
    hurtFriendBonus: 3,
    hurtFriendFrac: 0.5,
  },
  /** Fighter intercepts a threat this close to the hero or a ranged friend. */
  interceptM: 4.5,
  /** Fighter cover spot: this far from the hero toward the threat. */
  coverM: 2.2,
  /** Any member falls back below this hp fraction, returns above the recover fraction. */
  fallbackHp: 0.3,
  fallbackRecoverHp: 0.55,
  /** Archer backs off a threat closer than kiteM, one step of kiteStepM at a time. */
  kiteM: 3.2,
  kiteStepM: 1.8,
  /** Mage stands this far behind the hero. */
  behindM: CONFIG.party.holdRangedBackM,
  /** Hold line geometry. Arc centre is the hero point (lagged) and faces the threat cluster; ranged band sits rangedBackM behind it. */
  hold: {
    arcRadiusM: CONFIG.party.holdArcRadius,
    arcSpanRad: CONFIG.party.holdArcSpanRad,
    rangedBackM: CONFIG.party.holdRangedBackM,
    /** Wings bow back toward the hero by this fraction of arcRadiusM. */
    arcDepthFrac: 0.35,
  },
  /** Follow (escort) only: spot lag and intercept by role. */
  follow: {
    /** Extra metres off the escort spot: ranged members hang back. */
    lagM: { fighter: 0, archer: 1.2, mage: 2.2 },
    /** Only melee steps out to meet a threat on the hero. */
    intercept: { fighter: true, archer: false, mage: false },
  },
} as const;
