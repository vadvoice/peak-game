import * as THREE from 'three';
import { CONFIG, targetHeightFor } from '@peak/game-config';
import { enableShadows, fitHeight, loadGltf } from '../assets/loadGltf';
import type { RangedJuice } from '../feel/rangedJuice';
import type { CombatEvents, CombatRoleTag } from './events';
import { contactPoint, emitMeleeOutcome, knockReaction, type Damageable } from './melee';
import type { PhysicsWorld } from '../physics/world';
import { hasRangedLos, sweepProjectile } from './rangedHit';

/**
 * Pooled ally arrows / mage bolts. Each frame's travel segment is ray-tested:
 * the first living hostile takes the hit, ground or a prop stops the shot.
 * If the shot reaches its range untouched, the locked target is hit when LOS is clear.
 */
export type ProjectileKind = 'arrow' | 'bolt';

export type ProjectileFireOpts = {
  kind: ProjectileKind;
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  speed: number;
  maxRange: number;
  damage: number;
  impulse: number;
  target: Damageable;
  events: CombatEvents;
  physics: PhysicsWorld;
  ignore?: { collider: unknown; body: unknown };
  role?: CombatRoleTag;
};

export type ProjectilePool = {
  fire: (opts: ProjectileFireOpts) => void;
  update: (dt: number, targets: readonly Damageable[]) => void;
  clear: () => void;
};

type Slot = {
  arrow: THREE.Object3D | null;
  bolt: THREE.Group | null;
  trail: number;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  active: boolean;
  kind: ProjectileKind;
  damage: number;
  impulse: number;
  dirX: number;
  dirZ: number;
  originX: number;
  originY: number;
  originZ: number;
  target: Damageable | null;
  events: CombatEvents | null;
  physics: PhysicsWorld | null;
  ignore?: { collider: unknown; body: unknown };
  role?: CombatRoleTag;
};

const POOL = 16;

