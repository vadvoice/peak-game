/** Combat Hopak: shared move types, tuning, and the data-driven move table. */

import type { HostileArchetype } from './types';

export type CombatState =
  | 'IDLE'
  | 'GROUND_COMBO'
  | 'LAUNCHER'
  | 'AIR_COMBO'
  | 'VAULT';

export type CombatAction = 'attack' | 'jump' | 'dodge';

export type ComboMoveId =
  | 'hopakKick'
  | 'hopakSweep'
  | 'spinKick'
  | 'butterflyKick'
  | 'launcher'
  | 'airKick'
  | 'airSpinKick'
  | 'airSlam'
  | 'vault';

/** Verb keys of the KayKit clips in `CharacterClips`. */
export type ComboClip = 'kick' | 'spinning2h' | 'chop' | 'dodgeForward';

/** Read-only combat vitals shared by the hero and hostiles. */
export interface CombatHealth {
  readonly hp: number;
  readonly maxHp: number;
  readonly isDead: boolean;
  /** Seconds left unable to act. */
  readonly hitstunTimer: number;
  /** Seconds left ignoring hits. */
  readonly invulnerableTimer: number;
}

/** What a connecting blow does to the target's body. */
export interface HitReaction {
  hitstunSec: number;
  /** Horizontal launch speed away from the attacker (m/s). */
  knockback: number;
  /** Vertical speed (m/s): up = launcher, down = spike, 0 = stay put. */
  launchVy: number;
  /** Float the target at hover gravity (air juggles). */
  stall?: boolean;
}

/** Force class of a kick: picks its hit-stop, shake and star count. */
export type HitWeight = 'light' | 'medium' | 'heavy';

/** Floating number style: plain, boosted, resisted, healing. */
export type CombatTextType = 'normal' | 'weak' | 'resist' | 'heal';

/** Moments that throw a ring of dust off the ground. */
export type GroundForce = 'jump' | 'launch' | 'slam';

export interface ComboHit extends HitReaction {
  weight: HitWeight;
  /** Progress range in which the overlap check runs. */
  activeWindow: readonly [startNorm: number, endNorm: number];
  damage: number;
  /** Overlap sphere: centre distance ahead of the hero, and radius. */
  reachM: number;
  radiusM: number;
  /** Min facing·toward-target; -1 hits all around. */
  arcDot: number;
}

export interface ComboMove {
  state: Exclude<CombatState, 'IDLE'>;
  /** Vault swaps this for the `Dodge_*` clip that matches its direction. */
  clip: ComboClip;
  /**
   * Clip seconds mapped to progress 0..1. `endAt` past the clip length holds
   * the last frame, so a full spin can finish before the cancel window.
   */
  startAt: number;
  endAt: number;
  /** Progress where windup ends / the strike pose is reached. */
  anticipationEnd: number;
  strikeEnd: number;
  /** Mixer time scale per phase. */
  timeScale: { windup: number; strike: number; recovery: number };
  /** Metres travelled between `anticipationEnd` and `strikeEnd`. */
  lungeM: number;
  /** Omit on evasive moves. */
  hit?: ComboHit;
  /** Follow-up on a buffered attack. Omit on finishers. */
  next?: ComboMoveId;
  launchesAirborne?: boolean;
  /** Dive on strike and hold the strike pose until ground contact. */
  slam?: boolean;
  /** Progress until which incoming hits are ignored. */
  invulnerableUntil?: number;
  /** Full `visualRoot` turns (signed). Must finish before the cancel window. */
  stunt?: {
    axis: 'pitch' | 'yaw' | 'roll';
    turns: number;
    from: number;
    to: number;
    /** Visual-only hop so the flip clears the ground. */
    liftM?: number;
  };
}

/** Per-tick facts the move machine reads. One instance is reused. */
export interface CombatContext {
  grounded: boolean;
  /** False while another committed verb owns the body. */
  canStart: boolean;
}

