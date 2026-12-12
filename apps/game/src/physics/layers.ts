/** Collision group bits for Stage 1 (Rapier interaction groups). */
export const Layers = {
  GROUND: 0x0001,
  PLAYER: 0x0002,
  DUMMY: 0x0004,
  PROP: 0x0008,
} as const;

/** Membership | filter packed for Rapier ColliderDesc.setCollisionGroups. */
export function groups(membership: number, filter: number): number {
  return (membership << 16) | filter;
}
