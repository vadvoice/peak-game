/**
 * What a heavy carry asks of the hero: the pose the hands and legs play, and the drive while
 * gripping. Types only, so the hero animation layer does not depend on any scene module.
 */

/** What the hero's hands and body are doing for a carried or gripped object this step. */
export type CannonPose =
  | 'none'
  | 'pickup'
  | 'carry'
  | 'load'
  | 'ram'
  | 'push'
  | 'pull'
  | 'grip'
  | 'light'
  | 'flinch'
  | 'crank'
  | 'traverse';

/**
 * Hero drive while gripping. The hero walks to (x, z) at `speedMps`, facing `yaw`.
 * `backwards` is true while pulling (S): the legs play backwards.
 */
export type HeroDrive = { x: number; z: number; yaw: number; speedMps: number; backwards: boolean };
