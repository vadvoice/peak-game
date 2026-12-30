/**
 * Birds and the Diving Eagle spell. The eagle model is `public/models/birds/eagle.glb` (static mesh,
 * wings are not bones). Sky birds are ambient; the Diving Eagle is the last skill-wheel slice (see
 * SKILL_WHEEL_TUNING.skills.eagle). Lengths in m, times in s, speeds in m/s. Design: docs/systems/eagle-spell.md.
 */
export const EAGLE_TUNING = {
  model: {
    url: '/models/birds/eagle.glb',
    /** Bone names and flap / fold axes of the skinned model (written by scripts/eagle/rig_eagle.py). */
    rigUrl: '/models/birds/eagle-rig.json',
    /** Standing height of the eagle mesh after load (m). Sky birds and the strike share it, scaled per use. */
    heightM: 0.9,
    /** Wing beat: each wing bone swings this far (rad) and at this rate (Hz) when flapping. */
    flapAmpRad: 0.75,
    flapHz: 2.4,
    /** Flight feel: the body bobs up on each downstroke by this share of standing height (0..1), and the tail sways by this angle (rad) when the rig has a tail bone. */
    flapBobShare: 0.035,
    tailSwayRad: 0.12,
    /** Gliding: the wing dihedral held when not beating (rad). */
    glideDihedralRad: 0.12,
    /** Fold stage: how far the wings rise (rad) at full fold. 0.5 gives a clean raised V; 1.0 crosses the wings over the back. No trident yet, see docs/systems/eagle-spell.md. */
    foldRad: 1.3746,
    /** Trident sweep: the second fold rotation (rad) that carries the wing tips forward after the raise. 0 = no sweep. */
    foldRad2: 1.1548,
  },
  sky: {
    /** Ambient birds in the air at once; each circles a point near the hero's spawn. */
    count: 3,
    /** Orbit radius range (m), altitude above the ground (m) and flight speed range (m/s). */
    orbitRadiusM: [18, 40],
    altitudeM: [7, 12],
    speedMps: [7, 11],
    /** Orbit centre drift radius (m): the flock slowly wanders, it never leaves the map. */
    centreDriftM: 60,
    /** Sky bird scale relative to model.heightM. */
    scale: 2.2,
    /** Share of the time a bird flaps (the rest it glides with wings level). */
    flapShare: 0.55,
  },
  /** Camera lift while the eagle is out: look-at height (m above the hero) and ease rate, so the circle and climb stay in frame. */
  camera: {
    lookAtM: 5.5,
    easeHz: 3,
  },
  strike: {
    /** Reach (m) to look for the nearest hostile from the hero; no hostile in reach: the strike lands ahead. */
    reachM: 40,
    fallbackAheadM: 12,
    /** Seconds between two casts once one lands. */
    cooldownSec: 6,
    /** Phases: approach (flies at the hero from `approachFromM` out), circle once above him, climb, fold, dive. */
    approachFromM: 45,
    approachAltM: 12,
    approachSec: 1.1,
    circleRadiusM: 3.5,
    circleAltM: 6,
    circleSec: 1.3,
    climbAltM: 32,
    climbSec: 0.4,
    foldSec: 0.28,
    /** Dive: from the apex to the target. The speed ramps up over diveSec (seconds to reach full speed on the path). */
    diveSec: 0.42,
    /** Eagle scale for the strike (relative to model.heightM). */
    scale: 1.3,
    /** Comet: trail puffs per second, puff life (s) and size (m). Head glow size (m). */
    trailRate: 90,
    trailLifeSec: 0.45,
    trailSizeM: 0.6,
    headSizeM: 1.4,
    /** Impact: blast radius (m), damage at the centre, share of the centre damage at the edge (0..1), knockback impulse. */
    blastRadiusM: 6.5,
    blastDamage: 420,
    blastEdgeShare: 0.5,
    blastImpulse: 16,
    /** Shockwave ring: seconds to expand, and bloom/trauma on impact (0..1). */
    shockSec: 0.55,
    shockRadiusM: 7.5,
    bloom: 1,
    trauma: 0.9,
    /** Sparks per impact, pool size and their life (s). */
    sparkCount: 80,
    sparkMax: 160,
    sparkLifeSec: 0.6,
  },
  /** Eagle sounds (apps/game/src/audio/eagleSfx.ts). Gains are linear, times in s, sweeps in Hz (start, end). */
  audio: {
    castGain: 0.3,
    approachGain: 0.16,
    /** Circle screech: two chirps of screechSec each, gain and pitch sweep. */
    circleGain: 0.2,
    screechHz: [1900, 2600],
    screechSec: 0.3,
    climbGain: 0.22,
    /** Fold build: tonal sweep over strike.foldSec. */
    foldGain: 0.2,
    foldHz: [330, 660],
    /** Dive whistle: sweep over strike.diveSec, rising toward impact. */
    diveGain: 0.3,
    diveHz: [380, 1900],
    /** Impact: blast, low thump and crack gains. */
    impactGain: 0.8,
    impactThumpGain: 0.5,
    impactCrackGain: 0.35,
  },
} as const;