export async function createProjectilePool(
  scene: THREE.Scene,
  rangedJuice: RangedJuice,
): Promise<ProjectilePool> {
  const arrowGltf = await loadGltf('/models/weapons/arrow_bow.gltf');
  const arrowTemplate = arrowGltf.scene.clone(true);
  enableShadows(arrowTemplate);
  fitHeight(
    arrowTemplate,
    targetHeightFor('shipped-arrow-bow', CONFIG.world) * 0.62,
    'z',
  );

  const slots: Slot[] = [];
  for (let i = 0; i < POOL; i++) {
    const arrow = arrowTemplate.clone(true);
    arrow.visible = false;
    arrow.traverse((obj) => {
      obj.userData.skipCameraCollision = true;
    });
    scene.add(arrow);

    slots.push({
      arrow,
      bolt: null,
      trail: -1,
      life: 0,
      maxLife: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      active: false,
      kind: 'arrow',
      damage: 0,
      impulse: 0,
      dirX: 0,
      dirZ: 1,
      originX: 0,
      originY: 0,
      originZ: 0,
      target: null,
      events: null,
      physics: null,
    });
  }
  let cursor = 0;

  const hide = (slot: Slot): void => {
    slot.active = false;
    if (slot.arrow) slot.arrow.visible = false;
    if (slot.bolt) {
      rangedJuice.releaseBoltBody(slot.bolt);
      slot.bolt = null;
    }
    if (slot.trail >= 0) {
      rangedJuice.releaseTrail(slot.trail);
      slot.trail = -1;
    }
    slot.target = null;
    slot.events = null;
    slot.physics = null;
  };

  const applyHit = (
    slot: Slot,
    target: Damageable,
    events: CombatEvents,
    p: { x: number; y: number; z: number },
  ): void => {
    const result = target.takeHit({
      damage: slot.damage,
      dirX: slot.dirX,
      dirZ: slot.dirZ,
      impulse: slot.impulse,
      stagger: false,
      reaction: knockReaction(slot.impulse),
    });
    rangedJuice.impactBurst(p.x, p.y, p.z, slot.kind, result.killed);
    emitMeleeOutcome(
      events,
      'ally',
      target,
      p,
      slot.dirX,
      slot.dirZ,
      result,
      false,
      slot.role,
    );
  };

  const resolveHit = (slot: Slot): void => {
    const target = slot.target;
    const events = slot.events;
    const physics = slot.physics;
    if (!target || !events || !physics) return;
    if (!target.alive || target.team !== 'hostile') {
      events.push({ kind: 'miss', source: 'ally', role: slot.role });
      return;
    }
    const from = { x: slot.originX, y: slot.originY, z: slot.originZ };
    if (!hasRangedLos(physics, from, target, slot.ignore)) {
      events.push({ kind: 'miss', source: 'ally', role: slot.role });
      return;
    }
    applyHit(slot, target, events, contactPoint(target, from));
  };

  const fire: ProjectilePool['fire'] = (opts) => {
    let slot: Slot | undefined;
    for (let i = 0; i < POOL; i++) {
      const candidate = slots[(cursor + i) % POOL]!;
      if (!candidate.active) {
        slot = candidate;
        break;
      }
    }
    slot ??= slots[cursor]!;
    cursor = (cursor + 1) % POOL;
    hide(slot);

    const len = Math.hypot(opts.dirX, opts.dirZ) || 1;
    const dx = opts.dirX / len;
    const dz = opts.dirZ / len;
    const travel = opts.maxRange / Math.max(opts.speed, 0.01);
    slot.active = true;
    slot.kind = opts.kind;
    slot.maxLife = travel;
    slot.life = travel;
    slot.vx = dx * opts.speed;
    slot.vy = 0;
    slot.vz = dz * opts.speed;
    slot.damage = opts.damage;
    slot.impulse = opts.impulse;
    slot.dirX = dx;
    slot.dirZ = dz;
    slot.originX = opts.x;
    slot.originY = opts.y;
    slot.originZ = opts.z;
    slot.target = opts.target;
    slot.events = opts.events;
    slot.physics = opts.physics;
    slot.ignore = opts.ignore;
    slot.role = opts.role;

    if (opts.kind === 'arrow' && slot.arrow) {
      slot.arrow.visible = true;
      slot.arrow.position.set(opts.x, opts.y, opts.z);
      slot.arrow.rotation.set(0, Math.atan2(dx, dz), 0);
    } else {
      const body = rangedJuice.takeBoltBody();
      slot.bolt = body;
      if (body) {
        rangedJuice.placeBoltBody(body, opts.x, opts.y, opts.z, 1, dx, dz);
      }
    }
    slot.trail = rangedJuice.attachTrail(
      opts.kind,
      opts.x,
      opts.y,
      opts.z,
      dx,
      dz,
    );
    // Bolts get their flash from allyMelee (spellCast path); arrows have none yet.
    if (opts.kind === 'arrow') rangedJuice.muzzleFlash(opts.x, opts.y, opts.z, dx, dz);
  };

  const update: ProjectilePool['update'] = (dt, targets) => {
    for (const slot of slots) {
      if (!slot.active) continue;
      // Clamp the last step to the remaining life so a long frame cannot pass maxRange.
      const stepDt = Math.min(dt, slot.life);
      slot.life -= dt;
      const fromX =
        slot.kind === 'arrow' && slot.arrow
          ? slot.arrow.position.x
          : slot.bolt
            ? slot.bolt.position.x
            : slot.originX;
      const fromY =
        slot.kind === 'arrow' && slot.arrow
          ? slot.arrow.position.y
          : slot.bolt
            ? slot.bolt.position.y
            : slot.originY;
      const fromZ =
        slot.kind === 'arrow' && slot.arrow
          ? slot.arrow.position.z
          : slot.bolt
            ? slot.bolt.position.z
            : slot.originZ;
      const x = fromX + slot.vx * stepDt;
      const y = fromY + slot.vy * stepDt;
      const z = fromZ + slot.vz * stepDt;

      const events = slot.events;
      const hit =
        slot.physics && events
          ? sweepProjectile(
              slot.physics,
              { x: fromX, y: fromY, z: fromZ },
              { x, y, z },
              targets,
              slot.ignore,
            )
          : null;
      if (hit?.target && events) {
        applyHit(slot, hit.target, events, hit.point);
        hide(slot);
        continue;
      }
      if (hit && events) {
        events.push({ kind: 'miss', source: 'ally', role: slot.role });
        rangedJuice.impactBurst(hit.point.x, hit.point.y, hit.point.z, slot.kind, false);
        hide(slot);
        continue;
      }

      if (slot.kind === 'arrow' && slot.arrow) {
        slot.arrow.position.set(x, y, z);
      } else if (slot.bolt) {
        const t = Math.max(0, slot.life / slot.maxLife);
        rangedJuice.placeBoltBody(
          slot.bolt,
          x,
          y,
          z,
          t,
          slot.dirX,
          slot.dirZ,
        );
      }
      if (slot.trail >= 0) rangedJuice.moveTrail(slot.trail, x, y, z);
      if (slot.life <= 0) {
        resolveHit(slot);
        hide(slot);
      }
    }
  };

  const clear: ProjectilePool['clear'] = () => {
    for (const slot of slots) hide(slot);
  };

  return { fire, update, clear };
}
