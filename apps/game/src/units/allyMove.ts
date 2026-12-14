import { CONFIG } from '@peak/game-config';
import type { Ally } from './ally';

/**
 * Apply desired XZ velocity for one frame via the ally's Rapier KCC.
 * Walls/props slide or stop; no teleport through solids.
 */
export function moveAlly(ally: Ally, vx: number, vz: number, dt: number): void {
  const grounded = ally.controller.computedGrounded();
  const desired = {
    x: vx * dt,
    y: grounded
      ? -CONFIG.physics.snapToGround * dt
      : CONFIG.physics.gravity * dt,
    z: vz * dt,
  };

  ally.controller.computeColliderMovement(ally.collider, desired);
  const mv = ally.controller.computedMovement();
  const pos = ally.body.translation();
  const ny = pos.y + mv.y;
  ally.setTranslation(pos.x + mv.x, ny, pos.z + mv.z);
  if (ally.controller.computedGrounded()) {
    ally.groundedY = ny;
  }
  ally.horizontalSpeed = Math.hypot(vx, vz);
}
