/** Brain tunables for Npc units (villager, militia). Read by packages/sim/src/brain/npc and apps/game. Plan: .claude/plans. */
export const BRAIN_NPC = {
  /** How fast a body turns to face its intent (1/s, eased per frame). */
  faceEase: 8,
  villager: {
    /** Hub activity rotations; each villager takes one, staggered by owner index. */
    schedules: [
      ['walk', 'blacksmith', 'walk', 'relax', 'horseCare'],
      ['relax', 'walk', 'horseCare', 'walk', 'blacksmith'],
      ['horseCare', 'walk', 'blacksmith', 'walk', 'relax'],
      ['walk', 'relax', 'walk', 'blacksmith', 'walk'],
      ['blacksmith', 'walk', 'horseCare', 'walk', 'relax'],
    ],
    staggerBaseSec: 0.35,
    staggerStepSec: 0.55,
    arriveR: 0.5,
    travelTimeoutSec: 12,
    retrySec: 0.9,
    stuckAbortSec: 1.6,
    stuckMoveEps: 0.04,
    /** A hostile body is a threat within this reach. */
    hostileReachM: 9,
    /** A noise blast (hero shout, cannon) is a threat within this reach, for noiseSec. */
    noiseReachM: 12,
    noiseSec: 2.5,
    fleeSpeed: 3.4,
    /** Flee until this far outside the threat's reach. */
    fleeMarginM: 3,
    /** Seconds with no threat near before a cowering villager resumes its cycle. */
    cowerClearSec: 4,
  },
  militia: {
    /** Foe in view within this range of the militia. */
    sightM: 14,
    /** Militia stays inside this radius of its post; foes beyond it are ignored. */
    leashM: 18,
    arriveR: 0.5,
    runSpeed: 4.2,
    /** Shout time before the engage starts. */
    alarmSec: 0.8,
    attackRangeM: 1.6,
    attackIntervalSec: 1,
    /** Down time before the militia gets back up at its post. */
    downSec: 8,
    /** Hub guard posts (world XZ). Placeholder positions: tune against the hub layout. */
    posts: [
      { x: -8, z: 58 },
      { x: 8, z: 58 },
    ],
  },
} as const;
