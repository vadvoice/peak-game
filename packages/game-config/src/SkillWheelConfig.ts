/**
 * Skill wheel + ritual dance: hold the key to open the ring, flick to a slice, release to commit.
 * The skill's constellation then rises above the hero and the player dances its step sequence
 * (WASD or arrows). Each right step lights more of the constellation; one wrong step starts over.
 * The skill fires only on the last step. The game never pauses.
 * Times in s, distances in px. Design: docs/systems/skill-wheel.md.
 */
const SKILL_ORDER = ['horn', 'revenge', 'beacon', 'eagle'] as const;
/** Squad orders on the wheel: the same three as the command bar's order keys 1, 2, 3. */
const WHEEL_ORDER_IDS = ['follow', 'hold', 'charge'] as const;

export const SKILL_WHEEL_TUNING = {
  /** Hold to open the ring. Release commits the slice under the cursor (or cancels over the hub). */
  key: 'Tab',
  keyLabel: 'Tab',
  /** Skill slice order (the dance skills), clockwise from straight up. */
  order: SKILL_ORDER,
  /** Every wheel slice clockwise from straight up: the squad orders, then the skills. Digit keys 1..N pick by index. */
  slices: [...WHEEL_ORDER_IDS, ...SKILL_ORDER] as const,
  /** Liquid look (experiment, the one exception to the matte rule). Fill-surface wave amplitude (px) and speed (Hz), rim wobble on hover (px), hub wobble (px), fill-level ease (1/s). */
  liquid: {
    waveAmpPx: 4,
    waveHz: 0.9,
    rimWobblePx: 2.2,
    hubWobblePx: 2.5,
    levelEase: 5,
  },
  wheel: {
    /** Inside this radius the cursor is over the hub: releasing cancels. */
    deadzonePx: 78,
    /** Rim radius: the cursor is clamped here. */
    ringPx: 250,
    /** A hovered slice lifts outward by this much (px), eases in at this rate (1/s) and glows this wide (px). */
    hoverLiftPx: 10,
    hoverEase: 16,
    hoverGlowPx: 18,
  },
  /** Pick: after release the chosen slice jellies: it stretches along its radius and squashes across it, a quick damped wobble, then the ring closes. */
  pick: {
    sec: 0.36,
    /** Peak radial stretch (fraction of the radius), wobble decay (1/s) and wobble frequency (Hz). */
    stretch: 0.45,
    decay: 11,
    freqHz: 4.5,
  },
  /** Weight: the drawn ring cursor is a heavy spring that lags the real pointer. */
  weight: { cursorK: 150, cursorDamp: 13 },
  /** Opening: the ring winds up from `fromScale`, overshoots to full size and rotation settles from `spinRad` to 0. */
  open: { sec: 0.26, fromScale: 0.6, spinRad: -0.5 },
  /** Per skill: the constellation (nodes in -1..1, y down) and the dance, F/B/L/R steps. */
  skills: {
    horn: {
      label: 'HORN',
      steps: ['F', 'F', 'L', 'R'],
      nodes: [
        [-0.8, -0.2],
        [0, 0.6],
        [0.8, -0.2],
      ],
    },
    revenge: {
      label: 'REVENGE',
      steps: ['F', 'F', 'F', 'B', 'L', 'R', 'B'],
      nodes: [
        [-0.58, -0.07],
        [-0.04, -0.73],
        [0.56, -0.35],
        [0.47, 0.35],
        [0, 0.57],
      ],
    },
    beacon: {
      label: 'BEACON',
      steps: ['L', 'R', 'F', 'B', 'F'],
      nodes: [
        [0, -0.8],
        [0.75, 0.1],
        [0, 0.8],
        [-0.75, 0.1],
      ],
    },
    /** The Diving Eagle: a trident-shaped constellation (three prongs), danced as a dive: back, then up. */
    eagle: {
      label: 'EAGLE',
      steps: ['B', 'F', 'L', 'R', 'F'],
      nodes: [
        [-0.55, -0.7],
        [-0.55, 0],
        [0, 0.7],
        [0.55, 0],
        [0.55, -0.7],
      ],
    },
  },
  visual: {
    /** Constellation radius on screen (px) and its height above the hero's origin (m). */
    radiusPx: 96,
    /** Thickness of a lit link (px). */
    linePx: 3,
    headHeightM: 3.1,
    /** Unlit star size and alpha: the shape still to be danced. */
    ghostAlpha: 0.5,
    /** Seconds for a new segment to draw in, with a bright head moving along it. */
    segmentSec: 0.16,
    /** Node spring (stiffness, damping) and overshoot scale on arrival. */
    nodeK: 380,
    nodeDamp: 14,
    nodeOvershoot: 1.25,
    /** Halo radius in px of a lit star's soft sprite. */
    haloPx: 24,
    /** Breathing of the completed constellation: rate (Hz) and amplitude (0..1). */
    breatheHz: 1.4,
    breatheAmp: 0.25,
    /** Each newly lit node: seconds of the constellation's pulse and its scale kick (0..1). */
    pulseSec: 0.18,
    pulseAmp: 0.08,
    /** Step tooltips: a right step punches its cap to this scale, a miss shakes the row by tipShakePx. */
    tipPunchScale: 1.45,
    tipPunchSec: 0.22,
    tipShakePx: 6,
    /** Completed constellation: seconds it holds lit and breathing after the skill fires, before it collapses. */
    completeHoldSec: 0.6,
    /** Fire: seconds for the constellation to collapse to the hand, then a ring expands. */
    fireCollapseSec: 0.18,
    fireRingSec: 0.45,
    /** Fail: seconds for fractured segments to fade, and shake scale in px (0 disables). */
    failSec: 0.7,
    failShakePx: 3,
    /** Each correct step: a shockwave ring off the new rune. */
    stepRingSec: 0.4,
    stepRingPx: 52,
    /** How many step effects can overlap (pool size). */
    stepFxMax: 4,
    /** The next rune to dance: halo size and ring radius (px), pulse rate (Hz) and pulse depth (0..1). */
    focusHaloPx: 64,
    focusRingPx: 58,
    focusPulseHz: 1.6,
    focusPulseAmp: 0.3,
    /** Future runes: shimmer rate (Hz) and depth (0..1): a rune dims to (1 - depth) of its alpha and back. */
    futureShimmerHz: 0.9,
    futureShimmerAmp: 0.6,
    /** Light: bloom pulse strength on completion, on each step, and on fail (0..1) and point light intensity. */
    completeBloom: 0.9,
    stepBloom: 0.45,
    stepFlashSec: 0.25,
    failBloom: 0.3,
    handLightIntensity: 0,
    handLightDistM: 3,
    /** Particle pool size and burst counts. The pool is preallocated; nothing is spawned per frame. */
    sparkMax: 96,
    sparkBurstNode: 6,
    sparkBurstFire: 28,
    sparkSpeedPx: 160,
    sparkLifeSec: 0.5,
    sparkGravityPx: 220,
    /** Spark point size (px). */
    sparkPx: 4,
    /** Step tooltips above the action bar: key cap side and gap (CSS px), and the alpha of danced steps. */
    tipPx: 38,
    tipGapPx: 8,
    tipDoneAlpha: 0.18,
    /** How long a wrong step shows red on the tooltips. */
    tipMissSec: 0.45,
  },
  /** Dance sounds (apps/game/src/audio/danceSfx.ts). Gains are linear, times in s, pitches in Hz. */
  audio: {
    /** Quiet hum while dancing: gain, pitch, fade time. Stopped by fire or cancel. */
    humGain: 0.03,
    humHz: 98,
    humFadeSec: 0.08,
    /** Blip when the dance starts: gain, start and end pitch, length. */
    openGain: 0.16,
    openHz: [440, 880],
    openSec: 0.12,
    /** Step tick: gain, length, pitch per index (the last entry holds past the end) and per-step multiplier. */
    tickGain: 0.14,
    tickSec: 0.06,
    tickHz: [523, 659, 784, 988, 1175],
    tickStepMul: { F: 1.25, B: 0.8, L: 1, R: 1 },
    /** Dance complete: a fanfare chord, the note pitches (stacked, each `fanfareStaggerSec` after the last) and length. */
    fanfareGain: 0.16,
    fanfareHz: [523, 659, 784, 1047],
    fanfareStaggerSec: 0.05,
    fanfareSec: 0.8,
    /** Wrong step: low buzz. */
    wrongGain: 0.2,
    wrongHz: 110,
    wrongSec: 0.18,
    /** Progress > 0 on a miss: gain and length multiplier. */
    failProgressMul: 1.5,
    /** Dance left without firing: descending close tick, gain, pitch, length. */
    cancelGain: 0.12,
    cancelHz: [660, 330],
    cancelSec: 0.08,
    /** Ring open: a rising triangle chirp, gain, pitch sweep and length. */
    wheelOpenGain: 0.1,
    wheelOpenHz: [520, 780],
    wheelOpenSec: 0.1,
    /** Ring open clip (sub drop, `ui_wheel_appear_01`): gain on the ui bus. */
    wheelOpenClipGain: 0.5,
    /** Dance completes (spell lands): the time-slow drone clip, gain on the ui bus. */
    completeClipGain: 0.4,
    /** Pick reveal (the chosen slice opens): the sub drop bed, gain on the ui bus. Layers under the pick chime. */
    pickClipGain: 0.4,
    /** Hover entering a new slice: a short bright tick. */
    wheelTickGain: 0.06,
    wheelTickHz: 1400,
    wheelTickSec: 0.03,
    /** Pick: a two-note chime, gain, pitches, the gap before the second note and each note's length. */
    wheelPickGain: 0.14,
    wheelPickHz: [659, 988],
    wheelPickGapSec: 0.07,
    wheelPickSec: 0.22,
  },
} as const;

export type SkillWheelId = (typeof SKILL_WHEEL_TUNING.order)[number];
export type WheelOrderId = (typeof WHEEL_ORDER_IDS)[number];
export type WheelSliceId = (typeof SKILL_WHEEL_TUNING.slices)[number];
export type DanceStep = 'F' | 'B' | 'L' | 'R';
