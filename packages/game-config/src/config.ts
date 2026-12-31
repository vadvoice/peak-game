import { COMBAT_TUNING } from './CombatConfig';
import type { GameConfig } from './types';

/**
 * Single editable surface for gameplay tunables.
 * Change numbers here — apps/api import this package; do not fork copies in apps.
 */
export const CONFIG = {
  player: {
    /** Invisible awareness ring; hostiles touch it with their own ring (see enemy.awarenessRingM). */
    awarenessRingM: 10,
    walkSpeed: 6.8,
    sprintSpeed: 11.5,
    /** Below this height the hero fell off the map: respawn at the last grounded spot. */
    voidY: -8,
    /** Stamina pool: sprint drains it; EXHAUSTED at 0 until it climbs back to staminaRecoverAt. */
    staminaMax: 100,
    staminaDrainPerSec: 22,
    staminaRegenPerSec: 18,
    /** Seconds after the last sprint step before regen starts. */
    staminaRegenDelaySec: 0.8,
    staminaRecoverAt: 30,
    /** Exhausted camera breath: amplitude (m) and rate (Hz). */
    staminaBreathM: 0.03,
    staminaBreathHz: 0.5,
    /** Camera trauma on EXHAUSTED and on the second wind (0..1). */
    staminaExhaustTrauma: 0.2,
    staminaRecoverTrauma: 0.08,
    /** Second-wind dust ring strength (0..1). */
    staminaRecoverDustPower: 0.7,
    jumpVelocity: 7.6,
    yawLerp: 12,
    /** half+radius keep total ≈ world.humanHeight (1.6); thinner radius for gate throats. */
    capsuleHalfHeight: 0.48,
    capsuleRadius: 0.32,
    /** Visual mesh height (capsule total ≈ 2*half + 2*radius). */
    eyeHeight: 1.4,
    jump: {
      plantMs: 100,
      airGravity: -18,
      landRecoverMs: 180,
    },
    dash: {
      tapWindowMs: 250,
      distance: 4.5,
      windupMs: 70,
      burstMs: 240,
      recoverMs: 90,
      easeK: 1.8,
      cooldownSec: 0.7,
      stretch: 0.18,
      wakeCount: 4,
    },
    tactile: {
      accelSec: 0.08,
      brakeSec: 0.1,
      pivotDot: -0.5,
      pivotDipMs: 33,
      pivotSquash: { x: 1.15, y: 0.85, z: 1.15 },
      coyoteSec: 0.12,
      jumpBufferSec: 0.12,
      jumpCutMul: 0.45,
      fallGravityMul: 1.7,
      doubleJumpVelocity: 7.2,
      doubleJumpFlipSec: 0.32,
      airDashMs: 180,
      airDashBrakeMs: 60,
      airDashSpeed: 18,
      airDashPitch: (25 * Math.PI) / 180,
      airDashStretch: { x: 0.84, y: 0.88, z: 1.28 },
      jumpAnticipationY: -0.08,
      apexVy: 0.85,
      apexStretch: { x: 1.08, y: 0.96, z: 1.08 },
      landImpactMin: 3,
      landImpactMax: 14,
      landSpringHz: 3.4,
      landSpringDamp: 0.52,
      strideM: 1.15,
      boneLeadRad: 0.2,
      headSpringHz: 4.6,
      headSpringDamp: 0.58,
      armSplayMax: 0.28,
      accelPitchMax: 0.16,
      runTimeScaleMin: 0.75,
      runTimeScaleMax: 1.45,
      /** Sprint only: static torso and head lean back baked into the sprint clip (rad). Overshoot scale too. */
      sprintLeanRad: 0.14,
      /** Sprint only: arm swing amplitude multiplier on the run clip's arm motion (1 = run). */
      sprintArmSwingMul: 1.6,
      /** Sprint only: arms spread outward, baked into the sprint clip (rad). */
      sprintArmSpreadRad: 0.12,
      /** Sprint only: leg stride multiplier on the run clip; longer steps, lower cadence. */
      sprintLegStrideMul: 1.2,
      /** Sprint only: upper clamp on the sprint clip playback rate. */
      sprintTimeScaleMax: 1.8,
      /** Sprint only: follow-through spring on the sprint blend (Hz, damping zeta). */
      sprintLagHz: 2.2,
      sprintLagDamp: 0.35,
      /** Sprint only: arm overshoot scale from the follow-through spring (rad). */
      sprintArmLagRad: 0.2,
      /** Exhausted only: chest and head pitch forward (rad), eased by a spring (Hz, damping zeta). */
      staminaExhaustLeanRad: 0.3,
      staminaExhaustHeadRad: 0.35,
      staminaExhaustHz: 1.4,
      staminaExhaustDamp: 0.55,
    },
  },
  camera: {
    fov: 55,
    distance: 10,
    height: 6.2,
    lookAtHeight: 1.05,
    pitchDefault: 0.36,
    pitchMin: 0.05,
    pitchMax: 0.62,
    zoomMin: 5.5,
    zoomMax: 14,
    orbitSensitivity: 0.0035,
    zoomSensitivity: 0.0025,
    followLerp: 9,
    recenterLerp: 3.5,
    collisionRadius: 0.25,
    collisionPadding: 0.4,
    dashLookLeadM: 1.1,
    dashLeadDecayMs: 150,
    /** Framing while the revenge giant is up (blended in over the transformation, out on return). */
    revenge: { distance: 16, height: 9, lookAtHeight: 2.4 },
    /** Inside the citadel: the camera comes in to these (never out), and the wall pull-in may reach closer. Starting guesses. */
    indoor: { distance: 4.5, height: 2.0, blockerMinM: 0.15 },
  },
  net: {
    /** Heroes per co-op room. */
    maxPlayers: 4,
    /** Server fixed step and client pose send rate. */
    tickHz: 30,
    patchRateMs: 50,
    /** Remote heroes render this far in the past. */
    interpDelayMs: 100,
    reconnectSec: 20,
    /** Server clamp; must stay above the dash peak. */
    maxSpeedMps: 40,
    /** Server clamp on each position axis. */
    boundM: 100,
    /** A jump larger than this between patches teleports instead of gliding. */
    snapM: 4,
    /** XZ offset from the pad's hero spawn, by seat. */
    spawnOffsets: [
      { x: 0, z: 0 },
      { x: 1.6, z: 0 },
      { x: -1.6, z: 0 },
      { x: 3.2, z: 0 },
    ],
    /** Recent ping samples the clock keeps; the best round trip among them wins. */
    clockSamples: 8,
    clockPingMs: 1000,
    /** Server range for a client's hit on a shared breakable: hero to prop centre, plus the prop's slack. */
    breakReachM: 3,
    /** Server keeps each hero's poses this long, and rewinds a hit's attack tick within it. */
    poseHistoryMs: 500,
    /** A hit's attack tick may not run this far ahead of the server clock (clock error). */
    hitClockSlackMs: 150,
    /** Reach slack on a server-checked melee hit (latency between the hero and the rewound pose). */
    hitSlackM: 0.6,
    /** A teammate holds revive this long, within reviveReachM of the downed hero. */
    reviveHoldSec: 2,
    reviveReachM: 2.5,
    /** Share of max HP a revived hero gets back. */
    reviveHpFrac: 0.5,
    /** All heroes downed: the room resets the shared world and stands them up, at most once per this many seconds. */
    allDownResetSec: 3,
  },
  /** Help requests: fihury beacon, sworn and toloka answers. The H decree is parked. Design: docs/design/help-requests.md. */
  help: {
    fihury: {
      /** Allies within this distance of the beacon can answer it. */
      radiusM: 14,
      /** The beacon burns out after this long if nobody answers in time. */
      lifeSec: 40,
      /** Kindling ritual before the beacon lights: embers gather, the hero raises their arms. */
      ritualSec: 1.4,
      /** The flame grows from a spark to full height over this long after it lights. */
      ignitionSec: 0.8,
    },
    /** Answer delay = base + distance * perMeter. Sworn allies skip the walk-up wait. */
    answer: {
      baseSec: 0.6,
      perMeterSec: 0.08,
      swornBaseSec: 0.15,
      /** Allies by seat that are sworn brothers to the hero. */
      swornCount: 2,
    },
    toloka: {
      /** Answers needed before the communal boon starts. */
      minAnswers: 2,
      /** Boon length once triggered. */
      boonSec: 8,
      /** Damage multiplier granted by the boon. */
      damageMult: 1.1,
    },
  },
  /** Support feedback look (horn, beacon, interact, loot sparkles). Visual only; no gameplay reads these. */
  visualSupport: {
    horn: {
      ringLifeSec: 0.7,
      ringMaxRadiusM: 9,
      ringGapSec: 0.12,
      bannerHeightM: 2.6,
      bannerLifeSec: 0.9,
      auraRadiusM: 1.1,
    },
    /**
     * Interact tooltip height (m). Pickup and chest: above the item's root. Villager: above
     * the ground, plus `villagerGapM` over `world.humanHeight` (head), not the body centre.
     * Cannon: above the lab ground (the trunnion).
     */
    interactTooltip: { pickupM: 0.5, chestM: 0.9, villagerGapM: 0.3, cannonM: 2.2, seatM: 1.1 },
    beacon: {
      beamHeightM: 26,
      beamRadiusM: 0.4,
      pulseRingMaxM: 4.5,
      pulseSec: 1.6,
      maxVisible: 3,
      flashHdr: 2.5,
      flameHdr: 1.2,
    },
    sparkle: {
      chestCount: 14,
      chestLifeSec: 0.7,
      pickupCount: 8,
      pickupLifeSec: 0.5,
      pickupRiseM: 0.18,
      pickupRiseSec: 0.3,
      pickupGlintSec: 1.1,
    },
  },
  physics: {
    gravity: -22,
    timestep: 1 / 60,
    /** Thinner KCC skin for precise holes; raise if mesh clips solids. */
    controllerOffset: 0.05,
    /** Fence rail short-axis half-thickness (m); landable with top cap. */
    railHalfThickness: 0.25,
    /** Flat cap on fence rails so jump can settle on top. */
    railCapHalfHeight: 0.08,
    /** Hollow wagon / cart wall plate half-thickness. */
    shellWallHalfThickness: 0.1,
    /** Trunk capsule — wide enough that low blocky canopies clip less. */
    trunkRadiusMin: 0.5,
    trunkRadiusMax: 0.85,
    /** Walk-on benches/crates (~0.55); barrels (~1.0) still need jump/hop. */
    autostepMaxHeight: 0.85,
    autostepMinWidth: 0.2,
    snapToGround: 0.85,
    characterMass: 80,
    shoveImpulse: 24,
  },
  combat: {
    saberRange: 2.2,
    saberConeDot: 0.25,
    saberDamage: 28,
    chargeDamage: 8,
    /** Ally and hired-hand sword pool; hero F / LMB runs COMBO_MOVES (CombatConfig). */
    meleeCycle: {
      resetSec: 1,
      stepEaseK: 1.8,
      oneHandSteps: [
        {
          id: 'kick',
          side: 'center',
          clip: 'kick',
          windupMs: 260,
          activeMs: 90,
          recoverMs: 340,
          stepDistanceM: 0.28,
          damageScale: 0.85,
          clipStrikeAt: 0.333,
          clipRecoverAt: 0.9,
          clipTimeScale: 1.281,
        },
        {
          id: 'punch',
          side: 'center',
          clip: 'punch',
          windupMs: 240,
          activeMs: 90,
          recoverMs: 280,
          stepDistanceM: 0.22,
          damageScale: 0.8,
          clipStrikeAt: 0.467,
          clipRecoverAt: 1.033,
          clipTimeScale: 1.946,
        },
        {
          id: 'chop',
          side: 'center',
          clip: 'chop',
          windupMs: 260,
          activeMs: 90,
          recoverMs: 81,
          stepDistanceM: 0.3,
          damageScale: 1,
          clipStrikeAt: 0.583,
          clipRecoverAt: 0.967,
          clipTimeScale: 2.242,
        },
        {
          id: 'sliceH',
          side: 'left',
          clip: 'sliceH',
          windupMs: 220,
          activeMs: 90,
          recoverMs: 487,
          stepDistanceM: 0.26,
          damageScale: 0.95,
          clipStrikeAt: 0.267,
          clipRecoverAt: 0.967,
          clipTimeScale: 1.214,
        },
        {
          id: 'sliceD',
          side: 'right',
          clip: 'sliceD',
          windupMs: 240,
          activeMs: 90,
          recoverMs: 159,
          stepDistanceM: 0.26,
          damageScale: 0.95,
          clipStrikeAt: 0.417,
          clipRecoverAt: 0.85,
          clipTimeScale: 1.738,
        },
        {
          id: 'stab1h',
          side: 'center',
          clip: 'stab1h',
          windupMs: 250,
          activeMs: 90,
          recoverMs: 541,
          stepDistanceM: 0.36,
          damageScale: 0.9,
          clipStrikeAt: 0.383,
          clipRecoverAt: 1.35,
          clipTimeScale: 1.532,
        },
        {
          id: 'jumpChop',
          side: 'center',
          clip: 'jumpChop',
          windupMs: 260,
          activeMs: 90,
          recoverMs: 99,
          stepDistanceM: 0.34,
          damageScale: 1.05,
          clipStrikeAt: 0.733,
          clipRecoverAt: 1.267,
          clipTimeScale: 2.819,
        },
      ],
    },
    fighterMeleeSteps: [
      {
        id: 'chop',
        side: 'center',
        clip: 'chop',
        windupMs: 260,
        activeMs: 90,
        recoverMs: 81,
        stepDistanceM: 0.3,
        damageScale: 1,
        clipStrikeAt: 0.583,
        clipRecoverAt: 0.967,
        clipTimeScale: 2.242,
      },
      {
        id: 'sliceH',
        side: 'left',
        clip: 'sliceH',
        windupMs: 220,
        activeMs: 90,
        recoverMs: 487,
        stepDistanceM: 0.26,
        damageScale: 0.95,
        clipStrikeAt: 0.267,
        clipRecoverAt: 0.967,
        clipTimeScale: 1.214,
      },
      {
        id: 'sliceD',
        side: 'right',
        clip: 'sliceD',
        windupMs: 240,
        activeMs: 90,
        recoverMs: 159,
        stepDistanceM: 0.26,
        damageScale: 0.95,
        clipStrikeAt: 0.417,
        clipRecoverAt: 0.85,
        clipTimeScale: 1.738,
      },
      {
        id: 'stab1h',
        side: 'center',
        clip: 'stab1h',
        windupMs: 250,
        activeMs: 90,
        recoverMs: 541,
        stepDistanceM: 0.36,
        damageScale: 0.9,
        clipStrikeAt: 0.383,
        clipRecoverAt: 1.35,
        clipTimeScale: 1.532,
      },
    ],
    holdBlockAttack: {
      windupMs: 250,
      activeMs: 90,
      recoverMs: 200,
      stepDistanceM: 0.18,
      damageScale: 1,
      clipStrikeAt: 0.275,
      clipRecoverAt: 0.45,
      clipTimeScale: 1.1,
    },
    allyPlantMs: 90,
    allyPlantSpeed: 0.55,
    /** Planted ally swing: blend from loco into the full-body clip, and back out after recover. */
    allyStrikeFadeIn: 0.08,
    allyStrikeFadeOut: 0.16,
    /** Ally hit reaction blend-in: short so the flinch lands on the hit frame. */
    allyHitFadeIn: 0.02,
    archerSteps: [
      {
        id: 'bowFlat',
        windupClip: 'bowDraw',
        releaseClip: 'bowRelease',
        windupMs: 600,
        activeMs: 90,
        recoverMs: 280,
        damageScale: 1,
        clipStartAt: 0,
        clipStrikeAt: 1.1,
        clipRecoverAt: 1.28,
        clipTimeScale: 1.833,
        releaseStrikeAt: 0.28,
        releaseRecoverAt: 0.72,
        releaseTimeScale: 1.4,
      },
      {
        id: 'bowLob',
        windupClip: 'bowDrawUp',
        releaseClip: 'bowReleaseUp',
        windupMs: 620,
        activeMs: 90,
        recoverMs: 300,
        damageScale: 1.05,
        clipStartAt: 0,
        clipStrikeAt: 1.1,
        clipRecoverAt: 1.28,
        clipTimeScale: 1.774,
        releaseStrikeAt: 0.3,
        releaseRecoverAt: 0.75,
        releaseTimeScale: 1.4,
      },
    ],
    mageSteps: [
      {
        id: 'magicRaise',
        windupClip: 'magicRaise',
        releaseClip: 'magicShoot',
        windupMs: 500,
        activeMs: 90,
        recoverMs: 260,
        damageScale: 1,
        clipStartAt: 0,
        clipStrikeAt: 0.84,
        clipRecoverAt: 1.18,
        clipTimeScale: 1.68,
        releaseStrikeAt: 0.3,
        releaseRecoverAt: 0.7,
        releaseTimeScale: 1.4,
      },
      {
        id: 'magicCast',
        windupClip: 'magicCast',
        releaseClip: 'magicShoot',
        windupMs: 300,
        activeMs: 90,
        recoverMs: 240,
        damageScale: 0.9,
        clipStartAt: 0,
        clipStrikeAt: 0.5,
        clipRecoverAt: 0.64,
        clipTimeScale: 1.667,
        releaseStrikeAt: 0.3,
        releaseRecoverAt: 0.7,
        releaseTimeScale: 1.4,
      },
      {
        id: 'magicCastLong',
        windupClip: 'magicCastLong',
        releaseClip: 'magicShoot',
        windupMs: 640,
        activeMs: 90,
        recoverMs: 300,
        damageScale: 1.15,
        clipStartAt: 0,
        clipStrikeAt: 1.15,
        clipRecoverAt: 1.5,
        clipTimeScale: 1.797,
        releaseStrikeAt: 0.3,
        releaseRecoverAt: 0.7,
        releaseTimeScale: 1.4,
      },
    ],
    squadRoles: {
      fighter: {
        maxHp: 48,
        damage: 9,
        range: 1.5,
        cooldown: 1,
        impulse: 6,
        projectileSpeed: 0,
      },
      archer: {
        maxHp: 36,
        damage: 7,
        range: 8,
        cooldown: 1.15,
        impulse: 3,
        projectileSpeed: 18,
      },
      mage: {
        maxHp: 32,
        damage: 8,
        range: 7,
        cooldown: 1.25,
        impulse: 2.5,
        projectileSpeed: 14,
      },
    },
    meleeMaxDy: 1.4,
    allyDamage: 9,
    allyCooldown: 1,
    allyRange: 1.5,
    allyConeDot: 0.2,
    allyImpulse: 6,
    allyEngageLeash: 2.2,
    /** Kozak HP — ~4 guard hits at enemy attackDamage 12. */
    allyMaxHp: 48,
    allyIFramesMs: 280,
    /** Damage multiplier while Hold brace / isGuarding. */
    allyGuardDamageScale: 0.35,
    mainCharacterIFramesMs: COMBAT_TUNING.heroInvulnMs,
    mainCharacterKnockback: COMBAT_TUNING.heroKnockback,
    heroKnockdown: COMBAT_TUNING.heroKnockdown,
    /**
     * Bow long axis is native Z. Identity keeps limbs on handslot +Z, which
     * is world-up in Running_HoldingBow / Draw / Release. z=π flips the −X
     * string toward the draw hand. Idle_A hangs the arm, so limbs read
     * across the body unless a later bow-idle clip raises the hand.
     */
    weaponGrip: {
      bowEuler: { x: 0, y: 0, z: Math.PI },
      staffEuler: { x: 0, y: 0, z: 0 },
      bowNockLocal: { x: -0.212, y: 0, z: 0 },
    },
    /** No stick held: a hero F / LMB swing turns to the nearest live hostile in reach within this cone (dot vs facing). -1 = any bearing: a 60° front cone left targets at the side unhit. */
    swingAimConeDot: -1,
    /** Added to the swing reach for that aim pick: hostile body radius, since the sphere tests the collider. */
    swingAimSlackM: 0.5,
  },
  dummy: {
    maxHp: 100,
    respawnSec: 4,
  },
  /** Stage 2c gate guard. Two attackers on a standing MainCharacter kill in ~6–7 s. */
  enemy: {
    maxHp: COMBAT_TUNING.hp.enemy,
    moveSpeed: 6.2,
    accel: 14,
    brake: 22,
    plantMs: 80,
    chainFadeSec: 0.1,
    /** Invisible awareness ring. Two rings touch (centres within the sum of both radii) → the hostile goes on alarm. */
    awarenessRingM: 10,
    /** Indicator above a hostile: yellow `!` on alarm, red flash on its windup. Off during strike, recover and stagger. */
    threatTip: { headM: 0.45, maxShown: 8 },
    leashRadius: 16,
    pursuit: { extraRadiusM: 8, lostSec: 3 },
    stringRestSec: 0.5,
    noiseLure: { radiusM: 12, sec: 4, speedMps: 2.4 },
    attackRange: 1.5,
    attackConeDot: 0.3,
    attackDamage: COMBAT_TUNING.enemyDamage,
    windupMs: 250,
    activeMs: 90,
    recoverMs: 380,
    attackClip: {
      clipStartAt: 0,
      clipStrikeAt: 0.583,
      clipEndAt: 0.967,
    },
    staggerMs: COMBAT_TUNING.enemyStaggerMs,
    maxAttackersOnMainCharacter: 2,
    maxAttackersOnAlly: 1,
    knockdownAttackerBonus: 1,
    knockdownReachMult: 1.5,
    openReachMult: 1.25,
    ringRadius: 2.8,
    hurtHpFrac: 0.35,
    hurtRingMult: 1.7,
    mainCharacterTargetBias: 0.75,
    allyPushback: 3.5,
    corpseSinkStartSec: 2.5,
    corpseDespawnSec: 3.5,
    capsuleHalfHeight: 0.4,
    capsuleRadius: 0.3,
    mass: 25,
    steerWhiskerAngleDeg: 40,
    steerWhiskerLength: 2.5,
    archetypes: {
      shieldGuard: {
        characterMesh: 'knight',
        shield: true,
        weaponKind: 'sword1h',
        flankBearingDeg: 90,
        attackClip: 'chop',
        canBlock: true,
        guardDamageScale: 0.35,
        guardBlockDot: 0.2,
        maxHpMult: 1,
        moveSpeedMult: 1,
        windupMsMult: 1,
        attackDamageMult: 1,
        meleeSteps: [
          {
            id: 'chop',
            clip: 'chop',
            windupMs: 300,
            activeMs: 90,
            recoverMs: 160,
            stepDistanceM: 0.22,
            damageScale: 0.4,
            clipStrikeAt: 0.583,
            clipRecoverAt: 0.967,
            clipTimeScale: 1.943,
          },
          {
            id: 'sliceH',
            clip: 'sliceH',
            windupMs: 250,
            activeMs: 90,
            recoverMs: 380,
            stepDistanceM: 0.2,
            damageScale: 0.3,
            clipStrikeAt: 0.267,
            clipRecoverAt: 0.967,
            clipTimeScale: 1.068,
          },
          {
            id: 'stab1h',
            clip: 'stab1h',
            windupMs: 250,
            activeMs: 90,
            recoverMs: 420,
            stepDistanceM: 0.3,
            damageScale: 0.3,
            clipStrikeAt: 0.383,
            clipRecoverAt: 1.35,
            clipTimeScale: 1.532,
          },
        ],
      },
      twoHandBrute: {
        characterMesh: 'knight',
        shield: false,
        weaponKind: 'axe2h',
        flankBearingDeg: 150,
        attackClip: 'stab2h',
        canBlock: false,
        guardDamageScale: 1,
        guardBlockDot: 1,
        maxHpMult: 1.25,
        moveSpeedMult: 0.94,
        windupMsMult: 1.22,
        attackDamageMult: 1.35,
        meleeSteps: [
          {
            id: 'stab2h',
            clip: 'stab2h',
            windupMs: 400,
            activeMs: 90,
            recoverMs: 160,
            stepDistanceM: 0.28,
            damageScale: 0.35,
            clipStrikeAt: 0.383,
            clipRecoverAt: 1.2,
            clipTimeScale: 0.958,
          },
          {
            id: 'slice2h',
            clip: 'slice2h',
            windupMs: 300,
            activeMs: 90,
            recoverMs: 200,
            stepDistanceM: 0.24,
            damageScale: 0.25,
            clipStrikeAt: 0.37,
            clipRecoverAt: 0.983,
            clipTimeScale: 1.233,
          },
          {
            id: 'chop2h',
            clip: 'chop2h',
            windupMs: 300,
            activeMs: 90,
            recoverMs: 420,
            stepDistanceM: 0.26,
            damageScale: 0.4,
            clipStrikeAt: 0.717,
            clipRecoverAt: 1.417,
            clipTimeScale: 2.39,
            knockdown: true,
          },
        ],
      },
      lightRaider: {
        characterMesh: 'rogue',
        shield: false,
        weaponKind: 'sword1h',
        flankBearingDeg: 180,
        attackClip: 'dualSlice',
        canBlock: false,
        guardDamageScale: 1,
        guardBlockDot: 1,
        maxHpMult: 0.72,
        moveSpeedMult: 1.08,
        windupMsMult: 0.78,
        attackDamageMult: 0.88,
        meleeSteps: [
          {
            id: 'dualSlice',
            clip: 'dualSlice',
            windupMs: 260,
            activeMs: 90,
            recoverMs: 160,
            stepDistanceM: 0.18,
            damageScale: 0.3,
            clipStrikeAt: 0.767,
            clipRecoverAt: 1.05,
            clipTimeScale: 2.95,
          },
          {
            id: 'kick',
            clip: 'kick',
            windupMs: 260,
            activeMs: 90,
            recoverMs: 220,
            stepDistanceM: 0.22,
            damageScale: 0.2,
            clipStrikeAt: 0.333,
            clipRecoverAt: 0.9,
            clipTimeScale: 1.281,
          },
          {
            id: 'dualChop',
            clip: 'dualChop',
            windupMs: 250,
            activeMs: 90,
            recoverMs: 160,
            stepDistanceM: 0.16,
            damageScale: 0.25,
            clipStrikeAt: 0.5,
            clipRecoverAt: 1.08,
            clipTimeScale: 2,
          },
          {
            id: 'dualStab',
            clip: 'dualStab',
            windupMs: 250,
            activeMs: 90,
            recoverMs: 320,
            stepDistanceM: 0.2,
            damageScale: 0.25,
            clipStrikeAt: 0.4,
            clipRecoverAt: 1.36,
            clipTimeScale: 1.6,
          },
        ],
      },
    },
    duty: {
      postSpeed: 0.85,
      patrolSpeed: 1.15,
      alertLingerSec: 0.55,
      // Reach at which a Charge ally sets a chasing hostile (the charge set); see enemyBrain stepChargeSet.
      chargeReactM: 6,
      posts: [
        {
          id: 'gate_throat_l',
          kind: 'post',
          x: -2.35,
          z: -25.5,
          faceYaw: 0,
          durationSec: [8, 14],
          exclusive: true,
        },
        {
          id: 'gate_throat_r',
          kind: 'post',
          x: 2.35,
          z: -25.5,
          faceYaw: 0,
          durationSec: [8, 14],
          exclusive: true,
        },
        {
          id: 'yard_front',
          kind: 'pace',
          x: -0.2,
          z: -26.5,
          faceYaw: -Math.PI / 2,
          durationSec: [4, 7],
        },
        {
          id: 'yard_approach',
          kind: 'skirmish',
          x: 0.9,
          z: -28.3,
          faceYaw: 0.4,
          durationSec: [3, 5],
        },
        {
          id: 'patrol_sw',
          kind: 'patrol',
          x: -12.05,
          z: -25.9,
          faceYaw: Math.PI / 2,
          durationSec: [3, 5],
        },
        {
          id: 'patrol_se',
          kind: 'patrol',
          x: 12.05,
          z: -25.9,
          faceYaw: -Math.PI / 2,
          durationSec: [3, 5],
        },
        {
          id: 'patrol_nw',
          kind: 'patrol',
          x: -12.05,
          z: -34.6,
          faceYaw: Math.PI / 2,
          durationSec: [3, 5],
        },
        {
          id: 'patrol_ne',
          kind: 'patrol',
          x: 12.05,
          z: -34.6,
          faceYaw: -Math.PI / 2,
          durationSec: [3, 5],
        },
        {
          id: 'patrol_backdoor',
          kind: 'patrol',
          x: 2.15,
          z: -35.05,
          faceYaw: Math.PI,
          durationSec: [3, 5],
        },
        {
          id: 'flank_w',
          kind: 'skirmish',
          x: -12.0,
          z: -28.0,
          faceYaw: 0.35,
          durationSec: [3, 5],
        },
        {
          id: 'flank_e',
          kind: 'post',
          x: 11.7,
          z: -28.15,
          faceYaw: -2.6,
          durationSec: [6, 11],
          exclusive: true,
        },
        {
          id: 'banner_watch',
          kind: 'lookout',
          x: -1.85,
          z: -25.45,
          faceYaw: Math.PI / 2,
          durationSec: [10, 16],
          exclusive: true,
        },
        {
          id: 'yard_drill',
          kind: 'drill',
          x: 0.3,
          z: -29.2,
          faceYaw: 0.15,
          durationSec: [5, 8],
          exclusive: true,
        },
      ],
      patrolRoute: [
        'patrol_sw',
        'patrol_nw',
        'patrol_backdoor',
        'patrol_ne',
        'patrol_se',
      ],
    },
  },
  /** Practice capsules removed from the strip. Hostiles are the skirmish targets. */
  encounter: {
    dummies: [],
    hostiles: [
      {
        x: -2.35,
        z: -25.5,
        archetype: 'shieldGuard',
        loadout: 'guard_round',
        duty: 'post',
        schedule: ['post', 'lookout'],
        homePostId: 'gate_throat_l',
      },
      {
        x: 2.35,
        z: -25.5,
        archetype: 'shieldGuard',
        loadout: 'guard_square',
        duty: 'post',
        schedule: ['post', 'patrol', 'patrol'],
        homePostId: 'gate_throat_r',
      },
      {
        x: -12.05,
        z: -25.9,
        archetype: 'shieldGuard',
        loadout: 'guard_spikes',
        duty: 'patrol',
        schedule: ['patrol'],
        homePostId: 'patrol_sw',
        followPatrolRoute: true,
      },
      {
        x: -0.2,
        z: -26.5,
        archetype: 'twoHandBrute',
        loadout: 'brute_axe',
        duty: 'pace',
        schedule: ['pace', 'post'],
        homePostId: 'yard_front',
      },
      {
        x: 11.7,
        z: -28.15,
        archetype: 'twoHandBrute',
        loadout: 'brute_sword2h',
        duty: 'post',
        schedule: ['post', 'drill'],
        homePostId: 'flank_e',
      },
      {
        x: -12.0,
        z: -28.0,
        archetype: 'lightRaider',
        loadout: 'raider_hooded',
        duty: 'skirmish',
        schedule: ['skirmish', 'patrol', 'patrol'],
        homePostId: 'flank_w',
      },
    ],
    banner: { x: 1.9, z: -23.2 },
    bannerYaw: -Math.PI / 2,
  },
  destructibles: {
    maxActiveShards: 24,
    shardCountMin: 4,
    shardCountMax: 6,
    sinkStartSec: 2.5,
    despawnSec: 4,
    shardImpulseScale: 0.75,
    shardMass: 2.5,
    linearDamping: 0.4,
    angularDamping: 1.2,
    maxBreaksPerSec: 12,
    shakeAmp: 0.065,
    /** Near-mesh pad so smashables are not fattened past the visible prop. */
    colliderScale: 1.02,
    burstRadialImpulseMin: 3.5,
    burstRadialImpulseMax: 9,
    burstUpImpulseMin: 1.2,
    burstUpImpulseMax: 4.5,
    propHitstopMs: 28,
    /** Anticipation squash frames before hide (ADR-003 rest scale). */
    breakSquashMs: 50,
    breakSquashY: 0.72,
    breakSquashXz: 1.18,
    /** Blow-axis squash depth on a non-fatal hit (fraction of rest scale). */
    hitSquashShare: 0.12,
    /** Perpendicular bulge as share of the blow-axis squash. */
    hitBulgeShare: 0.5,
    /** Settle spring omega (rad/s): higher returns to rest faster. */
    hitSettleOmega: 18,
    hitWobbleSec: 0.28,
    hitWobbleAmp: 0.12,
    /** Damage stage: colour lerp toward `damageTintColor` at hp 0 (scaled by lost hp). */
    damageTintMix: 0.45,
    /** Dirty, darkened tone (wood soot / dust) for the damage stage. */
    damageTintColor: 0x3a2f24,
  },
  /** Lab destruction pilot — docs/destruction/pilot.md budgets. */
  destructionPilot: {
    maxActiveDebris: 240,
    rubbleCap: 400,
    maxTreesFalling: 3,
    collapseReleasesPerFrame: 6,
    collapseStaggerSecMin: 0.3,
    collapseStaggerSecMax: 0.8,
    /** Pieces that lose their support drop: a nudge plus enough spin to topple a standing panel. */
    collapseDrop: { impulse: 0.5, toppleRadS: 0.9 },
    /** Topple prop (struck until its HP is gone, then swings about its base hinge). The kick speed is `collapseDrop.toppleRadS`. */
    topple: {
      /** Rest angle (rad): a full 90 degrees, the prop lies flat. */
      limitRad: Math.PI * 0.5,
      /** Spring pull toward the limit. */
      stiffness: 60,
      /** Damping; underdamped so it rocks once and settles. */
      damping: 9,
      /** Sleep when the angle error is below this (rad). */
      sleepRad: 0.01,
      /** Sleep when the spin is below this (rad/s). */
      sleepRadS: 0.05,
    },
    oakHitsToFellMin: 4,
    oakHitsToFellMax: 6,
    p95FrameMsBudget: 16.7,
    chips: { capacity: 800, lifeSec: 1.6 },
    /** Breaks farther than `farM` from the hero get chips only, no debris bodies. */
    chaos: { farM: 45, maxDelaySec: 0.3 },
    /** `fuseSec`: delay from a break to the blast. `burnSec`: a lit fuse before it breaks. People take `personDamage` and a launch that drops them back down. */
    keg: {
      radiusM: 5,
      damage: 200,
      impulse: 12,
      fuseSec: 0.12,
      burnSec: 3,
      lightHoldSec: 0.6,
      igniteReachM: 1.8,
      personDamage: 45,
      personHitstunSec: 0.6,
      personKnockback: 7,
      personLaunchVy: 5,
    },
    /** Modelled lab cannon: hits to wreck. Twice the barrel's 84: a solid iron and wood mass, six saber hits (28 each). */
    cannonHp: 168,
    /** Solid house furniture: hits to break, wood planks spawned on the break. */
    furniture: { hp: 60, planks: 6, shoveSlideM: 0.5 },
    rock: {
      damping: 0.3,
      barrel: { tiltRad: 0.22, omega: 20 },
      wall: { tiltRad: 0.025, omega: 30 },
      oak: { tiltRad: 0.07, omega: 13 },
      barrelSlideM: 0.13,
    },
  },
  /** Lab-only greybox cannon: carry, load, push, aim, fire. E is the only action key. */
  cannon: {
    /** Seconds of E-loading at the cannon before the ball is seated. */
    loadSec: 1.2,
    reachM: 3.0,
    postWallHp: 240,
    /** Hero speed multiplier while carrying a ball in both hands. */
    carrySpeedMul: 0.35,
    /** Cannon slide speed while pushing (W) along the barrel (m/s). */
    pushSpeedMps: 0.8,
    /** Barrel yaw chase rate while steered by the mouse on the push (deg/s). */
    turnRateDegPerSec: 40,
    /** Barrel traverse top speed while aiming (deg/s). Heavy: ramps up and brakes, see aimAccelDegPerSec2. */
    aimTurnRateDegPerSec: 25,
    /** Barrel acceleration and braking while aiming (deg/s^2). */
    aimAccelDegPerSec2: 60,
    /** One ratchet click per this many degrees of elevation or traverse. */
    detentDeg: 5,
    elevationDefaultDeg: 30,
    elevationMinDeg: 5,
    elevationMaxDeg: 70,
    /** Barrel elevation change while aiming (W/S), deg per second. */
    elevationRateDegPerSec: 14,
    /** Cannon pull speed (S) along the barrel, m/s. */
    pullSpeedMps: 0.8,
    /** Seconds of the pickup bend from the pile. */
    pickupSec: 1.3,
    /** Stoop strength 0..1 applied while carrying, pushing or pulling. */
    stoop: 1,
    /** Camera yaw offset from behind the barrel when aiming (deg, positive = right). */
    aimCamSideDeg: 35,
    /** Seconds of holding E while aiming before the fuse lights. Releasing early resets. */
    fireHoldSec: 0.8,
    /** Seconds from the linstock touch to the shot (fuse burns; a lit fuse cannot be cancelled). */
    fuseSec: 0.5,
    /** Barrel kick: carriage rolls back this far on fire (m). */
    recoilM: 0.35,
    /** Recoil roll time (s) before the carriage stays put. */
    recoilSec: 0.25,
    /** Camera trauma on fire, 0..1. */
    fireTrauma: 0.5,
    muzzleBloomPulse: 0.35,
    muzzleSpeed: 34,
    /** Preview samples and the spacing between them (s). */
    previewSteps: 40,
    previewDt: 0.05,
    maxAirSec: 4,
    /** Props the ball ploughs through before it bursts. */
    pierceMax: 4,
    /** Speed kept after each pierced prop (0..1). */
    pierceKeep: 0.6,
    /** Burst at the end of the flight: radius (m), damage and impulse at the centre. */
    impactRadiusM: 4.5,
    impactDamage: 300,
    impactImpulse: 14,
  },
  visualMelee: {
    sparks: {
      lifeMs: 260,
      speedMps: 3.4,
      sizeM: 0.075,
      gravityMps2: 9,
      ally: 2,
      light: 3,
      medium: 6,
      heavy: 10,
      finisher: 14,
    },
    puffPower: { ally: 0.35, light: 0.5, medium: 0.8, heavy: 1.2, finisher: 1.6 },
    finisher: { kickStrength: 0.8 },
  },
  juice: {
    hitstopMediumMs: 50,
    hitstopHurtMs: 50,
    hitstopKillMs: 60,
    shakeMeleeAmp: 0.12,
    shakeHurtAmp: 0.2,
    shakeKillAmp: 0.18,
    traumaLand: 0.28,
    traumaDecay: 8,
    shakeMaxM: 0.22,
    splatLifeMs: 220,
    trailFadeMs: 140,
    vignetteMs: 450,
    sparkCount: 10,
    sparkLifeMs: 180,
    ringExpandMs: 220,
    ringRadius: 1.15,
    postCoreVfxDelayMs: 34,
    dashWakeIntervalMs: 40,
    motion: {
      leanPitchMax: 0.12,
      bankRollMax: 0.1,
      yawRateRef: 4,
      damp: 12,
      strikeRecoverOvershoot: 1.22,
      breathAmp: 0.012,
      breathHz: 0.35,
      bobAmp: 0.035,
      bobHz: 1.7,
      jumpStretch: { x: 0.9, y: 1.15, z: 0.9 },
      landSquash: { x: 1.15, y: 0.85, z: 1.15 },
      squashRecoverMs: 150,
      landVyMin: 5,
      turnYawRate: 3.2,
      turnDustCooldownMs: 280,
    },
    command: {
      barkSquashMs: 120,
      barkStretchY: 1.16,
      barkSquashXZ: 0.88,
      hopStretchY: 1.1,
      hopSquashXZ: 0.94,
      hopLift: 0.08,
      hopStaggerMinMs: 20,
      hopStaggerMaxMs: 50,
      pulseMs: 350,
      pulseRadius: 2.4,
      hornPulseRadius: 4.2,
      pulsePool: 8,
      holdY: -0.1,
      holdPitch: 0.16,
      chargePitch: 0.28,
      hornTrauma: 0.25,
      hornSparkCount: 8,
      colorFollow: 0xe8c56a,
      colorHold: 0x6aa4d8,
      colorCharge: 0xd94a32,
      colorHorn: 0xffd56a,
    },
  },
  hp: {
    max: COMBAT_TUNING.hp.hero,
    regenPerSec: 6,
    regenDelaySec: 6,
    respawnInvulnSec: 1.5,
    respawnInputDelaySec: 0.8,
    hudHideDelaySec: 3,
    hudFadeSec: 0.4,
  },
  fog: {
    color: 0xc9a66a,
    density: 0.034,
  },
  /** Stream A — Sky.js + sun-linked Exp2 haze (warm amber; midground-readable density). */
  atmosphere: {
    fogColor: 0x8f7345,
    /** Thin Exp2 — depth cue without amber wall. */
    fogDensity: 0.01,
    backgroundMul: 0.5,
    sunLinkedFog: true,
    hazeHeightRefM: 12,
    hazeHeightMul: 0.55,
    /** Larger soft banks than three.js default 0.0002. */
    cloudScale: 0.000045,
    cloudSpeed: 0.00003,
    cloudCoverage: 0.62,
    cloudDensity: 0.9,
    /** Higher = lower/closer banks — readable in combat-cam sky band. */
    cloudElevation: 0.55,
    /** Sky bounce only — keep low so White plaster does not wash out. */
    environmentIntensity: 0.26,
  },
  /** Stream B — strip AABB + heightfield authoring. */
  landform: {
    /** Widened from 80 so the castle, its moat and its village fit on the west bench. */
    stripWidthM: 200,
    stripLengthM: 160,
    stripCenterZ: 10,
    cellsX: 120,
    cellsZ: 96,
    /** Multi-meter soft noise so mid/approach undulates (was 0.55 — reads flat). */
    noiseAmpM: 2.8,
    noiseFreq: 0.028,
    rollAmpM: 2.2,
    rollFreqX: 0.038,
    rollFreqZ: 0.024,
    pathHalfWidthM: 2.25,
    pathFeatherM: 2.0,
    /** Hire hub (~z=50) → fort yard (~z=-26) corridor stamp. */
    pathMinZ: -40,
    pathMaxZ: 58,
    riverDepthM: 2.0,
    riverHalfWidthM: 3.6,
    waterSurfaceOffsetM: 0.12,
    waterFlowMps: 0.9,
    waterStreakTileM: 4,
    overlookHeightM: 4.6,
    /** Perimeter mountain rim — blocks fall-off past strip AABB. */
    edgeRaiseHeightM: 12,
    edgeRaiseWidthM: 16,
    /** Forced AP overrides (WORLD-GEN L5/L7) — strip V0. */
    aps: {
      hireHub: { x: 0, z: 50 },
      fortYard: { x: 0, z: -26 },
      /** West ridge spine; matches overlook.trigger AABB center. */
      overlook: { x: -28, z: 28 },
    },
    hubStampInnerM: 20,
    hubStampOuterM: 30,
    fortStampInnerM: 18,
    fortStampOuterM: 24,
    slopeGrassCount: 360,
    slopeTreeCount: 48,
    slopeRockCount: 20,
    /** Garden fences + verge clutter only near hub/fort (not mid wilderness). */
    vergeSettlementRadiusM: 28,
    /** Path-edge X for Kenney fence rails (outside combat half-width). */
    vergePathEdgeM: 3.7,
  },
  /** Stream C — far hill/tree proxies outside the play ring (no physics). */
  distanceMass: {
    enabled: true,
    proxyStartM: 90,
  },
  /**
   * Stream E — overlook framing on landform west ridge (spine ≈ x=-28, z≈28).
   * AABB matches B’s overlookRaise footprint: X ∈ [−40,−16], Z ∈ [8, 48].
   */
  overlook: {
    enabled: true,
    distance: 16,
    height: 12,
    pitch: 0.55,
    fov: 62,
    trigger: {
      minX: -40,
      maxX: -16,
      minZ: 8,
      maxZ: 48,
    },
    blendInSec: 1.25,
    blendOutSec: 1,
  },
  visualPass: {
    colorJitterValue: 0.08,
    colorJitterWarm: 0.03,
    contactShadowOpacity: 0.45,
    contactShadowRadiusM: 0.6,
    contactShadowMax: 64,
    lightPoolOpacity: 0.18,
    lightPoolRadiusM: 2.6,
    nightDoorGlowOpacity: 0.3,
    nightDoorGlowRadiusM: 2.2,
    fireBoostDay: 1.22,
    fireBoostNight: 1.6,
    nightPoolMul: 1.8,
    /** Campfire's share of the night screen-space light pool (lanterns use 1). Flickers with the flame. */
    firePoolWeight: 1.5,
    lanternHeightM: 1.25,
    lanternBulbRadiusM: 0.09,
    lanternBulbIntensity: 3,
    /** Bulb centre in the lantern's own frame (m): inside the cage, under the cap. Height above the feet; forward from the model centre (+ = out from the wall). */
    lanternBulbHeightM: 0.23,
    lanternBulbForwardM: 0.8,
    lanternDoorOffsetM: 2.2,
    hitChromaPx: 3.5,
    hitShockwave: 0.035,
    hitVignette: 0.3,
    hitDurationSec: 0.32,
    groundDecalMax: 48,
    groundDecalRadiusM: 0.7,
    groundDecalLifeSec: 30,
    flipbookFps: 14,
  },
  visualMove: {
    ghostCount: 4,
    ghostSpacingSec: 0.055,
    ghostLifeSec: 0.26,
    ghostOpacity: 0.32,
    ghostTint: 0xd98a86,
    ghostWidthM: 0.75,
    ghostHeightM: 1.8,
    landPowerRefVy: 9,
    landPowerMax: 1.5,
    blobRadiusM: 0.42,
    blobPulse: 1.3,
    blobPulseSec: 0.22,
    blobAirMin: 0.55,
    blobAirHeightM: 1.5,
  },
  visualRanged: {
    tracerMax: 24,
    tracerLenM: 1.1,
    tracerWidthM: 0.07,
    tracerFadeSec: 0.12,
    tracerOpacity: 0.9,
    flashLifeSec: 0.04,
    flashScaleM: 0.42,
    smokeMax: 8,
    smokeLifeSec: 0.4,
    smokeScaleM: 0.3,
    smokeOpacity: 0.35,
    killKick: 0.5,
    arrowMarkScale: 0.45,
  },
  visualHorde: {
    maxLiveFx: 90,
    fleckShareOfCap: 0.75,
    deathPuffs: 7,
    deathPuffSizeM: 0.55,
    deathPuffLifeSec: 0.6,
    deathFlecks: 3,
    fleckSizeM: 0.1,
    fleckLifeSec: 0.7,
    allyDownPuffs: 3,
    /** 0 = off: the ground streak sat at the feet, so it never tracked the weapon swing. */
    chargeStreakMax: 0,
    chargeStreakLenM: 2.2,
    chargeStreakWidthM: 0.5,
    chargeStreakOpacity: 0.6,
    /** Additive, so the streak glows on dark ground instead of reading as a stain. */
    chargeStreakColor: 0xff2a2a,
    /** The streak sweeps out from the hostile over this long, then holds full length. */
    chargeStreakGrowSec: 0.12,
    /** Dust fan at the feet when a lunge starts (groundBurst, sprint force). 0 = off. */
    lungeDustPower: 1,
    /** Hostile blade arcs on the strike: a small pool, each arc follows its blade. */
    strikeArcPool: 4,
    strikeArcSizeM: 1.6,
    strikeArcLifeSec: 0.2,
    strikeArcOpacity: 0.85,
    /** Red blade trail, tied to the weapon: the enemy's swing identifier. Additive. */
    strikeArcColor: 0xff3324,
  },
  visualRevenge: {
    ritualColumnHeightM: 3.4,
    ritualColumnRadiusM: 0.55,
    ritualColumnOpacity: 0.5,
    ritualPulseHz: 2.5,
    scorchScale: 2.6,
    haloRadiusM: 1.5,
    haloOpacity: 0.4,
    haloPulseHz: 1.2,
    strikeKick: 0.5,
    /** Camera framing weight ease rate (1/s) toward the revenge framing and back. */
    cameraEaseHz: 2.5,
    smearSpanRad: 2.1,
    smearSweepRad: 1.4,
    smearSec: 0.3,
    smearLiftM: 1.1,
    smearPool: 4,
    /** Wind burst at the slam: charge radius (m), burst life (s), shell peak opacity, bloom pulse (strength, threshold). */
    windChargeRadiusM: 0.5,
    windBurstSec: 0.9,
    windShellOpacity: 0.7,
    windRibbons: 24,
    windSparks: 40,
    burstBloomStrength: 0.7,
    burstBloomThreshold: 0.85,
  },
  lights: {
    sunColor: 0xffb060,
    /**
     * Sole realtime light. 2.85+ blew KayKit White walls to HDR clip;
     * ~1.15 keeps golden rims without chalk + fog wall.
     */
    sunIntensity: 1.35,
    toneMappingExposure: 0.70,
    sunElevationDeg: 18,
    /**
     * From southeast (behind when facing fort/−Z). Prior −55 put the HDR sun
     * disc in the combat-cam upper frame and white-out the approach.
     */
    sunAzimuthDeg: 125,
    sunDistanceM: 48,
    shadowExtentM: 55,
    /** Penumbra softness in shadow-map texels (PCF disk radius; 1 = hard default). */
    shadowRadiusTexels: 3,
    /** Sun shadow map re-render cadence; sun/shadow frustum snaps to texels so it does not shimmer. */
    shadowRefreshHz: 30,
    shadowTint: 0x2e1c12,
    shadowTintAmount: 0.26,
    highlightTintAmount: 0.04,
    /**
     * Day bloom off — UnrealBloom runs pre-ACES and turns HDR Sky sun into white-out.
     * Pinpricks still read as warm emissives; night preset re-enables bloom.
     */
    bloomThreshold: 0.998,
    bloomStrength: 0.06,
    bloomRadius: 0.14,
    pinprickColor: 0xff7a28,
    pinprickIntensity: 2.2,
    pinprickRadiusM: 0.18,
    shaftCount: 8,
    shaftOpacity: 0.11,
    /** Depth-masked screen streaks from projected sun UV (not radial blur). */
    sunScreenRayIntensity: 0.09,
    motePoolSize: 120,
    /** Full hub→fort strip (160 m @ centerZ 10). */
    forestAirMaxZ: 90,
    forestAirMinZ: -75,
    /** Warm amber Fresnel edge on characters (static; not a second light). */
    characterRimColor: 0xffa040,
    characterRimStrength: 0.2,
    /** Night lantern light pools: warm falloff painted on surfaces around each bulb (screen-space, no realtime light). */
    lanternPoolStrength: 0,
    lanternPoolRadiusM: 3,
    /** S-curve on the grade, 0 = off. */
    contrastAmount: 0,
    /** Soft edge darkening in the grade pass, 0 = off. Pulls the eye to the centre. */
    vignetteAmount: 0.18,
    /** Grade saturation (1 = unchanged, below 1 = calmer colour). Applied in linear light, before the tone curve. */
    saturationAmount: 0.9,
    /**
     * Day = shipped golden-hour (mirrors flat fields). Night = cool low moon for
     * contrast; apply via `applyTimeOfDay` (dev `N`).
     */
    tod: {
      day: {
        sunColor: 0xffb060,
        sunIntensity: 1.35,
        toneMappingExposure: 0.70,
        sunElevationDeg: 18,
        sunAzimuthDeg: 125,
        shadowTint: 0x2e1c12,
        shadowTintAmount: 0.26,
        highlightTintAmount: 0.03,
        bloomThreshold: 0.998,
        bloomStrength: 0.06,
        bloomRadius: 0.14,
        shaftOpacity: 0.11,
        sunScreenRayIntensity: 0.09,
        fogColor: 0x8f7345,
        fogDensity: 0.01,
        environmentIntensity: 0.26,
        /** Soft golden haze — too-low turbidity sharpens a piercing sun disc. */
        skyTurbidity: 5.2,
        skyRayleigh: 1.45,
        characterRimStrength: 0.2,
        lanternPoolStrength: 0,
        contrastAmount: 0,
      },
      night: {
        /** Cool moonlight — low key, still walkable silhouettes. */
        sunColor: 0x98a8c4,
        sunIntensity: 0.5,
        toneMappingExposure: 0.52,
        sunElevationDeg: 16,
        sunAzimuthDeg: 125,
        shadowTint: 0x080c10,
        shadowTintAmount: 0.12,
        highlightTintAmount: 0.03,
        bloomThreshold: 0.94,
        bloomStrength: 0.18,
        bloomRadius: 0.26,
        shaftOpacity: 0,
        sunScreenRayIntensity: 0,
        fogColor: 0x1a2430,
        fogDensity: 0.024,
        environmentIntensity: 0.14,
        skyTurbidity: 2.2,
        skyRayleigh: 0.85,
        characterRimStrength: 0.55,
        lanternPoolStrength: 0.5,
        contrastAmount: 0.25,
      },
    },
  },
  party: {
    maxIncludingMainCharacter: 10,
    /** Stage 2 start: 4 allies (5 with MainCharacter); scale after playtest. */
    allyCount: 4,
    startRoles: ['fighter', 'fighter', 'archer', 'mage'],
    holdRangedBackM: 2.2,
    /** Orbit seeds for spawn/reform (not rear-rank Follow). Length ≥ hireable. */
    slotOffsets: [
      { x: -1.05, y: 0, z: -1.35 },
      { x: 0.85, y: 0, z: -1.7 },
      { x: -0.45, y: 0, z: -2.4 },
      { x: 1.25, y: 0, z: -2.15 },
      { x: -1.4, y: 0, z: -2.9 },
      { x: 0.2, y: 0, z: -3.1 },
      { x: 1.5, y: 0, z: -2.7 },
      { x: -0.9, y: 0, z: -3.5 },
      { x: 0.7, y: 0, z: -3.6 },
    ],
    capsuleHalfHeight: 0.4,
    capsuleRadius: 0.3,
    followMaxSpeed: 8.5,
    followCatchUp: 3.6,
    followArriveRadius: 0.45,
    looseLeash: 14,
    looseMaxSpeed: 4.2,
    looseCatchUp: 1.15,
    keepUpRadius: 6,
    keepUpComfort: 2.4,
    keepUpJitter: 0.95,
    keepUpReseedSec: 2.4,
    formWalk: 6.0,
    formCatchUp: 8.5,
    formMinKeepSpeed: 0.55,
    holdShuffle: 3.0,
    allyAccel: 16,
    allyBrake: 24,
    locoWalkSpeed: 0.45,
    locoRunSpeed: 5.78,
    /** Hero speed at which the run blends into the sprint clip. */
    locoSprintSpeed: 9.2,
    locoFadeSec: 0.18,
    locoAuthoredWalk: 2.2,
    locoAuthoredRun: 5.5,
    locoAuthoredStrafe: 5.0,
    locoTimeScaleMin: 0.65,
    locoTimeScaleMax: 1.55,
    locoAxisBias: 1.05,
    chargeJog: 5.4,
    chargeDodgeBurstMult: 0.65,
    orderReactBaseSec: 0.04,
    orderReactPerMeter: 0.028,
    orderReactJitterSec: 0.07,
    orderAckSec: 0.28,
    holdAnchorLagSec: 0.4,
    separationRadius: 1.12,
    separationStrength: 4.25,
    allySpeedScales: [0.92, 1.05, 0.88, 1.1, 0.95, 1.02, 0.9, 1.08, 0.97],
    allySlotLags: [0.15, 0.35, 0.55, 0.4, 0.5, 0.25, 0.6, 0.45, 0.7],
    holdSlotScale: 0.65,
    holdArcRadius: 3.2,
    holdArcSpanRad: 1.35,
    holdClusterRadius: 22,
    chargeSpeedMult: 1,
    chargeAggroRadius: 25,
    chargeWindupSec: 0.45,
    chargeMaxAttackers: 3,
    chargeRetargetSec: 0.25,
    chargeFallbackSec: 1.5,
    chargeMomentumBuildSec: 0.6,
    chargeMomentumDamageMult: 1.3,
    chargeSeparationScale: 0.72,
    chargeImpulse: 14,
    chargeContactRange: 1.35,
    /** Cooldown between Charge-body prop hits per ally (sec). */
    chargeContactCdSec: 0.35,
    /** Short hop onto PROP tops when Form/Charge is blocked (m/s). */
    npcHopVelocity: 6.2,
    /** Min blocked fraction of desired XZ before hop tries (0..1). */
    npcHopBlockedFrac: 0.55,
    /** Cooldown between NPC hops (sec). */
    npcHopCdSec: 0.85,
    /** Max PROP top height above feet that hop can clear (m). */
    npcHopMaxTopM: 1.15,
    chargeWhiskerAngleDeg: 40,
    chargeWhiskerLength: 2.5,
    /** M1: breadcrumb + choke-aware Follow. */
    trailSampleSpacing: 0.4,
    trailCapacity: 25,
    trailFarDistance: 6,
    trailAllySpacing: 0.85,
    chokeWidth: 2.2,
    openWidth: 4.5,
    chokeRayLength: 4,
    /** Ally corpse hold before despawn (frees hire slot). */
    allyCorpseDespawnSec: 6,
  },
  visualSquad: {
    followDiameterM: 2.6,
    followOpacity: 0.55,
    followLerpPerSec: 6,
    holdDiameterM: 2.2,
    holdPulseSec: 1.8,
    holdPulseAmp: 0.06,
    chevronLengthM: 1.8,
    chevronFlareScale: 1.45,
    chevronFlareSec: 0.22,
    chevronFadeSec: 1.1,
    toastPulseMs: 900,
    /** Order marker pops in: scale starts at popScale and eases to 1 over popSec. */
    popSec: 0.2,
    popScale: 1.35,
  },
  orders: {
    barkDurationMs: 1400,
    hornCooldownMs: 8000,
    hornBuffMs: 4000,
    hornChargeSpeedMult: 1.08,
    hornMeleeMult: 1.2,
    heroGesture: {
      plantMs: 70,
      recoverMs: 90,
      hornMoveLockSec: 1.15,
      reducedMotionScale: 0.65,
      follow: {
        clip: 'waving',
        timeScale: 1.2,
        endAtSec: 0.85,
        broadcastAtSec: 0.38,
      },
      hold: {
        clip: 'block',
        timeScale: 1.15,
        endAtSec: 0.42,
        broadcastAtSec: 0.18,
      },
      charge: {
        clip: 'dodgeForward',
        timeScale: 1.15,
        endAtSec: 0.34,
        broadcastAtSec: 0.14,
      },
      horn: {
        clip: 'magicRaise',
        timeScale: 1.6,
        endAtSec: 0.55,
        broadcastAtSec: 0.34,
      },
    },
  },
  /**
   * Interact-open iron loot chests (§1.8 / §4.10).
   * Three metal chests in an east-verge row (parallel to path −Z) — gold / light / heavy.
   * Row at x≈6 m: ~1.8 m east of dirt edge (path 4.5 m wide), outside verge fence (~3.7 m).
   * Spacing along Z: half-depth ~0.89 + rowGapM 0.35 → center pitch 2.13 m.
   */
  /**
   * Coin economy (per mission run, not saved). Coins come from gold chests; a villager hire and a beacon hire each cost hireCost.
   */
  economy: {
    startCoins: 0,
    startAllies: 0,
    chestCoins: 3,
    hireCost: 2,
    /** Flight time of one coin from a chest to the hero, and from the hero to a villager (s). */
    coinCollectSec: 0.45,
    coinPaySec: 0.4,
  },
  loot: {
    interactRadius: 2.4,
    pickupRadius: 2.0,
    rowGapM: 0.35,
    ejectDistanceM: 1.2,
    ejectDurationSec: 0.45,
    openDurationSec: 2.4,
    /** Cumulative phase ends as fractions of openDurationSec. */
    phaseEnds: [0.167, 0.271, 0.375, 0.583, 0.708, 1],
    chests: [
      { x: 6, z: 35.74, rotY: -Math.PI / 2, outcome: 'gold' },
      { x: 6, z: 37.87, rotY: -Math.PI / 2, outcome: 'gold' },
      { x: 6, z: 40, rotY: -Math.PI / 2, outcome: 'gold' },
      { x: 6, z: 42.13, rotY: -Math.PI / 2, outcome: 'weapon_light' },
      { x: 6, z: 44.26, rotY: -Math.PI / 2, outcome: 'weapon_heavy' },
    ],
    weapons: {
      light: {
        damageScale: 0.85,
        durationScale: 0.9,
        displayName: 'Bronze Saber',
      },
      heavy: {
        damageScale: 1.35,
        durationScale: 1.2,
        displayName: 'Bronze Axe',
      },
    },
  },
  spawn: {
    /** Hero sit slot south of the camp fire; y is capsule leftover. */
    mainCharacter: { x: -9, y: 1.5, z: 69.85 },
  },
  /**
   * South-hub campfire start. Village / well lie north (−Z) of the fire.
   * Hero sits south of the fire facing it; allies fill the remaining ring.
   */
  camp: {
    fire: { x: -9, z: 68 },
    sitRadiusM: 1.85,
    heroSit: { x: -9, z: 69.85, rotY: Math.PI },
    allySits: [
      { x: -7.241, z: 68.572, rotY: 4.3982 },
      { x: -7.913, z: 66.503, rotY: 5.6549 },
      { x: -10.087, z: 66.503, rotY: 0.6283 },
      { x: -10.759, z: 68.572, rotY: 1.8849 },
    ],
  },
  /** Heightfield macro paint + one tiling detail (runtime consumes; no second ground). */
  groundPaint: {
    grassColor: 0x5f7a38,
    earthColor: 0x9a7a48,
    pathColor: 0xb89858,
    bankColor: 0x6b5a3c,
    yardColor: 0xa68450,
    slopeRockColor: 0x7a7568,
    detailTileSize: 256,
    detailWorldScale: 2.5,
    detailStrength: 0.22,
    laneHalfWidthM: 1.4,
    edgeRimDarken: 0.22,
  },
  /** Near-camera short cover; paint carries the far grass read. */
  nearCover: {
    fullRadiusM: 18,
    fadeRadiusM: 40,
    maxInstances: 700,
    bladeHeightM: 0.28,
    castShadow: false,
    /** GPU tip sway amplitude (m); 0 under prefers-reduced-motion. */
    windAmpM: 0.04,
    /** Tip sway frequency (Hz). */
    windHz: 0.6,
  },
  /** Generated mission maps: grass, trees and rocks by density (world/generatedCover.ts). */
  generatedCover: {
    grassPerAreaM2: 0.035,
    treePerAreaM2: 0.006,
    rockPerAreaM2: 0.002,
    grassMinAccept: 0.6,
    treeMinAccept: 0.15,
    rockMinAccept: 0.15,
    bankShare: 0.5,
    bankInnerRatio: 1.15,
    bankSpanRatio: 2.2,
    settlementClearFactor: 1,
    treeRoadClearM: 3,
    treeSpacingM: 3.2,
    attemptsPerCount: 40,
    vergePerAreaM2: 0.004,
    vergeReachFactor: 1.6,
    vergeBandM: 4,
    vergeFenceShare: 0.35,
    /** Verge pieces: minimum centre-to-centre spacing (m), and clear distance (m) from the road's start-to-end line. */
    vergeMinSpacingM: 3,
    vergeWalkClearM: 3,
    /** Grass fill pass: grid cell size and the radius a grass plant must fall within (m), the cover rule's grid. */
    bareCellM: 10,
    bareRadiusM: 8,
    /** Grass fill pass: candidate draws per bare cell before the cell is left bare (blocked ground). */
    bareFillAttempts: 24,
  },
  /** Generated mission map budget (ground only; see check-generated-budget.mjs). Densities above are capped here. */
  generatedBudget: {
    drawCalls: 150,
    triangles: 360000,
    grassPerAreaM2Max: 0.035,
    treePerAreaM2Max: 0.006,
    rockPerAreaM2Max: 0.002,
    vergePerAreaM2Max: 0.004,
    /** Mission path only: sun shadow casters whose bounds lie beyond this distance (m) from the hero stop casting. */
    shadowCullM: 15,
  },
  /** Mission roads: bridges on fords, signposts by points of interest, paved loose stones before the gate (scenarios mission/features/roads.ts, build/roads.ts). */
  missionRoads: {
    /** Signpost: distance along the road from the point (m), and off the road edge (m). */
    signBackM: [6, 40],
    signOffM: [3, 5],
    signAttempts: 40,
    /** Fixed scan along the road when the random draws miss (m each way, 1 m steps). */
    signScanM: 60,
    /** Paved stretch: road arc length before the gate (m), and stone count. */
    pavedNearM: 6,
    pavedFarM: 20,
    stones: [10, 16],
    stoneAttempts: 6,
    /** Loose stones keep this gap from each other (m). */
    stoneGapM: 0.8,
    /** Rendered heights (m) of the shipped models; the builder fits each model to its height. */
    bridgeHeightM: 1.0,
    signHeightM: 1.4,
    stoneHeightM: 0.12,
  },
  /** Generated mission maps: farmland, forest and meadow between the points of interest (scenarios mission/features, build/features.ts). */
  missionFeatures: {
    /** Clear distance from spec objects, POI slots, garrison posts and the start. */
    pointClearM: 3,
    /** Clear space beyond a river bed. */
    riverMarginM: 1,
    /** Beyond a point of interest's footprint (yard). */
    yardMarginM: 4,
    /** Settlement radius = footprint diagonal + this pad. */
    settlementPadM: 6,
    /** Clear space kept between two placed footprints of different pieces (m). Used by features/rules.ts clearOf. */
    footprintGapM: 0.1,
    /** Ground crops are walked through, but a solid keeps this radius clear of each crop so trees and landmarks stay out of fields (m). */
    cropKeepOutM: 1.2,
    /** Clear space kept between any placed shape and the hero's spawn point (m). Checked by check-feature-overlap. */
    heroClearM: 2,
    /** Half thickness (m) of a fence panel across its run: fence_simple is 0.07 m deep at its model scale, fitted to 1.1 m tall. */
    fenceHalfThickM: 0.11,
    /**
     * Footprint radius (m) per placed piece, used by the overlap guard and check-feature-overlap. Estimates from the
     * shipped GLB bounds scaled to each piece's fitted height (heightsM / landmarks.heightsM). Ground cover (crops,
     * grass, plants) has no footprint: it is walked through. Pond discs use missionWater.pond.radiusM.
     */
    footprintM: {
      /** Fence panel: half the fitted length (fence_simple is 1 m long, 0.345 m tall, fitted to 1.1 m: about 3.2 m). */
      fence: 1.6,
      /** Tree trunk, the solid's collider. The canopy overhangs; the trunk is what the guard keeps apart. */
      tree: 0.5,
      /** Landmark pieces: circumscribed radius of the shipped GLB at its fitted height (corner distance, not the long half side alone). */
      mound: 2.4,
      stone: 1.7,
      stoneB: 1.0,
      wall: 1.1,
      rubble: 1.6,
      tent: 1.6,
      barrel: 0.55,
      sack: 1.05,
      wheelbarrow: 1.35,
      campfire: 1.0,
      /** Traveller on foot (human models, fitted to about 1.7 m). Estimate. */
      traveller: 0.8,
      peddler_cart: 0.9,
      /** Wildlife animal. Estimate: the Quaternius bounds are not Y-up, so no clean fit. */
      animal: 0.9,
      /** Signpost on the verge. Estimate (the sign model is not shipped yet). */
      sign: 0.3,
      /** Stone bridge on a ford. Estimate (the bridge model is not shipped yet). */
      bridge: 2.0,
      /** Loose road stone (rock_smallA / rock_smallB, fitted to missionRoads.stoneHeightM). */
      paved: 0.15,
      /** Lily pad (flat; radius from the pad width). */
      pad: 0.3,
    },
    farm: {
      count: [1, 3],
      attempts: 24,
      fieldHalfM: [7, 12],
      rowSpacingM: 2.6,
      pieceSpacingM: 2.4,
      fieldGapM: 6,
      minPieces: 10,
      /** Share of rows left fallow (dirt row). */
      fallowChance: 0.2,
      fenceChance: 0.6,
      /** Along the edge between panels: the fitted panel length (footprintM.fence x 2) plus footprintGapM, so ends do not double up. */
      fenceSpacingM: 3.3,
      roadClearM: 3,
    },
    forest: {
      count: [2, 4],
      clusterRadiusM: 9,
      treesPerCluster: [5, 10],
      /** Chance a cluster has an open clearing at its centre. */
      clearingChance: 0.5,
      clearingRadiusM: 6,
      treeSpacingM: 3.2,
      roadClearM: 6,
    },
    meadow: {
      count: [2, 4],
      patchRadiusM: 9,
      piecesPerPatch: [6, 14],
      pieceSpacingM: 1.2,
      roadClearM: 2,
    },
    /** Piece heights in metres (trees take the canopy range from `world`). */
    heightsM: { crop: 0.7, fence: 1.1, grass: 0.6, bush: 1.2 },
  },
  /** Generated mission water: ponds in the open (scenarios mission/features/water.ts, build/water.ts). */
  missionWater: {
    pond: {
      count: [0, 2],
      /** Disc radius (m). One size, so the planned piece needs no extra field. */
      radiusM: 3.5,
      attempts: 40,
      /** Clear space between the disc edge and the road edge (m). */
      roadClearM: 3,
      /** Clear space between the disc edge and the river bed edge (m). */
      riverClearM: 3,
      /** Two pond centres at least this far apart (m). */
      spacingM: 9,
    },
    /** Marsh: lily pads on a pond (scenarios mission/features/water.ts planMarshes). Only ponds get one. */
    marsh: {
      /** Chance that a pond gets a marsh (one roll per pond). Rarer than ponds. */
      chance: 0.35,
      /** Pads per marsh [min, max]. A marsh short of the minimum is dropped. */
      padCount: [4, 10],
      /** Pad centres lie within this radius of the pond centre (m). Keep it inside the pond disc. */
      radiusM: 2.4,
      /** Share of pads that use the large model (0 to 1). */
      largeChance: 0.4,
      /** Two pads at least this far apart (m). */
      spacingM: 0.9,
      attempts: 60,
      /** Rendered pad width (m) per model. The kit pads are flat, so they scale by width, not height. */
      padWidthM: { small: 0.42, large: 0.6 },
      /** Pad lift above the water surface (m), so it does not z-fight the disc. */
      liftM: 0.02,
    },
    /** Water surface height above the ground at the pond centre (m). */
    surfaceOffsetM: 0.05,
  },
  /**
   * Village hire hub (Stage 3 / P4) — irregular khutir facing the well.
   * House centers ≥12 m apart. Path |x| ≲ 3.5 stays open.
   * East crofts dropped: river bank at hub z failed the channel test.
   */
  /** Sit on a lab chair or stool: hold E beside it. `forwardM` shifts the sitter toward the seat front; `liftM` lifts the mesh above the floor (0: the sit clip carries the hips down). forwardM ≈ the hips' setback in Sit_Chair_Idle (the hips sit ~0.27 m behind the mesh origin), so the pelvis lands over the seat centre. Tune by eye. */
  seat: {
    holdSec: 0.6,
    reachM: 1.2,
    blendSec: 0.25,
    chair: { forwardM: 0.315, liftM: 0 },
    stool: { forwardM: 0.315, liftM: 0 },
  },
  hub: {
    well: { x: 0.6, z: 53.2 },
    // Placement to check on screen: east of the hub lane, clear of the well and the yard clutter.
    cannon: { x: 9, z: 24, yaw: 0, pile: { x: 10.6, z: 24 } },
    houses: [
      /** Nudged west from −14.2 so the maidan market keeps a roof walk gap. */
      { x: -14.8, z: 46.8, rotY: 1.1626 },
      { x: -15.0, z: 59.4, rotY: 1.9491 },
      /** Rechecked on the fort approach: off path, ≥12 m from west izba, clear of the relocated croft. */
      { x: -13.8, z: 34.4, rotY: 0.6536 },
      /** Nudged east from 12.4 so the chest row keeps ~1 m walk gap. */
      { x: 13.0, z: 44.2, rotY: -0.943 },
      /** Nudged west from 13.0 so the rotated footprint leaves the river bank. */
      { x: 10.8, z: 57.6, rotY: -1.9781 },
    ],
    landmarks: [
      /** Well maidan, west of path; |x|≥3.5 and footprint stays off the corridor. */
      { kind: 'market', x: -6.2, z: 53.2, rotY: 0.05 },
      /** Nudged west from −23.5 so the mill AABB clears west izba footprints. */
      { kind: 'lumbermill', x: -26.4, z: 51.5, rotY: 0.45 },
    ],
    farmPlots: [
      { x: -27.2, z: 43.2, rotY: -0.18 },
      { x: -27.6, z: 60.6, rotY: 0.28 },
      /** Relocated off the mill–rim squeeze (was −35.6, 51.4). */
      { x: -28.8, z: 34.0, rotY: 0.08 },
    ],
    /** Kenney plank rings around west farm beds; east walk gaps; off izba porches. */
    fences: [
      // South croft bed (−27.2, 43.2) — north gap toward mill lane
      { kind: 'planks', x: -29.0, z: 39.7, rotY: 0 },
      { kind: 'planks', x: -25.5, z: 39.7, rotY: 0 },
      { kind: 'planks', x: -30.8, z: 41.6, rotY: Math.PI / 2 },
      { kind: 'planks', x: -30.8, z: 45.0, rotY: Math.PI / 2 },
      { kind: 'planks', x: -23.6, z: 41.4, rotY: Math.PI / 2 },
      { kind: 'planks', x: -29.2, z: 46.7, rotY: 0 },
      // North croft bed (−27.6, 60.6) — south gap toward mill
      { kind: 'planks', x: -29.4, z: 64.1, rotY: 0 },
      { kind: 'planks', x: -25.9, z: 64.1, rotY: 0 },
      { kind: 'planks', x: -31.2, z: 62.2, rotY: Math.PI / 2 },
      { kind: 'planks', x: -31.2, z: 58.8, rotY: Math.PI / 2 },
      { kind: 'planks', x: -24.0, z: 62.3, rotY: Math.PI / 2 },
      { kind: 'planks', x: -29.5, z: 57.1, rotY: 0 },
      // West croft bed (−28.8, 34.0) — east gap toward mill; ring kept, shifted off rim
      { kind: 'planks', x: -30.6, z: 30.5, rotY: 0 },
      { kind: 'planks', x: -27.1, z: 30.5, rotY: 0 },
      { kind: 'planks', x: -30.6, z: 37.5, rotY: 0 },
      { kind: 'planks', x: -27.1, z: 37.5, rotY: 0 },
      { kind: 'planks', x: -32.4, z: 32.6, rotY: Math.PI / 2 },
      { kind: 'planks', x: -32.4, z: 35.6, rotY: Math.PI / 2 },
      { kind: 'planks', x: -25.2, z: 32.2, rotY: Math.PI / 2 },
    ],
    props: [
      { kind: 'bench', x: 4.6, z: 55.8, rotY: 2.4, height: 0.55 },
      { kind: 'anvil', x: 5.8, z: 50.4, rotY: -0.8, height: 0.75 },
      { kind: 'wagon', x: -6.0, z: 37.2, rotY: 0.2, height: 1.35 },
      { kind: 'stall', x: -6.4, z: 48.6, rotY: Math.PI / 2, height: 2.2 },
      { kind: 'stallCart', x: -6.2, z: 57.8, rotY: -Math.PI / 2, height: 1.5 },
      { kind: 'bucket', x: 3.3, z: 51.2, rotY: 0.2, height: 0.45 },
      { kind: 'farmCrateApple', x: -23.2, z: 44.6, rotY: -0.3, height: 0.55 },
      { kind: 'farmCrateEmpty', x: -23.4, z: 58.6, rotY: 0.4, height: 0.5 },
      { kind: 'barrelApples', x: -20.7, z: 53.4, rotY: 0.25, height: 0.95 },
      { kind: 'chair', x: 2.4, z: 58.9, rotY: 0.9 },
      { kind: 'stool', x: 2.2, z: 56.4, rotY: 0.3 },
    ],
    crops: [
      // South west bed
      { kind: 'dirtRow', x: -27.4, z: 42.4, rotY: -0.18, height: 0.08 },
      { kind: 'corn', x: -27.8, z: 43.0, rotY: -0.15, height: 1.15 },
      { kind: 'corn', x: -26.6, z: 43.6, rotY: 0.1, height: 1.2 },
      { kind: 'wheatA', x: -27.0, z: 44.0, rotY: 0.2, height: 0.65 },
      { kind: 'carrot', x: -26.4, z: 42.8, rotY: -0.35, height: 0.42 },
      // North west bed
      { kind: 'dirtRow', x: -27.8, z: 59.8, rotY: 0.28, height: 0.08 },
      { kind: 'wheat', x: -28.2, z: 60.4, rotY: 0.22, height: 0.85 },
      { kind: 'leafs', x: -27.0, z: 60.8, rotY: -0.2, height: 0.5 },
      { kind: 'turnip', x: -27.4, z: 61.4, rotY: 0.3, height: 0.4 },
      { kind: 'pumpkin', x: -28.4, z: 61.0, rotY: -0.4, height: 0.4 },
      { kind: 'melon', x: -26.8, z: 60.2, rotY: 0.15, height: 0.35 },
      // Far-west bed (now south-west croft)
      { kind: 'dirtRow', x: -29.0, z: 33.2, rotY: 0.08, height: 0.08 },
      { kind: 'wheat', x: -29.2, z: 34.0, rotY: 0.12, height: 0.9 },
      { kind: 'wheatA', x: -28.4, z: 34.4, rotY: 0.05, height: 0.7 },
      { kind: 'leafs', x: -28.6, z: 34.8, rotY: -0.18, height: 0.55 },
    ],
    /** Hireable Rogue NPCs (remaining slots to partyHireableMax). */
    villagerCount: 5,
    /** Ambient life NPCs (endless activity cycles; not hireable). */
    ambientCount: 3,
    wanderRadius: 16,
    interactRadius: 2.4,
    /** ~KayKit `Interact` length (1.3s) minus short fade — promotion after the beat. */
    hireCommitDelayMs: 1100,
    /** Hold E this long to hire a villager; a tap does nothing. Pickups and chests stay tap. */
    hireHoldSec: 0.6,
    walkSpeed: 1.35,
    /**
     * Stand poses clear of solid props (see hub.props). Walks stay in open
     * yards — avoid houses, market, farm, fences, stalls, camp sit ring.
     * horseCare uses wagon stand-in (no horse mesh in local kits).
     */
    activities: [
      {
        id: 'bench_west',
        kind: 'relax',
        x: 4.9,
        z: 55.2,
        faceYaw: 2.4,
        durationSec: [6, 12],
        exclusive: true,
      },
      {
        id: 'anvil_east',
        kind: 'blacksmith',
        x: 6.4,
        z: 49.8,
        faceYaw: -0.8,
        durationSec: [5, 10],
        exclusive: true,
      },
      {
        id: 'wagon_hitch',
        kind: 'horseCare',
        x: -6.6,
        z: 35.6,
        faceYaw: 0.2,
        durationSec: [5, 9],
        exclusive: true,
      },
      {
        id: 'walk_path',
        kind: 'walk',
        x: 0.3,
        z: 44.0,
        faceYaw: 0,
        durationSec: [1.4, 2.8],
      },
      {
        id: 'walk_yard_s',
        kind: 'walk',
        x: 2.0,
        z: 48.5,
        faceYaw: Math.PI * 0.15,
        durationSec: [1.4, 2.8],
      },
      {
        id: 'walk_yard_w',
        kind: 'walk',
        x: -3.8,
        z: 47.2,
        faceYaw: -0.4,
        durationSec: [1.4, 2.8],
      },
      {
        id: 'walk_maidan',
        kind: 'walk',
        x: -0.4,
        z: 56.4,
        faceYaw: 0.2,
        durationSec: [1.4, 2.8],
      },
      {
        id: 'walk_east_gap',
        kind: 'walk',
        x: 6.8,
        z: 52.6,
        faceYaw: Math.PI * 0.5,
        durationSec: [1.4, 2.8],
      },
      {
        id: 'walk_mill_lane',
        kind: 'walk',
        x: -20.4,
        z: 50.8,
        faceYaw: -Math.PI * 0.45,
        durationSec: [1.4, 2.8],
      },
    ],
  },
  /**
   * Enemy fort yard — closed rectangle on `landform.aps.fortYard`.
   * entry gateZ = −24; rearZ = −36.5; sides ±13.25.
   * Road entry south; backdoor gap on the north wall (2.4 m). Fence mesh ~6.30 m.
   */
  fort: {
    gateSouthOffsetM: 2,
    yardDepthM: 10.5,
    sideInsetM: 13.25,
    fenceSegmentSpanM: 6.3,
    entryGate: { x: 0, z: -24 },
    backdoor: { x: 0, z: -36.5, clearWidthM: 2.4 },
    spacing: {
      fenceLenM: 6.298,
      gateLenM: 5.329,
      fenceThickM: 0.545,
      minJointOverlapM: 0.05,
      maxJointOverlapM: 0.45,
      houseMinXM: -1.933,
      houseMaxXM: 2.821,
      houseMinZM: -3.569,
      houseMaxZM: 1.02,
      towerMinXM: -1.688,
      towerMaxXM: 1.688,
      towerMinZM: -3.113,
      towerMaxZM: 1.334,
      wellRadiusM: 1.382,
      buildingGapM: 0.45,
      palisadeClearM: 0.4,
      postClearM: 0.4,
    },
    palisade: [
      { kind: 'gate', x: 0, z: -24, rotY: Math.PI / 2, openGate: true },
      {
        kind: 'fence',
        x: -10.761,
        z: -24,
        rotY: Math.PI / 2,
        runScale: 0.893,
      },
      {
        kind: 'fence',
        x: -5.337,
        z: -24,
        rotY: Math.PI / 2,
        runScale: 0.893,
      },
      {
        kind: 'fence',
        x: 5.337,
        z: -24,
        rotY: Math.PI / 2,
        runScale: 0.893,
      },
      {
        kind: 'fence',
        x: 10.761,
        z: -24,
        rotY: Math.PI / 2,
        runScale: 0.893,
      },
      {
        kind: 'fence',
        x: -13.25,
        z: -27.031,
        rotY: 0,
        runScale: 1.046,
      },
      {
        kind: 'fence',
        x: -13.25,
        z: -33.419,
        rotY: 0,
        runScale: 1.046,
      },
      {
        kind: 'fence',
        x: 13.25,
        z: -27.031,
        rotY: 0,
        runScale: 1.046,
      },
      {
        kind: 'fence',
        x: 13.25,
        z: -33.419,
        rotY: 0,
        runScale: 1.046,
      },
      { kind: 'fence', x: -10.424, z: -36.5, rotY: Math.PI / 2 },
      { kind: 'fence', x: -4.349, z: -36.5, rotY: Math.PI / 2 },
      { kind: 'fence', x: 4.349, z: -36.5, rotY: Math.PI / 2 },
      { kind: 'fence', x: 10.424, z: -36.5, rotY: Math.PI / 2 },
    ],
    buildings: [
      { kind: 'well', x: 5.1, z: -27.4, rotY: 0.8 },
      {
        kind: 'house',
        x: -5.4,
        z: -29.5,
        rotY: 0,
        roofM: 3.6,
      },
      {
        kind: 'house',
        x: 7.4,
        z: -30.5,
        rotY: 0,
        heightScale: 0.92,
        roofM: 3.4,
      },
      {
        kind: 'watchtower',
        x: -9.5,
        z: -32.5,
        rotY: 0,
        roofM: 6.2,
      },
    ],
    banner: { x: 1.9, z: -23.2 },
    bannerYaw: -Math.PI / 2,
  },
  /**
   * Mid-strip forest wildlife (Quaternius UAA). Atmosphere only — see
   * docs/systems/fauna-behaviour-rules.md.
   */
  /** Castle siting rule: elevated keep, moat and bridge, small village. See docs/architecture/settlement-build-rules.md. */
  castleSite: {
    /** Minimum flat apron past the castle walls before the hill starts to rise (m). */
    apronMinM: 10,
    /** Minimum height the hill rises above the flat ground at its foot (m). */
    riseMinM: 5,
    /** Maximum height the hill rises above the flat ground at its foot (m). */
    riseMaxM: 10,
    /** Chosen rise for the strip castle hill (m); must sit between riseMinM and riseMaxM. */
    riseM: 9,
    /** Radius of the flat top carrying the castle (m from castle centre). Wide enough that the apron clears the corner towers on the narrowest bearing, and the palisade ring sits inside it. */
    flatTopM: 48,
    /** Radius where the hill meets the flat ground (m from castle centre). Far enough out that the slope averages about 20% at riseM. */
    hillFootM: 93,
    /** Lumpy slope: bump amplitude (m) across the hill's foot band, zero at the flat top and at the foot. */
    hillBumpM: 1.6,
    /** Water moat at the foot of the hill: ring radius, half width and depth (m). */
    moat: { radiusM: 98, halfWidthM: 3, depthM: 1.6 },
    /** Two watch towers flank the road midway between the bridge start and the palisade gate; spacing between them (m). */
    watchTowers: { spacingM: 16 },
    /** Lab castle flora: counts per kind (castleSite/flora.ts). Visual only; no colliders. */
    flora: { grass: 220, bushes: 22, flowerPatches: 12, flowersPerPatch: 6, mushroomGroups: 6, roadsideGrass: 60, roadsideFlowerPatches: 5 },
    /** Breakable fell-trees (the lab's oaks) around the castle: a count per ring, from the castle centre (castleSite/trees.ts). */
    trees: { rings: [{ radiusM: 58, count: 6 }, { radiusM: 72, count: 8 }, { radiusM: 106, count: 12 }, { radiusM: 116, count: 14 }], clearM: 6 },
    /** Hill stones sink this fraction of their height into the slope, so no base hangs on the uphill side. */
    rockSinkFraction: 0.35,
    /** Natural dressing beside the castle road: a band from fromM to toM (m from the castle centre), offsetM to either side of the road. Trees, rocks, grass and flowers use it. */
    roadside: { fromM: 46, toM: 88, offsetM: 10, treeStepM: 14, rockStepM: 11 },
    /** Half width of the bridge deck across the moat (m). */
    bridgeHalfWidthM: 2.2,
    /** Bridge deck starts this far from the castle centre, on the +z side (m). */
    bridgeStartM: 94,
    /** Bridge deck ends this far from the castle centre, on the +z side (m). */
    bridgeEndM: 102,
    /** Peasant houses in the village beyond the moat. */
    villageHouses: 3,
    /** Solid radius (m) a village house takes for villager lanes: villagers keep this far off the walls. */
    villageHouseRadiusM: 2.4,
    villageHouseHalfM: { x: 2, z: 3 },
    /** Village centre in absolute lab coordinates (m): the peasants' spawn point. */
    villageCentre: { x: -6, z: -35 },
    /** Site outline wobble (see CastleSiteConfig.outlineAmp). Keeps the apron and the moat ring clear at every bearing. */
    outlineAmp: { h2: 0.035, h3: 0.02, h5: 0.01 },
    /**
     * Round palisade on the castle's flat top, on the castle side of the bridge: fence runs on a circle with one
     * gate on the bridge bearing. The circle sits outside the castle walls and inside the flat-top edge (see castleSite/palisade.ts).
     */
    palisade: {
      /** Ring radius from the castle centre (m). */
      radiusM: 40,
      /** One fence run's length along its own axis (m): Fence_Sections.gltf z span times the run scale. */
      runLengthM: 25.2,
      /** Gate opening on the bridge bearing (m): the wood gate's width at its runtime scale. */
      gateWidthM: 5.2,
    },
    /** Frame the authored yard, village and garrison data is drawn in: the castle centre they were placed at. The planner shifts them to the real centre. */
    reference: { x: 3, z: -150 },
    /** Seed for the seeded layers (rocks, flora). The same seed gives the same site. */
    seed: 0x9e37,
    /** Castle ring: half-size to the tower centres (m), wall piece pitch (m), pieces per side, and the back wall's plinth lift (m). */
    ring: { halfM: 18.4, pieceM: 3.2, sidePieces: 9, backLiftM: 0.8 },
    /** The castle road, south of the castle: from outerM to innerM (m from the castle centre, toward the hero). Paint half width; keepClearM more stays free of trees, flora and stones. */
    road: { outerM: 144, innerM: 20, halfWidthM: 2.2, keepClearM: 1.5 },
    /** Keep-clear margins (m): plants keep this far from points, castle fence runs, the palisade band, the moat band, fields and the bridge. */
    keepClear: { pointM: 3.5, fenceM: 4, palisadeBandM: 2.5, moatMarginM: 1, fieldMarginM: 1, bridgeM: 1.5 },
    /** Hill stones (labHillRocks): count, the bearing gap at the bridge (rad), kit count, stretch and height ranges (m), clearance from watch towers (m), inset from the flat top and hill foot (m), roadside jitter (m). */
    rocks: {
      count: 34,
      bridgeClearRad: 0.22,
      kitCount: 9,
      stretch: { min: 0.7, max: 1.5 },
      heightM: { min: 2, max: 7 },
      towerClearM: 6,
      hillInsetM: 1,
      roadsideJitterM: { x: 2, z: 3 },
    },
    /** Garrison routines: act durations by kind (s); firepit seat ring radius (m); corner lookout offset past the tower centre (m); watch lookout offset toward the castle (m). */
    garrison: {
      durationSec: {
        post: [4, 8],
        pace: [2, 4],
        lookout: [6, 12],
        patrol: [0.6, 1.4],
        sit: [20, 40],
        forge: [5, 10],
        drill: [4, 8],
        trade: [5, 9],
        tend: [5, 9],
      },
      firepitSeatRadiusM: 2,
      cornerLookoutM: 6,
      watchLookoutM: 4,
    },
  },
  fauna: {
    maxCount: 14,
    minForestWildness: 0.45,
    hubLivestockRadiusM: 22,
    walkSpeed: 1.6,
    gallopSpeed: 5.5,
    fleeRadiusM: 9,
    fleeClearRadiusM: 14,
    leashRadiusM: 7,
    idleSec: [2.2, 5.5],
    eatSec: [2.5, 5],
    eatChance: 0.32,
    walkTimeoutSec: 8,
    species: {
      deer: {
        heightM: 1.48,
        capsuleHalfHeight: 0.38,
        capsuleRadius: 0.31,
        temperament: 'prey',
      },
      stag: {
        heightM: 2.0,
        capsuleHalfHeight: 0.52,
        capsuleRadius: 0.42,
        temperament: 'prey',
      },
      fox: {
        heightM: 0.62,
        capsuleHalfHeight: 0.2,
        capsuleRadius: 0.18,
        temperament: 'canine',
        leashRadiusM: 5.5,
      },
      wolf: {
        heightM: 1.1,
        capsuleHalfHeight: 0.34,
        capsuleRadius: 0.26,
        temperament: 'canine',
        walkSpeed: 1.75,
        gallopSpeed: 6.2,
      },
      husky: {
        heightM: 0.7,
        capsuleHalfHeight: 0.25,
        capsuleRadius: 0.23,
        temperament: 'canine',
        leashRadiusM: 6,
      },
      shiba: {
        heightM: 0.54,
        capsuleHalfHeight: 0.18,
        capsuleRadius: 0.16,
        temperament: 'canine',
        leashRadiusM: 4.5,
      },
      cow: {
        heightM: 1.64,
        capsuleHalfHeight: 0.55,
        capsuleRadius: 0.46,
        temperament: 'livestock',
        walkSpeed: 1.0,
        gallopSpeed: 3.8,
        leashRadiusM: 5,
        eatChance: 0.55,
      },
      horse: {
        heightM: 2.2,
        capsuleHalfHeight: 0.73,
        capsuleRadius: 0.51,
        temperament: 'livestock',
        walkSpeed: 1.25,
        gallopSpeed: 4.5,
        leashRadiusM: 6,
        eatChance: 0.42,
      },
      alpaca: {
        heightM: 1.48,
        capsuleHalfHeight: 0.45,
        capsuleRadius: 0.36,
        temperament: 'livestock',
        walkSpeed: 1.1,
        leashRadiusM: 4.5,
        eatChance: 0.48,
      },
      donkey: {
        heightM: 1.5,
        capsuleHalfHeight: 0.49,
        capsuleRadius: 0.39,
        temperament: 'livestock',
        walkSpeed: 1.05,
        leashRadiusM: 5,
        eatChance: 0.5,
      },
    },
    spawns: [
      { kind: 'deer', band: 'forest', x: -12.5, z: 18 },
      { kind: 'deer', band: 'forest', x: 13.5, z: 10 },
      { kind: 'stag', band: 'forest', x: -15.5, z: 4 },
      { kind: 'fox', band: 'forest', x: 11.0, z: 19 },
      { kind: 'fox', band: 'forest', x: -9.5, z: 8 },
      { kind: 'wolf', band: 'forest', x: -18.0, z: 12 },
      { kind: 'husky', band: 'forest', x: 16.0, z: 16 },
      { kind: 'shiba', band: 'forest', x: -11.5, z: 19 },
      { kind: 'cow', band: 'hub', x: -20.2, z: 42.4 },
      { kind: 'horse', band: 'hub', x: -8.4, z: 39.4 },
      { kind: 'alpaca', band: 'hub', x: -18.2, z: 61.2 },
      { kind: 'donkey', band: 'hub', x: -18.4, z: 38.0 },
    ],
  },
  /** 1 unit = 1 m. People + env target heights; see scale-table.json for kit natives. */
  world: {
    metersPerUnit: 1,
    humanHeight: 1.6,
    allyHeight: 1.4,
    fenceHeight: 3.0,
    treeCanopyMin: 5.0,
    treeCanopyMax: 8.0,
    rockHeight: 0.9,
    doorClearance: 2.1,
    houseHeight: 4.5,
    watchtowerHeight: 7.0,
    castleWallHeight: 4.2,
    castleTowerHeight: 10.5,
    marketHeight: 3.6,
    lumbermillHeight: 5.5,
    farmPlotHeight: 1.6,
    cropHeight: 0.75,
    propHeight: 1.0,
    /** Kenney campfire_stones; sit ring reads around this height. */
    campfireHeight: 0.55,
    /** Floor gold pile visual height (Coin_Pile is tiny native). */
    coinPileHeight: 0.35,
    bedHeight: 0.7,
    tableHeight: 0.75,
    chairHeight: 0.9,
    bookcaseHeight: 2.1,
    cabinetHeight: 1.0,
    stoolHeight: 0.45,
    candleHeight: 0.25,
    grassHeight: 0.45,
    vergeFenceHeight: 1.2,
    swordLength: 0.95,
    bowLength: 1.15,
    staffLength: 1.55,
    shieldHeight: 0.58,
    bannerHeight: 3.2,
    rulerPosts: [1, 2],
  },
  /** Standalone `world.html` page: seeded landscape, far hill ring, fog. Separate from the strip, lab and overworld. */
  standaloneWorld: {
    /** Seed used when the URL has no `?seed=`. */
    defaultSeed: 1337,
    /** Cap on devicePixelRatio for the canvas. */
    maxPixelRatio: 2,
    /** Terrain square side (m). */
    terrainSizeM: 400,
    /** Terrain grid cells per side (vertices = (segments+1)^2). */
    terrainSegments: 96,
    /** Max terrain height above the base plane (m). */
    terrainHeightM: 14,
    /** Value-noise cell size (m); bigger = broader hills. */
    terrainNoiseCellM: 70,
    /** Noise octaves summed for the height field. */
    terrainOctaves: 3,
    /** Distance from the terrain edge over which height eases to 0 (m). */
    terrainEdgeFadeM: 60,
    /** Vertex colour at height 0. */
    terrainLowColor: 0x4f5b3a,
    /** Vertex colour at max height. */
    terrainHighColor: 0x9c8a5a,
    /** Hill count in the far ring (one InstancedMesh). */
    farRingCount: 48,
    /** Upper bound the check script enforces on farRingCount. */
    farRingBudget: 64,
    /** Inner radius of the far ring ellipse (m from centre); beyond the terrain corners. */
    farRingInnerRadiusM: 270,
    /** Outer radius of the far ring ellipse (m). */
    farRingOuterRadiusM: 360,
    /** Z radius as a fraction of X radius (ellipse squash). */
    farRingAspect: 0.8,
    /** Hill horizontal radius range (m), random per hill. */
    farRingMinWidthM: 35,
    farRingMaxWidthM: 80,
    /** Hill height range (m), random per hill. */
    farRingMinHeightM: 12,
    farRingMaxHeightM: 34,
    /** Y of the hill bases; slightly under the haze disc so they rise out of it. */
    farRingBaseY: -1.5,
    /** Hill base colour before the fog mix. */
    farRingColor: 0x5f6b5a,
    /** 0..1 share of fog colour mixed into the hill colour (pre-fog haze). */
    farRingFogMix: 0.2,
    /** Hill hemisphere segments around (low-poly silhouette). */
    farRingWidthSegments: 7,
    /** Hill hemisphere segments from pole to rim. */
    farRingHeightSegments: 4,
    /** Radius of the flat haze disc under the terrain (m); past fogFarM it is pure fog colour. */
    hazeRadiusM: 480,
    /** Circle segments of the haze disc. */
    hazeSegments: 48,
    /** Haze disc Y; just under the terrain edge (0) so the terrain covers it. */
    hazeHeightM: -0.05,
    /** Fog and background colour (sky). */
    fogColor: 0xb9b29a,
    /** Linear fog start distance (m). */
    fogNearM: 160,
    /** Linear fog end distance (m); far ring fades to fog colour by here. */
    fogFarM: 700,
    /** Ambient light intensity. */
    ambientIntensity: 0.75,
    /** Sun light colour. */
    sunColor: 0xffe2b0,
    /** Sun light intensity. */
    sunIntensity: 0.9,
    /** Sun position vector (light points from here toward the origin). */
    sunDirection: { x: -0.5, y: 0.8, z: -0.35 },
    /** Camera vertical field of view (deg). */
    cameraFovDeg: 60,
    /** Camera near plane (m). */
    cameraNearM: 0.5,
    /** Camera far plane (m); must exceed the haze radius. */
    cameraFarM: 1000,
    /** Camera eye height above the base plane (m). */
    cameraHeightM: 6,
    /** Camera start Z (m); starts looking toward -Z at the centre. */
    cameraStartZ: 160,
    /** WASD free-move speed (m/s). */
    cameraSpeedMps: 14,
    /** Arrow-key look speed (rad/s). */
    cameraLookRadPerSec: 1.4,
    /** Mouse-drag look sensitivity (rad per CSS px). */
    cameraMouseRadPerPx: 0.0025,
    /** Max pitch up or down (rad). */
    cameraPitchLimitRad: 1.2,
    /** Largest frame step used for movement (s); caps the step after a stall. */
    maxStepSec: 0.1,
    /** Max draw calls for terrain + far ring + haze (the check enforces this). */
    drawCallBudget: 3,
    /** Max triangles for the whole page scene (the check enforces this). */
    triangleCap: 30000,
  },
  devTools: {
    inProduction: true,
  },
} satisfies GameConfig;
// Mutable: day/night TOD copies presets onto live lights/atmosphere fields.

