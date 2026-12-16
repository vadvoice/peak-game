import type RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG, Layers } from '@peak/game-config';
import { groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';

/** Minimal KCC agent (ally or villager). */
export type KccMover = {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
  groundedY: number;
  horizontalSpeed: number;
  hopCd: number;
  verticalVel: number;
  setTranslation: (x: number, y: number, z: number) => void;
};

/**
 * Apply desired XZ velocity for one frame via Rapier KCC.
 * Walls/props slide or stop; no teleport through solids.
 * Supports short hop via `verticalVel` (gravity applied when airborne).
 */
export function moveAlly(agent: KccMover, vx: number, vz: number, dt: number): void {
  const grounded = agent.controller.computedGrounded();
  if (grounded && agent.verticalVel <= 0) {
    agent.verticalVel = 0;
  } else {
    agent.verticalVel += CONFIG.physics.gravity * dt;
  }

  const desired = {
    x: vx * dt,
    y:
      grounded && agent.verticalVel <= 0
        ? -CONFIG.physics.snapToGround * dt
        : agent.verticalVel * dt,
    z: vz * dt,
  };

  agent.controller.computeColliderMovement(agent.collider, desired);
  const mv = agent.controller.computedMovement();
  const pos = agent.body.translation();
  const ny = pos.y + mv.y;
  agent.setTranslation(pos.x + mv.x, ny, pos.z + mv.z);
  if (agent.controller.computedGrounded()) {
    agent.groundedY = ny;
    if (agent.verticalVel < 0) agent.verticalVel = 0;
  }
  agent.horizontalSpeed = Math.hypot(vx, vz);
  agent.hopCd = Math.max(0, agent.hopCd - dt);
}

const _rayOrigin = { x: 0, y: 0, z: 0 };
const _rayDir = { x: 0, y: 0, z: 0 };

/**
 * If desired XZ is heavily blocked by a climbable PROP, start a short hop.
 * Fauna should not call this — hop is for humanoid KCC units only.
 */
export function tryNpcHop(
  agent: KccMover,
  RAPIER: PhysicsWorld['rapier'],
  world: PhysicsWorld['world'],
  desiredVx: number,
  desiredVz: number,
): boolean {
  if (agent.hopCd > 0) return false;
  if (!agent.controller.computedGrounded()) return false;
  if (agent.verticalVel > 0.1) return false;

  const desiredSpeed = Math.hypot(desiredVx, desiredVz);
  if (desiredSpeed < 0.8) return false;

  const pos = agent.body.translation();
  const dx = desiredVx / desiredSpeed;
  const dz = desiredVz / desiredSpeed;

  // Compare intended step vs actual after last move — caller passes desired.
  // Probe ahead for PROP face.
  const feet =
    CONFIG.party.capsuleHalfHeight + CONFIG.party.capsuleRadius;
  _rayOrigin.x = pos.x;
  _rayOrigin.y = pos.y - feet + 0.35;
  _rayOrigin.z = pos.z;
  _rayDir.x = dx;
  _rayDir.y = 0;
  _rayDir.z = dz;

  const propFilter = groups(Layers.ALLY, Layers.PROP);
  const hit = world.castRay(
    new RAPIER.Ray(_rayOrigin, _rayDir),
    1.15,
    true,
    undefined,
    propFilter,
  );
  if (!hit) return false;

  // Probe top of obstacle from above the hit point.
  const hitPoint = {
    x: _rayOrigin.x + _rayDir.x * hit.timeOfImpact,
    y: _rayOrigin.y,
    z: _rayOrigin.z + _rayDir.z * hit.timeOfImpact,
  };
  const down = world.castRay(
    new RAPIER.Ray(
      { x: hitPoint.x, y: pos.y - feet + CONFIG.party.npcHopMaxTopM + 0.2, z: hitPoint.z },
      { x: 0, y: -1, z: 0 },
    ),
    CONFIG.party.npcHopMaxTopM + 0.4,
    true,
    undefined,
    propFilter,
  );
  if (!down) return false;
  const topY =
    pos.y -
    feet +
    CONFIG.party.npcHopMaxTopM +
    0.2 -
    down.timeOfImpact;
  const rise = topY - (pos.y - feet);
  if (rise <= CONFIG.physics.autostepMaxHeight * 0.85) return false;
  if (rise > CONFIG.party.npcHopMaxTopM) return false;

  agent.verticalVel = CONFIG.party.npcHopVelocity;
  agent.hopCd = CONFIG.party.npcHopCdSec;
  return true;
}

/**
 * After a move, if XZ progress was poor vs desired, attempt a hop next frame.
 * Call after moveAlly with the same desired velocity.
 */
export function maybeHopAfterBlockedMove(
  agent: KccMover,
  RAPIER: PhysicsWorld['rapier'],
  world: PhysicsWorld['world'],
  desiredVx: number,
  desiredVz: number,
  movedX: number,
  movedZ: number,
  dt: number,
): void {
  const desired = Math.hypot(desiredVx, desiredVz) * dt;
  if (desired < 0.05) return;
  const moved = Math.hypot(movedX, movedZ);
  const frac = 1 - moved / desired;
  if (frac < CONFIG.party.npcHopBlockedFrac) return;
  tryNpcHop(agent, RAPIER, world, desiredVx, desiredVz);
}
