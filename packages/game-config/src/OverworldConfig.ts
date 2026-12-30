/**
 * Overworld map: the landing-page walk across the stylised Greater Ukraine.
 * Distances in world units (1 unit ≈ 1 map cell), speeds in units/s, times in s.
 * Map geometry and signal data live in apps/game/src/overworld/geo.ts.
 */
export const OVERWORLD_TUNING = {
  map: {
    /** The hero may roam this far from the map origin; beyond it lies the dark matter. */
    worldRadius: 94,
    /** Radius of the textured surrounding-lands disc. */
    surroundRadius: 108,
  },
  hero: {
    /** Standing height of the hero model on the map. */
    heightUnits: 1.8,
    walkSpeed: 3.2,
    sprintSpeed: 6.5,
    /** Distance travelled between footfalls; each one leaves a ripple on the map. */
    stepLength: 1.1,
    /** Turn rate toward the move direction (per second, exponential ease). */
    turnRate: 10,
  },
  /** Distance from the hero to a signal at which the answer prompt appears. */
  answerRange: 3.2,
  /** Dive into a signal before the battle loads: seconds, and the shorter version for reduced motion. */
  dive: { duration: 1.9, reducedDuration: 0.6 },
  /** Seconds the strip shows the win before returning to the map. */
  missionReturnDelay: 4,
  camera: {
    distance: 12,
    minDistance: 6,
    maxDistance: 26,
    height: 6.5,
    /** Look-at height above the hero (m). Raised so the sky flock sits in frame. */
    lookAtHeight: 3.5,
    /** Drag sensitivity, radians per pixel. */
    orbitPerPx: 0.006,
    /** Wheel zoom, units per wheel delta pixel. */
    zoomPerPx: 0.01,
  },
  darkMatter: {
    radius: 220,
    /** Vertical jelly wobble amplitude, units. */
    wobble: 0.35,
  },
  stars: {
    count: 1400,
    radius: 230,
  },
} as const;
