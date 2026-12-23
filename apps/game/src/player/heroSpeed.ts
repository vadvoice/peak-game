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