/** Hireable slots = party max minus MainCharacter. */
export function partyHireableMax(
  maxIncludingMainCharacter: number = CONFIG.party.maxIncludingMainCharacter,
): number {
  return Math.max(0, maxIncludingMainCharacter - 1);
}

/**
 * Life between the points of interest on generated maps (scenarios mission/features, apps mission/build/life.ts).
 * Outside CONFIG: CONFIG is `satisfies GameConfig`, and the GameConfig type lives in types.ts, which this block does not touch.
 * shortcut: move into CONFIG with a type entry in types.ts, when types.ts is free.
 */
export const MISSION_LIFE = {
  travellers: {
    /** Groups per kind, drawn then scaled by the kind's region weight. */
    count: [1, 3],
    /** Lateral offset beyond the road half width (m): beside the road, never on it. */
    shoulderM: [0.6, 2.2],
    /** Along-road gap between members of one group (m). */
    memberGapM: 2.2,
    /** Min distance between any two traveller pieces (m). */
    spacingM: 1.5,
    /** Fitted model heights (m). */
    heightsM: { peddler: 1.75, pilgrim: 1.7, refugee: 1.7, peddler_cart: 1.5 },
    /** Travellers that walk a loop on the road shoulder (build/life.ts). Each is its own draw call per mesh, so keep low. */
    routedMax: 2,
    /** Walking speed along the loop (m/s). */
    routeSpeedMps: 1.2,
    /** Out-and-back loop length along the shoulder (m). */
    routeLengthM: [12, 24],
  },
  wildlife: {
    /** Herds per species, drawn then scaled by the species' region weight. */
    count: [1, 2],
    /** Herd members (m for the herd spread is groupRadiusM). */
    groupSize: [1, 3],
    groupRadiusM: 4,
    /** Clear of the road corridor beyond its half width (m). */
    roadClearM: 8,
  },
  mist: {
    /** Multiplier on CONFIG.atmosphere.fogDensity for a region whose mood has mist in hollows. */
    densityMul: 2,
  },
  /** Animated life (build/life.ts): a skinned piece is one draw call per mesh, so only the nearest few play. */
  anim: {
    /** Most life pieces animated at once. The rest stay baked poses. */
    /** Each skinned piece is 4-7 draw calls (one per mesh); the generated budget has ~3 spare, so keep this low. */
    maxAnimated: 2,
    /** Only pieces this close to the spawn (m) may animate. */
    radiusM: 60,
    /** Largest frame step fed to the mixer (s); a stall does not jump a loop. */
    maxStepSec: 0.1,
  },
  /** Landmarks between the points of interest (scenarios mission/features/landmarks.ts). Static kit pieces. */
  landmarks: {
    /** Landmarks per kind, drawn then scaled by the kind's region weight. */
    count: { burial: [1, 2], ruin: [1, 2], abandoned_camp: [1, 2] },
    weights: {
      burial: { steppe: 1, 'forest-steppe': 0.6 },
      ruin: { steppe: 0.6, 'forest-steppe': 1 },
      abandoned_camp: { steppe: 0.8, 'forest-steppe': 0.8 },
    },
    /** Clear of the road corridor beyond its half width (m). */
    roadClearM: 5,
    /** Min distance between pieces of two different landmarks (m). */
    clearM: 4,
    /** Anchor draws per landmark before it is skipped. */
    attempts: 24,
    /** Burial mound: standing stones on a ring round the mound. */
    stones: { count: [2, 4], ringM: [4.5, 6.5] },
    /** Ruin: wall sections on an arc, and loose rubble. */
    ruin: { walls: [2, 3], arcRadiusM: [3, 4.5], rubble: [1, 2] },
    /** Fitted model heights (m), by piece key. */
    heightsM: {
      mound: 2.2,
      stone: 2.8,
      stoneB: 2.4,
      wall: 2.6,
      rubble: 0.9,
      tent: 2.2,
      barrel: 1,
      sack: 0.7,
      wheelbarrow: 0.9,
      campfire: 0.3,
    },
  },
} as const;

/**
 * Generated mission gate, outside CONFIG like MISSION_LIFE (CONFIG is `satisfies GameConfig`; types.ts is not touched).
 * openingM = the lab gate's door cut: 0.32 native x 4.615 (fenceHeight 3.0 / model height 0.65) = 1.48 m.
 */
export const MISSION_GATE = {
  openingM: 1.48,
  heroMarginM: 0.3,
} as const;

/**
 * Mission crops (apps/game/src/world/cropField.ts): wind sway in the vertex shader, and the melee fall.
 * Sway is metres at the top of a stalk; the wave is the length of one ripple across the field.
 */
export const CROP_FX = {
  swayAmpM: 0.08,
  swayHz: 0.6,
  swayWaveM: 7,
  fallSec: 0.4,
  fallRad: Math.PI / 2,
} as const;
