import type { Vec3 } from '@peak/game-config';

export type HetmanPose = {
  x: number;
  y: number;
  z: number;
  yaw: number;
};

export type SlotXZ = { x: number; z: number };

/**
 * Rotate local Hetman-space offset (−Z = behind facing) into world XZ.
 * Y is intentionally omitted — allies ground independently.
 */
export function slotWorldXZ(
  pose: Pick<HetmanPose, 'x' | 'z' | 'yaw'>,
  offset: Vec3,
  lagAlongBack = 0,
): SlotXZ {
  const cos = Math.cos(pose.yaw);
  const sin = Math.sin(pose.yaw);
  // Extra lag pushes slot further behind (−forward = −Z local).
  const lz = offset.z - lagAlongBack;
  return {
    x: pose.x + offset.x * cos + lz * sin,
    z: pose.z - offset.x * sin + lz * cos,
  };
}

export function computeFollowSlots(
  pose: Pick<HetmanPose, 'x' | 'z' | 'yaw'>,
  offsets: readonly Vec3[],
  count: number,
  lags: readonly number[] = [],
): SlotXZ[] {
  const slots: SlotXZ[] = [];
  for (let i = 0; i < count; i++) {
    slots.push(slotWorldXZ(pose, offsets[i]!, lags[i] ?? 0));
  }
  return slots;
}

/** Denser Hold grid from the same irregular offsets (scale < 1). */
export function computeHoldSlots(
  pose: Pick<HetmanPose, 'x' | 'z' | 'yaw'>,
  offsets: readonly Vec3[],
  count: number,
  scale: number,
): SlotXZ[] {
  const slots: SlotXZ[] = [];
  for (let i = 0; i < count; i++) {
    const o = offsets[i]!;
    slots.push(
      slotWorldXZ(pose, {
        x: o.x * scale,
        y: 0,
        z: o.z * scale,
      }),
    );
  }
  return slots;
}