export const COMBAT_TUNING = {
  bufferSec: 0.15,
  /** Normalized progress where a buffered press cancels into the next move. */
  cancelWindow: { from: 0.55, to: 0.85 },
  /** Overlap blend into every move / back to locomotion. */
  blendSec: 0.08,
  exitBlendSec: 0.1,
  /** Slow-in: windup scale eases down to this fraction before the strike. */
  windupHang: 0.7,
  /** Slow-out: time scale right after contact, easing up to recovery. */
  contactScale: 0.8,
  lungeEaseK: 2,
  launchVelocity: 8.4,
  slamVelocity: 18,
  hoverGravityMul: 0.25,
  /** Vertical speed clamp on entering an air attack (m/s). */
  hoverVyMin: 0.5,
  hoverVyMax: 2.2,
  /** Yaw ease toward the stick during windup (1/s). */
  turnRate: 18,
  bankMaxRad: 0.35,
  /** Yaw rate (rad/s) that reaches full bank. */
  bankYawRateRef: 8,
  bankDamp: 14,
  /** Decay of an interrupted flip back to upright (1/s). */
  stuntSettleRate: 16,

  /** `CONFIG.hp` / `CONFIG.enemy` read these; archetype multipliers stay there. */
  hp: { hero: 100, enemy: 80 },
  /** Hostile blow before archetype and per-beat scales. */
  enemyDamage: 12,
  heroHitstunSec: 0.18,
  heroInvulnMs: 350,
  heroKnockback: 5,
  /** Stagger from saber / charge blows, which carry no `HitReaction`. */
  enemyStaggerMs: 350,
  enemyRespawnInvulnSec: 0.5,
  /** Struck props blink this long. Characters recoil instead. */
  hitFlashMs: 80,
  /** Struck characters jolt along the blow, then spring back. */
  recoil: { distanceM: 0.16, settleSec: 0.1 },
  /** Air kick connects: hero and target both float this long. */
  hoverStallSec: 0.28,
  death: { knockback: 7, launchVy: 5 },
  /** Hostile tell: a glint swells on the weapon tip; the opener freezes at its peak. */
  telegraph: {
    /** Windup fraction where the opener freezes. */
    pauseAt: 0.7,
    /** Windup fraction where the glint appears; full size at `pauseAt`. */
    glintFrom: 0.3,
    glintM: 0.55,
    /** Hostiles that can glint at once. */
    glintPool: 16,
    archetypes: {
      shieldGuard: { color: 0xffb020, pauseMs: 110 },
      twoHandBrute: { color: 0xff2a10, pauseMs: 170 },
      lightRaider: { color: 0x2fc4ff, pauseMs: 80 },
    } satisfies Record<HostileArchetype, { color: number; pauseMs: number }>,
  },
  juice: {
    /** `visualRoot` height factors; width follows as 1/sqrt(y) so volume holds. */
    squash: {
      stretchY: 1.22,
      slamY: 0.78,
      softLandY: 0.9,
      /** Hold at full impact; lighter landings hold proportionally less. */
      holdSec: 0.09,
    },
    /** Torso trails a flip or spin, then swings past it when the spin stops. */
    followThrough: {
      maxRad: 0.45,
      /** Spin rate (rad/s) that reaches `maxRad`. */
      fullSpinRate: 28,
      springHz: 4.5,
      damping: 0.4,
      /** Head swing on top of the chest. */
      headMul: 0.5,
    },
    /** Trauma is 0..1 and shakes by its square. */
    weights: {
      light: { hitstopMs: 40, trauma: 0.4, stars: 5, starM: 0.5 },
      medium: { hitstopMs: 47, trauma: 0.55, stars: 7, starM: 0.68 },
      heavy: { hitstopMs: 55, trauma: 0.8, stars: 10, starM: 0.95 },
    } satisfies Record<
      HitWeight,
      { hitstopMs: number; trauma: number; stars: number; starM: number }
    >,
    ground: {
      jump: { puffs: 8, radiusM: 0.7, trauma: 0, fovDeg: 0 },
      launch: { puffs: 12, radiusM: 1.1, trauma: 0.25, fovDeg: 4 },
      slam: { puffs: 18, radiusM: 2, trauma: 0.7, fovDeg: 4 },
    } satisfies Record<
      GroundForce,
      { puffs: number; radiusM: number; trauma: number; fovDeg: number }
    >,
    fovSpringHz: 3,
    fovDamping: 0.6,
    starSec: 0.32,
    puffSec: 0.45,
    puffM: 0.27,
    /** Slots allocated at boot; a full pool reuses its slots. */
    starPool: 64,
    puffPool: 56,
  },
  /** Floating damage / heal numbers. */
  text: {
    pool: 48,
    lifeSec: 0.9,
    popSec: 0.12,
    popPeak: 1.35,
    fadeSec: 0.3,
    driftM: 0.9,
    /** Random sideways offset (± screen px), so combos fan out. */
    jitterPx: 18,
    /** Camera distance drawn at scale 1; nearer / farther is clamped. */
    refDistanceM: 10,
    minDistanceScale: 0.75,
    maxDistanceScale: 1.15,
    /** Regen shows one number per this many HP. */
    healChunk: 6,
    types: {
      normal: { color: '#FFFFFF', scale: 1 },
      weak: { color: '#FFD84D', scale: 1.3 },
      resist: { color: '#9AA0A6', scale: 0.85 },
      heal: { color: '#5CE65C', scale: 1 },
    } satisfies Record<CombatTextType, { color: string; scale: number }>,
  },
  hud: {
    /** Fighting hostiles inside this range can own the target bar. */
    engageRadiusM: 7,
    /** Last hostile struck keeps the bar this long. */
    holdSec: 3,
    /** Empty bar lingers after a kill. */
    killLingerSec: 0.8,
  },
} as const;

