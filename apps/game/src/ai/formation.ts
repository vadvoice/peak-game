import type { Vec3 } from '@peak/game-config';

export type HetmanPose = {
  x: number;
  y: number;
  z: number;
  yaw: number;
};

/** Rotate local Hetman-space offset (−Z = behind facing) into world XZ. */
export function slotWorldPos(
  pose: HetmanPose,
  offset: Vec3,
): { x: number; y: number; z: number } {
  const cos = Math.cos(pose.yaw);
  const sin = Math.sin(pose.yaw);
  return {
    x: pose.x + offset.x * cos + offset.z * sin,
    y: pose.y + offset.y,
    z: pose.z - offset.x * sin + offset.z * cos,
  };
}

export function computeFollowSlots(
  pose: HetmanPose,
  offsets: readonly Vec3[],
  count: number,
): Array<{ x: number; y: number; z: number }> {
  const slots: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i < count; i++) {
    slots.push(slotWorldPos(pose, offsets[i]!));
  }
  return slots;
}
