/**
 * Brain tunables for Hostile units. Read by apps/game/src/units/hostileArchetype.ts and enemy.ts;
 * the state logic lives in packages/sim/src/brain/hostile. Numbers that already exist in CONFIG.enemy
 * stay there and are read from it.
 */
export const BRAIN_HOSTILE = {
  common: {
    /** Target re-pick cadence (s); a cached target is still dropped the moment it dies. */
    retargetSec: 0.25,
    /** A lured hostile stops walking this close to the noise point. */
    lureArriveM: 0.8,
    /** Alert braces while the hero is inside ringRadius plus this margin. */
    alertBraceMarginM: 0.6,
    /** Strike reach as a share of attackRange (a string starts inside this distance). */
    reachFrac: 0.95,
    /** Lost-track walk to the last-seen spot, as a share of moveSpeed. */
    searchSpeedMult: 0.8,
    /** Within this distance of the last-seen spot the hostile stops and looks. */
    searchArriveM: 1,
    /** Steering look-ahead added to the ring error while circling. */
    ringLookM: 0.5,
    /** Steering look-ahead while side-sliding off a stuck chase. */
    slideLookM: 2.5,
  },
  /** Stuck chase watchdog: desired speed, real speed floor, seconds to side-slide, seconds to give up home. */
  stuck: { desired: 0.4, speed: 0.12, slideSec: 0.55, homeSec: 1.15 },
  /** Shield guard: steps between the hero and a hurt packmate that stands within this distance of the hero. */
  guard: { interceptM: 4.5 },
  /** Two-hand brute: presses straight in to this ring. It never circles, hangs back or rests. */
  brute: { pressRingM: 1.1 },
  /**
   * Light raider: after a string it pulls out to pullOutRingMult × ringRadius for pullOutSec.
   * Hurt with no packmate within aloneM, it runs to the nearest packmate.
   */
  raider: { pullOutSec: 0.9, pullOutRingMult: 1.6, aloneM: 8 },
} as const;
