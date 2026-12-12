import type { GameConfig } from './types';

/**
 * Single editable surface for gameplay tunables.
 * Change numbers here — apps/api import this package; do not fork copies in apps.
 */
export const CONFIG = {
  player: {
    walkSpeed: 6.5,
    sprintSpeed: 11,
    jumpVelocity: 8.5,
    yawLerp: 12,
    capsuleHalfHeight: 0.45,
    capsuleRadius: 0.35,
    /** Visual mesh height (capsule total ≈ 2*half + 2*radius). */
    eyeHeight: 1.4,
  },
  camera: {
    fov: 55,
    distance: 9,
    height: 5.5,
    lookAtHeight: 1.1,
    pitchMin: -0.15,
    pitchMax: 0.55,
    zoomMin: 5,
    zoomMax: 14,
    orbitSensitivity: 0.0035,
    zoomSensitivity: 0.0025,
    followLerp: 8,
    collisionRadius: 0.25,
    collisionPadding: 0.35,
  },
  physics: {
    gravity: -22,
    timestep: 1 / 60,
    controllerOffset: 0.08,
    autostepMaxHeight: 0.45,
    autostepMinWidth: 0.2,
    snapToGround: 0.35,
    characterMass: 80,
    shoveImpulse: 18,
    shoveCooldown: 0.35,
  },
  hp: {
    max: 100,
    /** Optional regen tick shown in HUD (S1 stub display only). */
    regenDisplay: 0.2,
  },
  fog: {
    color: 0xc4a574,
    density: 0.028,
  },
  lights: {
    hemiSky: 0xffe0b0,
    hemiGround: 0x4a3a28,
    hemiIntensity: 0.85,
    sunColor: 0xffc878,
    sunIntensity: 2.6,
  },
  party: {
    maxIncludingHetman: 10,
  },
  spawn: {
    hetman: { x: 0, y: 1.5, z: 10 },
  },
} as const satisfies GameConfig;

/** Hireable slots = party max minus Hetman. */
export function partyHireableMax(
  maxIncludingHetman: number = CONFIG.party.maxIncludingHetman,
): number {
  return Math.max(0, maxIncludingHetman - 1);
}
