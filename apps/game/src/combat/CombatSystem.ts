import type RAPIER from '@dimforge/rapier3d-compat';
import type { ComboMove } from '@peak/game-config';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import type { CombatEvents } from './events';
import { contactPoint, emitMeleeOutcome, type Damageable } from './melee';

/** Active-window hits for hopak moves, against live Rapier colliders. */
export type CombatSystem = {
  /** New swing: every target may be hit again. */
  beginSwing: () => void;
  /** Overlap check for this tick. Returns how many targets took the hit. */
  sweep: (
    move: ComboMove,
    prevU: number,
    u: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    targets: readonly Damageable[],
    events: CombatEvents,
  ) => number;
};

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
/** Closer than this the bearing is noise, so the arc test is skipped. */
const POINT_BLANK_M = 0.35;
/** Hostiles and practice dummies share this layer. Props stay saber-only. */
const HIT_GROUPS = groups(Layers.PLAYER, Layers.DUMMY);

export function createCombatSystem(physics: PhysicsWorld): CombatSystem {
  const { rapier: RAPIER, world } = physics;
  const sphere = new RAPIER.Ball(1);
  const centre = { x: 0, y: 0, z: 0 };
  const hitEntityIds = new Set<number>();
  const touching = new Set<number>();
  const collect = (collider: RAPIER.Collider): boolean => {
    touching.add(collider.handle);
    return true;
  };

  return {
    beginSwing() {
      hitEntityIds.clear();
    },
    sweep(move, prevU, u, x, y, z, yaw, targets, events) {
      const hit = move.hit;
      if (!hit) return 0;
      const [start, end] = hit.activeWindow;
      if (u < start || prevU >= end) return 0;

      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      centre.x = x + fx * hit.reachM;
      centre.y = y;
      centre.z = z + fz * hit.reachM;
      sphere.radius = hit.radiusM;
      touching.clear();
      world.intersectionsWithShape(
        centre,
        IDENTITY,
        sphere,
        collect,
        undefined,
        HIT_GROUPS,
      );
      if (touching.size === 0) return 0;

      let landed = 0;
      for (const target of targets) {
        const id = target.collider?.handle;
        if (id === undefined || !touching.has(id) || hitEntityIds.has(id)) {
          continue;
        }
        const p = target.position();
        const dx = p.x - x;
        const dz = p.z - z;
        const dist = Math.hypot(dx, dz);
        const near = dist < POINT_BLANK_M;
        if (!near && (dx * fx + dz * fz) / dist < hit.arcDot) continue;
        hitEntityIds.add(id);
        const dirX = near ? fx : dx / dist;
        const dirZ = near ? fz : dz / dist;
        const contact = contactPoint(target, { x, y, z });
        const result = target.takeHit({
          damage: hit.damage,
          dirX,
          dirZ,
          impulse: 0,
          stagger: true,
          reaction: hit,
        });
        if (!result.hit) continue;
        landed += 1;
        emitMeleeOutcome(
          events,
          'mainCharacter',
          target,
          contact,
          dirX,
          dirZ,
          result,
          false,
          'hero',
          hit.weight,
          move.state !== 'GROUND_COMBO',
        );
      }
      return landed;
    },
  };
}
