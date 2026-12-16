import type { Vec3 } from '@peak/game-config';

export type MainCharacterPose = {
  x: number;
  y: number;
  z: number;
  yaw: number;
};

export type SlotXZ = { x: number; z: number };

/**
 * Rotate local MainCharacter-space offset (−Z = behind facing) into world XZ.
 * Y is intentionally omitted — allies ground independently.
 */
export function slotWorldXZ(
  pose: Pick<MainCharacterPose, 'x' | 'z' | 'yaw'>,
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

/**
 * @param lateralScale — choke compress (0 = single-file on −Z, 1 = full blob).
 */
export function computeFollowSlots(
  pose: Pick<MainCharacterPose, 'x' | 'z' | 'yaw'>,
  offsets: readonly Vec3[],
  count: number,
  lags: readonly number[] = [],
  lateralScale = 1,
): SlotXZ[] {
  const scale = Math.min(1, Math.max(0, lateralScale));
  const slots: SlotXZ[] = [];
  for (let i = 0; i < count; i++) {
    const o = offsets[i]!;
    slots.push(
      slotWorldXZ(
        pose,
        scale === 1
          ? o
          : { x: o.x * scale, y: 0, z: o.z },
        lags[i] ?? 0,
      ),
    );
  }
  return slots;
}

/** Map clear width (m) to lateralScale via smoothstep between chokeWidth and openWidth. */
export function lateralScaleFromClearWidth(
  clearWidth: number,
  chokeWidth: number,
  openWidth: number,
): number {
  if (clearWidth <= chokeWidth) return 0;
  if (clearWidth >= openWidth) return 1;
  const t = (clearWidth - chokeWidth) / (openWidth - chokeWidth);
  return t * t * (3 - 2 * t);
}

/** Denser Hold grid from the same irregular offsets (scale < 1). */
export function computeHoldSlots(
  pose: Pick<MainCharacterPose, 'x' | 'z' | 'yaw'>,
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
