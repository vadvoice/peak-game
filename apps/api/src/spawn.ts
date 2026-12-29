export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Where a hero goes for one pose, or null when there is nothing to apply yet.
 * `sent` is false until the client has sent a real pose: the room's default input is a zero pose and must not count.
 * The first real pose is the spawn (placed as sent); later poses move at most `maxStep` from `from`.
 */
export function nextPosition(
  from: Vec3,
  pose: Vec3,
  sent: boolean,
  spawned: boolean,
  maxStep: number,
): Vec3 | null {
  if (!sent) return null;
  if (!spawned) return { x: pose.x, y: pose.y, z: pose.z };
  const dx = pose.x - from.x;
  const dy = pose.y - from.y;
  const dz = pose.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  const k = dist > maxStep ? maxStep / dist : 1;
  return { x: from.x + dx * k, y: from.y + dy * k, z: from.z + dz * k };
}

/** Range clamp for the input sanitizer; NaN lands on the low bound, as the map form does. */
export function clampField(v: number, [lo, hi]: readonly [number, number]): number {
  return v >= lo && v <= hi ? v : v > hi ? hi : lo;
}
