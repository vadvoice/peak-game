import type { Vec3 } from '@peak/game-config';

export type MainCharacterPose = {
  x: number;
  y: number;
  z: number;
  yaw: number;
};

export type SlotXZ = { x: number; z: number };

/**
 * Catch-up target on a ring around the hero (from ally bearing), so units do not
 * all converge on the hero centroid.
 */
export function approachRingXZ(
  pose: Pick<MainCharacterPose, 'x' | 'z'>,
  fromX: number,
  fromZ: number,
  radius: number,
): SlotXZ {
  const dx = fromX - pose.x;
  const dz = fromZ - pose.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-4) {
    return { x: pose.x + radius, z: pose.z };
  }
  const r = Math.min(Math.max(0.3, radius), dist - 0.12);
  const nx = dx / dist;
  const nz = dz / dist;
  return { x: pose.x + nx * r, z: pose.z + nz * r };
}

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

export type ThreatPoint = { x: number; z: number };

/**
 * Centroid of hostiles within `radius` of the hero; falls back to nearest
 * hostile anywhere, then null if none alive.
 */
export function nearestHostileCluster(
  pose: Pick<MainCharacterPose, 'x' | 'z'>,
  hostiles: readonly { alive: boolean; position: () => { x: number; z: number } }[],
  radius: number,
): ThreatPoint | null {
  let sumX = 0;
  let sumZ = 0;
  let n = 0;
  let nearest: ThreatPoint | null = null;
  let nearestDist = Infinity;
  for (let i = 0; i < hostiles.length; i++) {
    const h = hostiles[i]!;
    if (!h.alive) continue;
    const p = h.position();
    const d = Math.hypot(p.x - pose.x, p.z - pose.z);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = { x: p.x, z: p.z };
    }
    if (d <= radius) {
      sumX += p.x;
      sumZ += p.z;
      n += 1;
    }
  }
  if (n > 0) return { x: sumX / n, z: sumZ / n };
  return nearest;
}

/**
 * Short front arc between hero and threat (or hero-forward if no threat).
 * Slots face the threat yaw (caller stores separately).
 */
export function computeHoldFrontArc(
  pose: Pick<MainCharacterPose, 'x' | 'z' | 'yaw'>,
  threat: ThreatPoint | null,
  count: number,
  arcRadius: number,
  arcSpanRad: number,
): { slots: SlotXZ[]; faceYaw: number } {
  let faceYaw = pose.yaw;
  if (threat) {
    const dx = threat.x - pose.x;
    const dz = threat.z - pose.z;
    if (Math.hypot(dx, dz) > 1e-4) {
      faceYaw = Math.atan2(dx, dz);
    }
  }
  const n = Math.max(1, count);
  const span = Math.max(0.2, arcSpanRad);
  const slots: SlotXZ[] = [];
  const fx = Math.sin(faceYaw);
  const fz = Math.cos(faceYaw);
  const rx = Math.cos(faceYaw);
  const rz = -Math.sin(faceYaw);
  const cx = pose.x + fx * arcRadius;
  const cz = pose.z + fz * arcRadius;
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    const ang = (t - 0.5) * span;
    const lateral = Math.sin(ang) * arcRadius;
    const depth = (1 - Math.cos(ang)) * arcRadius * 0.35;
    slots.push({
      x: cx + rx * lateral - fx * depth,
      z: cz + rz * lateral - fz * depth,
    });
  }
  return { slots, faceYaw };
}
