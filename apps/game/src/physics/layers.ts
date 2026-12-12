import { Layers } from '@peak/game-config';

export { Layers };

/** Membership | filter packed for Rapier ColliderDesc.setCollisionGroups. */
export function groups(membership: number, filter: number): number {
  return (membership << 16) | filter;
}