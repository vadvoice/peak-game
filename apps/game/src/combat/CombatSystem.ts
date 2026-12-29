import type RAPIER from '@dimforge/rapier3d-compat';
import type { ComboMove } from '@peak/game-config';
import { Layers, groups } from '../physics/layers';
import type { PhysicsWorld } from '../physics/world';
import type { CombatEvents } from './events';
import { CONFIG } from '@peak/game-config';
import {
  contactPoint,
  emitMeleeOutcome,
  resolveSwingTargets,
  type Damageable,
} from './melee';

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
    /** Scales `hit.damage` for this swing (loot weapon). */
    damageScale?: number,
  ) => number;
};

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
/** Closer than this the bearing is noise, so the arc test is skipped. */
const POINT_BLANK_M = 0.35;
/** Hostiles and practice dummies share this layer. Props are found by geometry, as the saber finds them. */
const HIT_GROUPS = groups(Layers.PLAYER, Layers.DUMMY);

export function createCombatSystem(physics: PhysicsWorld): CombatSystem {
  const { rapier: RAPIER, world } = physics;
  const sphere = new RAPIER.Ball(1);
  const centre = { x: 0, y: 0, z: 0 };
  const hitEntityIds = new Set<number>();
  const hitProps = new Set<Damageable>();
  const touching = new Set<number>();
  // Each beginSwing is a new swing; the server takes one blow per target per swing.
  let swingId = 0;
  const collect = (collider: RAPIER.Collider): boolean => {
    touching.add(collider.handle);
    return true;
  };

  return {
    beginSwing() {
      swingId += 1;
      hitEntityIds.clear();
      hitProps.clear();
    },
    sweep(move, prevU, u, x, y, z, yaw, targets, events, damageScale = 1) {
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
          damage: hit.damage * damageScale,
          dirX,
          dirZ,
          impulse: 0,
          stagger: true,
          reaction: hit,
          swing: swingId,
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
          hit.blow,
        );
      }
      // Breakable props have no reliable collider to match, so find them by
      // geometry, the same query the saber uses.
      const props = resolveSwingTargets(
        {
          x,
          y,
          z,
          facingX: fx,
          facingZ: fz,
          range: hit.reachM + hit.radiusM,
          coneDot: hit.arcDot,
          maxDy: CONFIG.combat.meleeMaxDy,
        },
        targets,
      ).props;
      for (const prop of props) {
        if (hitProps.has(prop)) continue;
        hitProps.add(prop);
        const p = prop.position();
        const dist = Math.hypot(p.x - x, p.z - z);
        const dirX = dist > 1e-3 ? (p.x - x) / dist : fx;
        const dirZ = dist > 1e-3 ? (p.z - z) / dist : fz;
        const contact = contactPoint(prop, { x, y, z });
        const result = prop.takeHit({
          damage: hit.damage * damageScale,
          dirX,
          dirZ,
          impulse: CONFIG.physics.shoveImpulse,
          stagger: true,
          reaction: hit,
          swing: swingId,
        });
        if (!result.hit) continue;
        landed += 1;
        emitMeleeOutcome(
          events,
          'mainCharacter',
          prop,
          contact,
          dirX,
          dirZ,
          result,
          false,
          'hero',
          hit.weight,
          move.state !== 'GROUND_COMBO',
          hit.blow,
        );
      }
      return landed;
    },
  };
}
