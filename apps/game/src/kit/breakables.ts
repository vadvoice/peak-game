// Kit wrappers over the strip breakables: every environment places destructible pieces through these.
import type { LabShatterPropKind } from '@peak/scenarios';
import type { Damageable } from '../combat/melee';
import { placeCastleKegs } from '../castle/keg';
import { addBreakableStructure, addSeatProp, addShatterProp, addStripDummies, addStripOak, pushStripBreakableTargets, type BreakableStructureKind } from '../world/stripBreakables';
import type { SeatKind } from '../seats/seats';
import type { KitAt, KitDeps } from './types';

/** A breakable structure kind (collapses on hit), as the strip breakables name them. */
export type { BreakableStructureKind };
/** Kit name for a breakable structure kind. */
export type KitBreakableKind = BreakableStructureKind;

/** Places one breakable structure (house, castle, wall, ...) with its base on the heightfield. */
export function placeBreakable(deps: KitDeps, kind: BreakableStructureKind, at: KitAt): Promise<void> {
  return addBreakableStructure(kind, deps.physics, deps.parent, deps.debris, deps.takeSlot, deps.sampler, { ...at, rotY: at.rotY ?? 0 });
}

/** Places one shatter prop; chairs and stools route to the seat path so they can be sat on. */
export function placeShatter(deps: KitDeps, kind: LabShatterPropKind, at: KitAt): Promise<void> {
  const rotY = at.rotY ?? 0;
  if (kind === 'chair' || kind === 'stool') {
    const seat: SeatKind = kind;
    return addSeatProp(deps.physics, deps.parent, deps.debris, seat, { x: at.x, z: at.z, rotY });
  }
  return addShatterProp(deps.physics, deps.parent, deps.debris, kind, { x: at.x, z: at.z, rotY });
}

/** Places one live oak that fells on hit. */
export function placeOak(deps: KitDeps, at: KitAt & { yaw?: number }): Promise<void> {
  return addStripOak(deps.physics, deps.parent, deps.debris, deps.sampler, { x: at.x, z: at.z, yaw: at.yaw ?? 0 });
}

/** Places training dummies (combat targets) at the given points. */
export function placeDummies(deps: KitDeps, at: { x: number; z: number }[]): Promise<void> {
  return addStripDummies(deps.physics, deps.scene, deps.debris, at);
}

/** Places explosive kegs; blasts hit the live breakable targets and `people` (defaults to the strip's hero and hostiles). */
export function placeKegs(deps: KitDeps, at: KitAt[], people?: () => Damageable[]): Promise<void> {
  return placeCastleKegs(deps.physics, deps.scene, deps.debris, deps.sampler, at, {
    targets: () => {
      const out: Damageable[] = [];
      pushStripBreakableTargets(out);
      return out;
    },
    people,
  });
}