export const COMBO_MOVES: Record<ComboMoveId, ComboMove> = {
  hopakKick: {
    state: 'GROUND_COMBO',
    clip: 'kick',
    startAt: 0,
    endAt: 0.933,
    anticipationEnd: 0.3,
    strikeEnd: 0.5,
    timeScale: { windup: 2.2, strike: 2.4, recovery: 1.7 },
    lungeM: 0.7,
    next: 'hopakSweep',
    hit: {
      weight: 'light',
      activeWindow: [0.38, 0.54],
      damage: 10,
      hitstunSec: 0.4,
      knockback: 2.4,
      launchVy: 0,
      reachM: 0.9,
      radiusM: 0.75,
      arcDot: 0.2,
    },
  },
  hopakSweep: {
    state: 'GROUND_COMBO',
    clip: 'spinning2h',
    startAt: 0,
    endAt: 1.2,
    anticipationEnd: 0.1,
    strikeEnd: 0.55,
    timeScale: { windup: 1.4, strike: 2.2, recovery: 2.4 },
    lungeM: 1,
    next: 'spinKick',
    hit: {
      weight: 'light',
      activeWindow: [0.12, 0.54],
      damage: 8,
      hitstunSec: 0.55,
      knockback: 3,
      launchVy: 0,
      reachM: 0,
      radiusM: 1.5,
      arcDot: -1,
    },
  },
  spinKick: {
    state: 'GROUND_COMBO',
    clip: 'kick',
    startAt: 0,
    endAt: 0.933,
    anticipationEnd: 0.3,
    strikeEnd: 0.5,
    timeScale: { windup: 2, strike: 2.4, recovery: 1.7 },
    lungeM: 1.3,
    next: 'butterflyKick',
    hit: {
      weight: 'medium',
      activeWindow: [0.36, 0.54],
      damage: 12,
      hitstunSec: 0.45,
      knockback: 4,
      launchVy: 0,
      reachM: 0.9,
      radiusM: 0.85,
      arcDot: 0,
    },
    stunt: { axis: 'yaw', turns: -1, from: 0.05, to: 0.5 },
  },
  butterflyKick: {
    state: 'GROUND_COMBO',
    clip: 'kick',
    startAt: 0,
    endAt: 0.933,
    anticipationEnd: 0.3,
    strikeEnd: 0.52,
    timeScale: { windup: 1.7, strike: 1.9, recovery: 1.5 },
    lungeM: 1.7,
    hit: {
      weight: 'heavy',
      activeWindow: [0.34, 0.54],
      damage: 18,
      hitstunSec: 0.6,
      knockback: 9,
      launchVy: 3.5,
      reachM: 0.8,
      radiusM: 1,
      arcDot: -0.2,
    },
    stunt: { axis: 'roll', turns: 1, from: 0.08, to: 0.54, liftM: 0.45 },
  },
  launcher: {
    state: 'LAUNCHER',
    clip: 'kick',
    startAt: 0,
    endAt: 0.933,
    anticipationEnd: 0.28,
    strikeEnd: 0.5,
    timeScale: { windup: 2, strike: 1.8, recovery: 1.6 },
    lungeM: 0.4,
    launchesAirborne: true,
    next: 'airKick',
    hit: {
      weight: 'medium',
      activeWindow: [0.34, 0.54],
      damage: 10,
      hitstunSec: 0.7,
      knockback: 1.2,
      launchVy: 10.5,
      reachM: 0.9,
      radiusM: 0.95,
      arcDot: 0,
    },
    stunt: { axis: 'yaw', turns: -1, from: 0.05, to: 0.54 },
  },
  airKick: {
    state: 'AIR_COMBO',
    clip: 'kick',
    startAt: 0,
    endAt: 0.933,
    anticipationEnd: 0.3,
    strikeEnd: 0.5,
    timeScale: { windup: 2.4, strike: 2.4, recovery: 1.8 },
    lungeM: 0.7,
    next: 'airSpinKick',
    hit: {
      weight: 'light',
      activeWindow: [0.36, 0.54],
      damage: 9,
      hitstunSec: 0.6,
      knockback: 1.6,
      launchVy: 2.4,
      reachM: 0.8,
      radiusM: 1.1,
      arcDot: -0.1,
      stall: true,
    },
  },
  airSpinKick: {
    state: 'AIR_COMBO',
    clip: 'kick',
    startAt: 0,
    endAt: 0.933,
    anticipationEnd: 0.3,
    strikeEnd: 0.5,
    timeScale: { windup: 2, strike: 2.2, recovery: 1.8 },
    lungeM: 0.9,
    next: 'airSlam',
    hit: {
      weight: 'medium',
      activeWindow: [0.34, 0.54],
      damage: 11,
      hitstunSec: 0.6,
      knockback: 1.6,
      launchVy: 2.4,
      reachM: 0.7,
      radiusM: 1.2,
      arcDot: -0.3,
      stall: true,
    },
    stunt: { axis: 'yaw', turns: -1, from: 0.05, to: 0.5 },
  },
  airSlam: {
    state: 'AIR_COMBO',
    clip: 'chop',
    startAt: 0.2,
    endAt: 1,
    anticipationEnd: 0.37,
    strikeEnd: 0.53,
    timeScale: { windup: 1.6, strike: 2.4, recovery: 1.4 },
    lungeM: 0.5,
    slam: true,
    hit: {
      weight: 'heavy',
      activeWindow: [0.38, 0.62],
      damage: 22,
      hitstunSec: 0.7,
      knockback: 5,
      launchVy: -14,
      reachM: 0.3,
      radiusM: 1.6,
      arcDot: -1,
    },
    stunt: { axis: 'pitch', turns: 1, from: 0.02, to: 0.5 },
  },
  vault: {
    state: 'VAULT',
    clip: 'dodgeForward',
    startAt: 0,
    endAt: 0.56,
    anticipationEnd: 0.08,
    strikeEnd: 0.52,
    timeScale: { windup: 1.2, strike: 0.9, recovery: 1.5 },
    lungeM: 3.4,
    invulnerableUntil: 0.5,
    /** Axis and sign follow the dodge direction at runtime. */
    stunt: { axis: 'pitch', turns: 1, from: 0.04, to: 0.54, liftM: 0.35 },
  },
};

