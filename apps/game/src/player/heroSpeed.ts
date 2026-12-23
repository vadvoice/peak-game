/** Locomotion speed pick. Sprint is off while speedScale is not 1 (lab cannon carry). */
export function pickHeroSpeed(
  sprint: boolean,
  speedScale: number,
  sprintSpeed: number,
  walkSpeed: number,
): number {
  const base = sprint && speedScale === 1 ? sprintSpeed : walkSpeed;
  return base * speedScale;
}

/** Authored pace (m/s) of the shipped `Crouching` clip; playback rate = speed / this. */
const HEAVY_GAIT_AUTHORED_MPS = 0.62;

/**
 * Playback rate of the heavy (Crouching) gait. Follows real speed with no minimum,
 * so speed 0 freezes the pose; reversed while walking backwards (pulling).
 */
export function heavyGaitRate(speedMps: number, backwards: boolean): number {
  if (speedMps <= 0) return 0;
  const rate = speedMps / HEAVY_GAIT_AUTHORED_MPS;
  return backwards ? -rate : rate;
}
