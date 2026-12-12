import type { GameConfig } from './types';

/**
 * Single editable surface for gameplay tunables.
 * Change numbers here — apps/api import this package; do not fork copies in apps.
 */
export const CONFIG = {
  player: {
    walkSpeed: 6.8,
    sprintSpeed: 11.5,
    jumpVelocity: 8.8,
    yawLerp: 12,
    capsuleHalfHeight: 0.45,
    capsuleRadius: 0.35,
    /** Visual mesh height (capsule total ≈ 2*half + 2*radius). */
    eyeHeight: 1.4,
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
  },
  physics: {
    gravity: -22,
    timestep: 1 / 60,
    controllerOffset: 0.08,
    autostepMaxHeight: 0.4,
    autostepMinWidth: 0.2,
    snapToGround: 0.4,
    characterMass: 80,
    shoveImpulse: 24,
  },
  combat: {
    saberRange: 2.2,
    saberConeDot: 0.25,
    saberDamage: 28,
    saberCooldown: 0.32,
    chargeDamage: 8,
    saberHitDelayMs: 70,
    saberActiveMs: 50,
    saberBufferMs: 150,
    aimAssistDot: -0.1,
    aimAssistRange: 3,
    meleeMaxDy: 1.4,
    allyDamage: 9,
    allyCooldown: 1,
    allyRange: 1.5,
    allyConeDot: 0.2,
    allyHitDelayMs: 180,
    allyImpulse: 6,
    allyEngageLeash: 2.2,
    hetmanIFramesMs: 350,
    hetmanKnockback: 5,
  },
  dummy: {
    maxHp: 100,
    respawnSec: 4,
  },
  /** Stage 2c gate guard. Two attackers on a standing Hetman kill in ~6–7 s. */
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
    recoverMs: 700,
    staggerMs: 350,
    maxAttackersOnHetman: 2,
    maxAttackersOnAlly: 1,
    ringRadius: 2.8,
    hetmanTargetBias: 0.75,
    allyPushback: 3.5,
    corpseSec: 3,
    capsuleHalfHeight: 0.4,
    capsuleRadius: 0.3,
    mass: 25,
  },
  /** Two practice dummies by the first ramp, two pickets mid-path, four at the gate. */
  encounter: {
    dummies: [
      { x: 3.0, y: 1.2, z: 3.2 },
      { x: -2.8, y: 1.2, z: 1.6 },
    ],
    hostiles: [
      { x: 3.2, z: -9.6 },
      { x: 4.6, z: -11.6 },
      { x: -1.3, z: -18.8 },
      { x: 1.4, z: -18.4 },
      { x: -4.2, z: -16.2 },
      { x: 4.4, z: -17.4 },
    ],
    hostileSpawnY: 1.2,
    banner: { x: 1.9, z: -23.2 },
    bannerYaw: -Math.PI / 2,
  },
  juice: {
    hitstopMediumMs: 67,
    hitstopHurtMs: 50,
    hitstopKillMs: 100,
    shakeMeleeAmp: 0.12,
    shakeHurtAmp: 0.2,
    shakeKillAmp: 0.18,
    flashFrames: 5,
    splatLifeMs: 220,
    trailFadeMs: 140,
    vignetteMs: 450,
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
  lights: {
    hemiSky: 0xffe4b8,
    hemiGround: 0x4a3824,
    hemiIntensity: 0.9,
    sunColor: 0xffc070,
    sunIntensity: 2.75,
  },
  party: {
    maxIncludingHetman: 10,
    /** Stage 2 start: 4 allies (5 with Hetman); scale after playtest. */
    allyCount: 4,
    /** Irregular tight blob behind Hetman (−Z = behind facing). Length ≥ hireable. */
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
    followMaxSpeed: 10.5,
    followCatchUp: 4.2,
    followArriveRadius: 0.35,
    separationRadius: 0.85,
    separationStrength: 3.5,
    allySpeedScales: [0.92, 1.05, 0.88, 1.1, 0.95, 1.02, 0.9, 1.08, 0.97],
    allySlotLags: [0.15, 0.35, 0.55, 0.4, 0.5, 0.25, 0.6, 0.45, 0.7],
    holdSlotScale: 0.65,
    chargeSpeed: 9.5,
    chargeClusterRadius: 6,
    chargeImpulse: 14,
    chargeContactRange: 1.35,
  },
  orders: {
    barkDurationMs: 1400,
    hornCooldownMs: 8000,
  },
  spawn: {
    /** South hire hub on elongated strip (P4); path runs −Z to fort gate. */
    hetman: { x: 0, y: 1.5, z: 48 },
  },
  /** Village hire hub (Stage 3 / P4). */
  hub: {
    well: { x: 0.5, z: 52 },
    houses: [
      { x: -5.5, z: 50, rotY: 0.4 },
      { x: 5.8, z: 51.5, rotY: -0.55 },
    ],
    /** Hire trigger radius around well (meters). */
    hireRadius: 4.5,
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
    propHeight: 1.0,
    grassHeight: 0.45,
    vergeFenceHeight: 1.2,
    swordLength: 0.95,
    bannerHeight: 3.2,
    rulerPosts: [1, 2],
  },
} as const satisfies GameConfig;

/** Hireable slots = party max minus Hetman. */
export function partyHireableMax(
  maxIncludingHetman: number = CONFIG.party.maxIncludingHetman,
): number {
  return Math.max(0, maxIncludingHetman - 1);
}