/** Fails at boot on tuning that would pop a flip or skip a phase. */
export function assertComboMoves(): void {
  const { text, telegraph } = COMBAT_TUNING;
  if (!(text.pool > 0 && text.popSec > 0 && text.fadeSec > 0 && text.popSec + text.fadeSec <= text.lifeSec)) {
    throw new Error('COMBAT_TUNING.text: pop and fade must fit inside lifeSec');
  }
  if (!(telegraph.glintFrom >= 0 && telegraph.glintFrom < telegraph.pauseAt && telegraph.pauseAt < 1)) {
    throw new Error('COMBAT_TUNING.telegraph: glintFrom < pauseAt < 1');
  }
  const { squash, weights } = COMBAT_TUNING.juice;
  if (!(squash.stretchY >= 1 && squash.slamY > 0 && squash.slamY <= squash.softLandY && squash.softLandY <= 1)) {
    throw new Error('COMBAT_TUNING.juice.squash must stretch above 1 and squash below it');
  }
  for (const [id, w] of Object.entries(weights)) {
    if (!(w.hitstopMs >= 0 && w.hitstopMs <= 134 && w.trauma >= 0 && w.trauma <= 1)) {
      throw new Error(`COMBAT_TUNING.juice.weights.${id}: hitstop 0..134 ms, trauma 0..1`);
    }
  }
  const { from, to } = COMBAT_TUNING.cancelWindow;
  if (!(from > 0 && from < to && to <= 1)) {
    throw new Error('COMBAT_TUNING.cancelWindow must be ordered inside 0..1');
  }
  for (const [id, m] of Object.entries(COMBO_MOVES)) {
    const ordered =
      m.endAt > m.startAt &&
      m.anticipationEnd > 0 &&
      m.anticipationEnd < m.strikeEnd &&
      m.strikeEnd <= from;
    const scales = Object.values(m.timeScale).every((s) => s > 0);
    const stuntOk =
      !m.stunt ||
      (m.stunt.from < m.stunt.to &&
        m.stunt.to <= from &&
        Number.isInteger(m.stunt.turns));
    if (!ordered || !scales || !stuntOk) {
      throw new Error(`COMBO_MOVES.${id}: phases must finish before cancelWindow.from`);
    }
    if (m.hit) {
      const [start, end] = m.hit.activeWindow;
      // A slam cannot be cancelled in its dive, so its window may run past.
      const latest = m.slam ? 1 : from;
      if (
        !(start >= 0 && start < end && end <= latest) ||
        !(m.hit.damage > 0 && m.hit.radiusM > 0 && m.hit.hitstunSec > 0)
      ) {
        throw new Error(`COMBO_MOVES.${id}: invalid hit`);
      }
    }
  }
}
