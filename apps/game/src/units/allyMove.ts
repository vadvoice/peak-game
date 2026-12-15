import type RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '@peak/game-config';

/** Minimal KCC agent (ally or villager). */
export type KccMover = {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
  groundedY: number;
  horizontalSpeed: number;
  setTranslation: (x: number, y: number, z: number) => void;
};

/**
 * Apply desired XZ velocity for one frame via Rapier KCC.
 * Walls/props slide or stop; no teleport through solids.
 */
export function moveAlly(agent: KccMover, vx: number, vz: number, dt: number): void {
  const grounded = agent.controller.computedGrounded();
  const desired = {
    x: vx * dt,
    y: grounded
      ? -CONFIG.physics.snapToGround * dt
      : CONFIG.physics.gravity * dt,
    z: vz * dt,
  };

  agent.controller.computeColliderMovement(agent.collider, desired);
  const mv = agent.controller.computedMovement();
  const pos = agent.body.translation();
  const ny = pos.y + mv.y;
  agent.setTranslation(pos.x + mv.x, ny, pos.z + mv.z);
  if (agent.controller.computedGrounded()) {
    agent.groundedY = ny;
  }
  agent.horizontalSpeed = Math.hypot(vx, vz);
}
