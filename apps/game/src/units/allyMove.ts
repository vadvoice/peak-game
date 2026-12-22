import type RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG, Layers } from '@peak/game-config';
import { groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import type { LocoRelative } from './characterAnimator';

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

export type MoveAllyOpts = {
  /** Ease XZ toward desired using party allyAccel / allyBrake. */
  ramp?: boolean;
};

const rampVel = new WeakMap<RAPIER.RigidBody, { x: number; z: number }>();

/** Drop stored ramp velocity (snap / reform / death). */
export function resetAllyMoveVel(agent: KccMover): void {
  rampVel.delete(agent.body);
}

/**
 * Body-relative move axes from world XZ travel vs yaw.
 * +localZ forward, +localX right — same convention as the hero mixer.
 */
export function locoRelativeFromYaw(
  yaw: number,
  vx: number,
  vz: number,
): LocoRelative {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  return {
    localX: vx * fz - vz * fx,
    localZ: vx * fx + vz * fz,
  };
}

function approachVel(
  curX: number,
  curZ: number,
  desiredX: number,
  desiredZ: number,
  dt: number,
): { x: number; z: number } {
  const dx = desiredX - curX;
  const dz = desiredZ - curZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-6) return { x: desiredX, z: desiredZ };
  const curSp = Math.hypot(curX, curZ);
  const desSp = Math.hypot(desiredX, desiredZ);
  const rate = desSp + 1e-4 >= curSp ? CONFIG.party.allyAccel : CONFIG.party.allyBrake;
  const maxDelta = rate * dt;
  if (dist <= maxDelta) return { x: desiredX, z: desiredZ };
  const s = maxDelta / dist;
  return { x: curX + dx * s, z: curZ + dz * s };
}

/**
 * Apply desired XZ velocity for one frame via Rapier KCC.
 * Walls/props slide or stop; no teleport through solids.
 * Supports short hop via `verticalVel` (gravity applied when airborne).
 * `horizontalSpeed` is actual XZ displacement / dt.
 */
export function moveAlly(
  agent: KccMover,
  vx: number,
  vz: number,
  dt: number,
  opts: MoveAllyOpts = {},
): { vx: number; vz: number } {
  let ax = vx;
  let az = vz;
  if (opts.ramp) {
    const cur = rampVel.get(agent.body) ?? { x: 0, z: 0 };
    const next = approachVel(cur.x, cur.z, vx, vz, dt);
    ax = next.x;
    az = next.z;
    rampVel.set(agent.body, next);
  }

  const grounded = agent.controller.computedGrounded();
  if (grounded && agent.verticalVel <= 0) {
    agent.verticalVel = 0;
  } else {
    agent.verticalVel += CONFIG.physics.gravity * dt;
  }

  const pos0 = agent.body.translation();
  const desired = {
    x: ax * dt,
    y:
      grounded && agent.verticalVel <= 0
        ? -CONFIG.physics.snapToGround * dt
        : agent.verticalVel * dt,
    z: az * dt,
  };

  agent.controller.computeColliderMovement(agent.collider, desired);
  const mv = agent.controller.computedMovement();
  const ny = pos0.y + mv.y;
  agent.setTranslation(pos0.x + mv.x, ny, pos0.z + mv.z);
  if (agent.controller.computedGrounded()) {
    agent.groundedY = ny;
    if (agent.verticalVel < 0) agent.verticalVel = 0;
  }
  const moved = Math.hypot(mv.x, mv.z);
  agent.horizontalSpeed = dt > 1e-6 ? moved / dt : 0;
  agent.hopCd = Math.max(0, agent.hopCd - dt);
  return { vx: ax, vz: az };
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
