/**
 * Co-op ally follow as plain numbers: the formation slot behind the owner, a catch-up walk,
 * and a snap to the slot past the leash. The caller owns the body and the record.
 */

export type Pose2 = { x: number; z: number; yaw: number };

/**
 * World XZ of a formation slot. `offset` is one `CONFIG.party.slotOffsets` seed: x lateral,
 * z forward (negative is behind), turned by the owner's yaw (forward is (sin yaw, cos yaw)).
 */
export function allySlot(owner: Pose2, offset: { x: number; z: number }): { x: number; z: number } {
  const c = Math.cos(owner.yaw);
  const s = Math.sin(owner.yaw);
  return {
    x: owner.x + offset.x * c + offset.z * s,
    z: owner.z - offset.x * s + offset.z * c,
  };
}

export type FollowTuning = {
  /** Walk speed ceiling (m/s). */
  maxSpeed: number;
  /** Speed per metre of gap, so the ally closes in and eases off. */
  catchUp: number;
  /** Inside this gap to the slot the ally stands still. */
  arriveRadius: number;
  /** Distance from the owner past which the ally snaps to its slot. */
  leash: number;
};

export type FollowStep = { x: number; z: number; snapped: boolean };

export function stepAllyFollow(
  ally: { x: number; z: number },
  owner: { x: number; z: number },
  slot: { x: number; z: number },
  dt: number,
  t: FollowTuning,
): FollowStep {
  if (Math.hypot(ally.x - owner.x, ally.z - owner.z) > t.leash) {
    return { x: slot.x, z: slot.z, snapped: true };
  }
  const dx = slot.x - ally.x;
  const dz = slot.z - ally.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= t.arriveRadius) return { x: ally.x, z: ally.z, snapped: false };
  const step = Math.min(Math.min(t.maxSpeed, dist * t.catchUp) * dt, dist);
  return { x: ally.x + (dx / dist) * step, z: ally.z + (dz / dist) * step, snapped: false };
}
