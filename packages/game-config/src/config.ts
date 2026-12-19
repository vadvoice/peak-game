import type { GameConfig } from './types';

/**
 * Single editable surface for gameplay tunables.
 * Change numbers here — apps/api import this package; do not fork copies in apps.
 */
export const CONFIG = {
  player: {
    walkSpeed: 6.8,
    sprintSpeed: 11.5,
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
      ghostCount: 4,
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
    /** F/LMB: 1H kick/punch or 2H stab/spinning; no immediate repeat. */
    meleeCycle: {
      resetSec: 1,
      bufferMs: 200,
      plantMs: 80,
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
      ],
      twoHandSteps: [
        {
          id: 'stab2h',
          side: 'center',
          clip: 'stab2h',
          windupMs: 280,
          activeMs: 90,
          recoverMs: 510,
          stepDistanceM: 0.42,
          damageScale: 1,
          clipStrikeAt: 0.383,
          clipRecoverAt: 1.2,
          clipTimeScale: 1.368,
        },
        {
          id: 'spinning2h',
          side: 'left',
          clip: 'spinning2h',
          windupMs: 220,
          activeMs: 90,
          recoverMs: 240,
          stepDistanceM: 0.34,
          damageScale: 1.15,
          clipStrikeAt: 0.267,
          clipRecoverAt: 0.667,
          clipTimeScale: 1.214,
        },
      ],
    },
    aimAssistDot: -0.1,
    aimAssistRange: 3,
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
    mainCharacterIFramesMs: 350,
    mainCharacterKnockback: 5,
  },
  dummy: {
    maxHp: 100,
    respawnSec: 4,
  },
  /** Stage 2c gate guard. Two attackers on a standing MainCharacter kill in ~6–7 s. */
  enemy: {
    maxHp: 80,
    moveSpeed: 4.6,
    aggroRadius: 9,
    alertRadius: 7,
    leashRadius: 16,
    attackRange: 1.5,
    attackConeDot: 0.3,
    attackDamage: 12,
    windupMs: 470,
    activeMs: 90,
    recoverMs: 700,
    attackClip: {
      clipStartAt: 0.18,
      clipStrikeAt: 0.52,
      clipEndAt: 0.72,
    },
    staggerMs: 350,
    maxAttackersOnMainCharacter: 2,
    maxAttackersOnAlly: 1,
    ringRadius: 2.8,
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
        attackClip: 'chop',
        canBlock: true,
        guardDamageScale: 0.35,
        guardBlockDot: 0.2,
        maxHpMult: 1,
        moveSpeedMult: 1,
        windupMsMult: 1,
        attackDamageMult: 1,
      },
      twoHandBrute: {
        characterMesh: 'knight',
        shield: false,
        weaponKind: 'axe2h',
        attackClip: 'stab2h',
        canBlock: false,
        guardDamageScale: 1,
        guardBlockDot: 1,
        maxHpMult: 1.25,
        moveSpeedMult: 0.82,
        windupMsMult: 1.22,
        attackDamageMult: 1.35,
      },
      lightRaider: {
        characterMesh: 'rogue',
        shield: false,
        weaponKind: 'sword1h',
        attackClip: 'dualSlice',
        canBlock: false,
        guardDamageScale: 1,
        guardBlockDot: 1,
        maxHpMult: 0.72,
        moveSpeedMult: 1.14,
        windupMsMult: 0.78,
        attackDamageMult: 0.88,
      },
    },
  },
  /** Practice capsules removed from the strip. Hostiles are the skirmish targets. */
  encounter: {
    dummies: [],
    hostiles: [
      { x: 3.2, z: -9.6, archetype: 'shieldGuard' },
      { x: 4.6, z: -11.6, archetype: 'shieldGuard' },
      { x: -1.3, z: -18.8, archetype: 'twoHandBrute' },
      { x: 1.4, z: -18.4, archetype: 'twoHandBrute' },
      { x: -4.2, z: -16.2, archetype: 'lightRaider' },
      { x: 4.4, z: -17.4, archetype: 'lightRaider' },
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
    flashFrames: 2,
    splatLifeMs: 220,
    trailFadeMs: 140,
    vignetteMs: 450,
    sparkCount: 10,
    sparkLifeMs: 180,
    ringExpandMs: 220,
    ringRadius: 1.15,
    windupGlintMs: 160,
    postCoreVfxDelayMs: 34,
    dashGhostLifeMs: 160,
    dashGhostIntervalMs: 40,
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
      dustPool: 40,
      dustLifeMs: 280,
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
    max: 100,
    regenPerSec: 6,
    regenDelaySec: 6,
    respawnInvulnSec: 1.5,
    respawnInputDelaySec: 0.8,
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
    stripWidthM: 80,
    stripLengthM: 160,
    stripCenterZ: 10,
    cellsX: 48,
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
    pathMinZ: -36,
    pathMaxZ: 58,
    riverDepthM: 2.0,
    riverHalfWidthM: 3.6,
    waterSurfaceOffsetM: 0.12,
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
    fortStampInnerM: 11,
    fortStampOuterM: 17,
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
  lights: {
    sunColor: 0xffb060,
    /**
     * Sole realtime light. 2.85+ blew KayKit White walls to HDR clip;
     * ~1.15 keeps golden rims without chalk + fog wall.
     */
    sunIntensity: 1.35,
    toneMappingExposure: 0.78,
    sunElevationDeg: 18,
    /**
     * From southeast (behind when facing fort/−Z). Prior −55 put the HDR sun
     * disc in the combat-cam upper frame and white-out the approach.
     */
    sunAzimuthDeg: 125,
    sunDistanceM: 48,
    shadowExtentM: 55,
    shadowTint: 0x2e1c12,
    shadowTintAmount: 0.3,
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
    shaftOpacity: 0.14,
    /** Radial streak pass from projected sun UV (~reel SunRays 0.12). */
    sunScreenRayIntensity: 0.12,
    motePoolSize: 72,
    /** Full hub→fort strip (160 m @ centerZ 10). */
    forestAirMaxZ: 90,
    forestAirMinZ: -75,
    /**
     * Day = shipped golden-hour (mirrors flat fields). Night = cool low moon for
     * contrast; apply via `applyTimeOfDay` (dev `N`).
     */
    tod: {
      day: {
        sunColor: 0xffb060,
        sunIntensity: 1.35,
        toneMappingExposure: 0.78,
        sunElevationDeg: 18,
        sunAzimuthDeg: 125,
        shadowTint: 0x2e1c12,
        shadowTintAmount: 0.3,
        highlightTintAmount: 0.03,
        bloomThreshold: 0.998,
        bloomStrength: 0.06,
        bloomRadius: 0.14,
        shaftOpacity: 0.14,
        sunScreenRayIntensity: 0.12,
        fogColor: 0x8f7345,
        fogDensity: 0.01,
        environmentIntensity: 0.26,
        /** Soft golden haze — too-low turbidity sharpens a piercing sun disc. */
        skyTurbidity: 5.2,
        skyRayleigh: 1.45,
      },
      night: {
        /** Cool moonlight — low key, still walkable silhouettes. */
        sunColor: 0x98a8c4,
        sunIntensity: 0.38,
        toneMappingExposure: 0.52,
        sunElevationDeg: 28,
        sunAzimuthDeg: 125,
        shadowTint: 0x080c10,
        shadowTintAmount: 0.36,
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
      },
    },
  },
  party: {
    maxIncludingMainCharacter: 10,
    /** Stage 2 start: 4 allies (5 with MainCharacter); scale after playtest. */
    allyCount: 4,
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
  orders: {
    barkDurationMs: 1400,
    hornCooldownMs: 8000,
    hornBuffMs: 4000,
    hornChargeSpeedMult: 1.08,
    hornMeleeMult: 1.2,
  },
  /**
   * Interact-open iron loot chests (§1.8 / §4.10).
   * Three metal chests in an east-verge row (parallel to path −Z) — gold / light / heavy.
   * Row at x≈6 m: ~1.8 m east of dirt edge (path 4.5 m wide), outside verge fence (~3.7 m).
   * Spacing along Z: half-depth ~0.89 + rowGapM 0.35 → center pitch 2.13 m.
   */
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
    grassColor: 0x6d7a3c,
    earthColor: 0x9a7a48,
    pathColor: 0xb89858,
    bankColor: 0x6b5a3c,
    yardColor: 0xa68450,
    slopeRockColor: 0x8a7860,
    detailTileSize: 256,
    detailWorldScale: 2.5,
    detailStrength: 0.22,
    laneHalfWidthM: 1.4,
  },
  /** Near-camera short cover; paint carries the far grass read. */
  nearCover: {
    fullRadiusM: 18,
    fadeRadiusM: 40,
    maxInstances: 700,
    bladeHeightM: 0.28,
    castShadow: false,
  },
  /**
   * Village hire hub (Stage 3 / P4) — irregular khutir facing the well.
   * House centers ≥12 m apart. Path |x| ≲ 3.5 stays open.
   * East crofts dropped: river bank at hub z failed the channel test.
   */
  hub: {
    well: { x: 0.6, z: 53.2 },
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
   * Mid-strip forest wildlife (Quaternius UAA). Atmosphere only — see
   * docs/fauna-behaviour-rules.md.
   */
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
        heightM: 1.35,
        capsuleHalfHeight: 0.35,
        capsuleRadius: 0.28,
        temperament: 'prey',
      },
      stag: {
        heightM: 1.55,
        capsuleHalfHeight: 0.4,
        capsuleRadius: 0.32,
        temperament: 'prey',
      },
      fox: {
        heightM: 0.55,
        capsuleHalfHeight: 0.18,
        capsuleRadius: 0.16,
        temperament: 'canine',
        leashRadiusM: 5.5,
      },
      wolf: {
        heightM: 0.92,
        capsuleHalfHeight: 0.28,
        capsuleRadius: 0.22,
        temperament: 'canine',
        walkSpeed: 1.75,
        gallopSpeed: 6.2,
      },
      husky: {
        heightM: 0.62,
        capsuleHalfHeight: 0.22,
        capsuleRadius: 0.2,
        temperament: 'canine',
        leashRadiusM: 6,
      },
      shiba: {
        heightM: 0.48,
        capsuleHalfHeight: 0.16,
        capsuleRadius: 0.14,
        temperament: 'canine',
        leashRadiusM: 4.5,
      },
      cow: {
        heightM: 1.35,
        capsuleHalfHeight: 0.45,
        capsuleRadius: 0.38,
        temperament: 'livestock',
        walkSpeed: 1.0,
        gallopSpeed: 3.8,
        leashRadiusM: 5,
        eatChance: 0.55,
      },
      horse: {
        heightM: 1.5,
        capsuleHalfHeight: 0.5,
        capsuleRadius: 0.35,
        temperament: 'livestock',
        walkSpeed: 1.25,
        gallopSpeed: 4.5,
        leashRadiusM: 6,
        eatChance: 0.42,
      },
      alpaca: {
        heightM: 1.05,
        capsuleHalfHeight: 0.32,
        capsuleRadius: 0.26,
        temperament: 'livestock',
        walkSpeed: 1.1,
        leashRadiusM: 4.5,
        eatChance: 0.48,
      },
      donkey: {
        heightM: 1.15,
        capsuleHalfHeight: 0.38,
        capsuleRadius: 0.3,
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
    marketHeight: 3.6,
    lumbermillHeight: 5.5,
    farmPlotHeight: 1.6,
    cropHeight: 0.75,
    propHeight: 1.0,
    /** Kenney campfire_stones; sit ring reads around this height. */
    campfireHeight: 0.55,
    /** Floor gold pile visual height (Coin_Pile is tiny native). */
    coinPileHeight: 0.35,
    grassHeight: 0.45,
    vergeFenceHeight: 1.2,
    swordLength: 0.95,
    shieldHeight: 0.58,
    bannerHeight: 3.2,
    rulerPosts: [1, 2],
  },
} satisfies GameConfig;
// Mutable: day/night TOD copies presets onto live lights/atmosphere fields.

/** Hireable slots = party max minus MainCharacter. */
export function partyHireableMax(
  maxIncludingMainCharacter: number = CONFIG.party.maxIncludingMainCharacter,
): number {
  return Math.max(0, maxIncludingMainCharacter - 1);
}
