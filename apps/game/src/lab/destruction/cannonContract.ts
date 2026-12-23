/**
 * Shared contract between the cannon rules (cannon.ts / cannonRules.ts) and the hero animation
 * layer (player/heavyPose.ts, mainCharacterController.ts). Types only: no runtime code.
 */

/** What the hero's hands and body are doing for the cannon this step. */
export type CannonPose = 'none' | 'pickup' | 'carry' | 'load' | 'push' | 'pull' | 'grip';

/**
 * Hero drive while gripping the cannon. The hero walks to (x, z) at `speedMps`, facing `yaw`.
 * `backwards` is true while pulling (S): the legs play backwards.
 */
export type HeroDrive = { x: number; z: number; yaw: number; speedMps: number; backwards: boolean };
