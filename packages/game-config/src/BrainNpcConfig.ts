import { BRAIN_HOSTILE } from './BrainHostileConfig';
import { CONFIG } from './config';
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
    /**
     * Stuck watch, the enemy's values (BRAIN_HOSTILE.stuck): desired speed above which a walk counts, real speed below
     * which it is stuck, seconds stuck before the side-slide and before the goal is given up.
     */
    stuck: BRAIN_HOSTILE.stuck,
    /** Notice beat before a threat is reacted to: the enemy's alert linger. */
    alertLingerSec: CONFIG.enemy.duty.alertLingerSec,
    /** A walk that gets no closer to its waypoint for this long is given up (sliding is not progress). */
    noProgressSec: 3,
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
    /** Comic panic (castle village): the screamer's zigzag run, the hider's peeks. Acts are picked in sim villager.ts. */
    panic: {
      runSpeed: 4.6,
      zigzagHz: 1.6,
      zigzagRad: 0.9,
      peekEverySec: 2.4,
      peekSec: 0.7,
    },
    /**
     * Castle village jobs: one loop of post kinds per villager (kinds come from the village plan, see
     * scenarios castleSite/village.ts). Each loop ends at a home door.
     */
    professions: {
      farmer: ['farm', 'store', 'home'],
      smith: ['blacksmith', 'store', 'home'],
      woodcutter: ['chop', 'saw', 'store', 'home'],
      carrier: ['water', 'home'],
      trader: ['sacks', 'bridge', 'home'],
      elder: ['relax', 'water', 'home'],
    },
  },
  /** Wander brain (sim brain/npc/wander.ts) for mission travellers and wildlife: leash walk, idle, flee the hero. */
  wander: {
    /** Shared by every species profile. */
    arriveR: 0.4,
    fleeMarginM: 3,
    traveller: {
      walkSpeed: 1.1,
      /** Idle range (s) between walks. */
      idleSec: [3, 8],
      /** Goals are drawn inside this radius of home (m). */
      leashM: 14,
      /** The hero inside this reach (m) sends the body running. */
      fleeRadiusM: 5,
      fleeSpeed: 2.4,
    },
    /** Cow, horse, alpaca, donkey: slow, long grazing idles, small leash. */
    grazer: {
      walkSpeed: 0.45,
      idleSec: [6, 16],
      leashM: 6,
      fleeRadiusM: 7,
      fleeSpeed: 2,
    },
    /** Other wild animals: quick, short idles, skittish. */
    wildlife: {
      walkSpeed: 0.9,
      idleSec: [2, 6],
      leashM: 9,
      fleeRadiusM: 10,
      fleeSpeed: 3,
    },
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
