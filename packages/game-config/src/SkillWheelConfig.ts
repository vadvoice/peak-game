/**
 * Skill wheel: hold the key to open the wheel, flick to a slice, release to commit,
 * then trace that skill's constellation before its timer runs out. The game never pauses.
 * Times in s, distances in px (field size is a fraction of the shorter viewport side).
 * Design: docs/systems/skill-wheel.md.
 */
export const SKILL_WHEEL_TUNING = {
  /** Hold to open. Release commits the slice under the cursor (or cancels over the hub). */
  key: 'Tab',
  keyLabel: 'Tab',
  /** Slice order, clockwise from straight up. */
  order: ['horn', 'berserk', 'beacon'] as const,
  wheel: {
    /** Inside this radius the cursor is over the hub: releasing cancels. */
    deadzonePx: 56,
    /** Rim radius: the cursor is clamped here while selecting. */
    ringPx: 150,
  },
  trace: {
    /** Constellation radius as a fraction of min(viewport width, height). */
    fieldFrac: 0.3,
    /** Cursor within this distance of the next node counts as reaching it. */
    snapPx: 36,
    /** Gum: the target node is pulled toward the cursor by gain, capped at stretchMaxPx. */
    stretchGain: 0.4,
    stretchMaxPx: 28,
    /** Spring that drives the gum stretch (stiffness, damping). */
    springK: 260,
    springDamp: 14,
    /** Shake after a snap: peak offset and duration. */
    shakePx: 6,
    shakeSec: 0.28,
  },
  /** Particle pool size and burst counts. The pool is preallocated; nothing is spawned per frame. */
  particles: {
    max: 48,
    snapBurst: 6,
    activateBurst: 24,
    speedPx: 180,
    lifeSec: 0.5,
  },
  /** Constellation nodes in field units (-1..1). Shapes need not be exact; they must be memorable. */
  skills: {
    horn: {
      label: 'HORN',
      traceSec: 1.8,
      nodes: [
        [-0.8, -0.2],
        [0, 0.6],
        [0.8, -0.2],
      ],
    },
    berserk: {
      label: 'BERSERK',
      traceSec: 2.6,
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
      traceSec: 2.2,
      nodes: [
        [0, -0.8],
        [0.75, 0.1],
        [0, 0.8],
        [-0.75, 0.1],
      ],
    },
  },
} as const;

export type SkillWheelId = (typeof SKILL_WHEEL_TUNING.order)[number];
