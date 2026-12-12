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
  },
  dummy: {
    maxHp: 100,
    respawnSec: 4,
  },
  juice: {
    hitstopMediumMs: 67,
    shakeMeleeAmp: 0.12,
    flashFrames: 5,
    splatLifeMs: 220,
  },
  hp: {
    max: 100,
    /** Optional regen tick shown in HUD (S1 stub display only). */
    regenDisplay: 0.2,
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
    /** Irregular tight blob behind Hetman (−Z = behind facing). */
    slotOffsets: [
      { x: -1.05, y: 0, z: -1.35 },
      { x: 0.85, y: 0, z: -1.7 },
      { x: -0.45, y: 0, z: -2.4 },
      { x: 1.25, y: 0, z: -2.15 },
    ],
    capsuleHalfHeight: 0.4,
    capsuleRadius: 0.3,
    followMaxSpeed: 10.5,
    followCatchUp: 4.2,
    followArriveRadius: 0.35,
    separationRadius: 0.85,
    separationStrength: 3.5,
    allySpeedScales: [0.92, 1.05, 0.88, 1.1],
    allySlotLags: [0.15, 0.35, 0.55, 0.4],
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
    hetman: { x: 0, y: 1.5, z: 10 },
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
    rulerPosts: [1, 2],
  },
} as const satisfies GameConfig;

/** Hireable slots = party max minus Hetman. */
export function partyHireableMax(
  maxIncludingHetman: number = CONFIG.party.maxIncludingHetman,
): number {
  return Math.max(0, maxIncludingHetman - 1);
}
