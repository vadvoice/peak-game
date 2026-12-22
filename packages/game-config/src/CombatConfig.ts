/** Combat Hopak: shared move types, tuning, and the data-driven move table. */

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
  }
}
