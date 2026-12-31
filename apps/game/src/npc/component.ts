// NPC component: a brain, its context, and optionally a model on a holder. The brain is a parameter (WANDER_BRAIN,
// VILLAGER_BRAIN…). The body is optional: a caller with its own physics body (the hub villager) passes its holder
// and `place: false`, steps the brain with `think`, and moves the body itself.
import * as THREE from 'three';
import { createBrain, stepBrain, type Brain, type BrainDef } from '@peak/sim';
import type { NpcModel } from './model';

/** Fields every NPC brain context shares: position, velocity intent and facing intent. */
export type NpcCtx = { x: number; z: number; vx: number; vz: number; faceX: number; faceZ: number };

export type NpcOptions<C extends NpcCtx> = {
  /** Brain definition and its context (built by the caller so the caller keeps its own tuning and seats). */
  def: BrainDef<C>;
  ctx: C;
  /** Model to place on a new holder. Omit when the caller owns the holder (see `holder`). */
  model?: NpcModel;
  /** Existing holder to pose instead of a new one (the caller's body mesh). */
  holder?: THREE.Group;
  /** False when another system places the holder (a physics body). `pose` then does nothing. Default true. */
  place?: boolean;
  /** Initial heading in radians (model forward is +z). */
  yaw?: number;
  /** Facing ease rate per second toward the brain's facing intent. */
  faceEase?: number;
  /** Moves the context by the brain's velocity intent over dt. Used by `tick`. */
  integrate?: (c: C, dt: number) => void;
  /** Ground height under an XZ point; the holder rests on it. Required when `place` is true. */
  groundY?: (x: number, z: number) => number;
};

export type Npc<C extends NpcCtx> = {
  model: NpcModel | null;
  /** Holds the model (or the caller's holder); posed by `pose` when `place` is true. */
  holder: THREE.Group;
  ctx: C;
  brain: Brain<C>;
  yaw: number;
  /** Brain half: the percepts are set by `sense`, then the brain steps once. Intent is left in ctx. */
  think(dt: number, sense: (c: C) => void): void;
  /** Pose half: places the holder from ctx and eases its heading. Call once before the first frame with dt 0. */
  pose(dt: number): void;
  /** One frame: think, then integrate the intent, then pose. */
  tick(dt: number, sense: (c: C) => void): void;
};

export function createNpc<C extends NpcCtx>(opts: NpcOptions<C>): Npc<C> {
  const place = opts.place !== false;
  const holder = opts.holder ?? new THREE.Group();
  if (opts.model && !opts.holder) holder.add(opts.model.inst);
  const npc: Npc<C> = {
    model: opts.model ?? null,
    holder,
    ctx: opts.ctx,
    brain: createBrain(opts.def, opts.ctx),
    yaw: opts.yaw ?? 0,
    think(dt, sense) {
      sense(npc.ctx);
      stepBrain(npc.brain, npc.ctx, dt);
    },
    pose(dt) {
      if (!place || !opts.groundY) return;
      const c = npc.ctx;
      holder.position.set(c.x, opts.groundY(c.x, c.z), c.z);
      if (c.faceX !== 0 || c.faceZ !== 0) {
        const target = Math.atan2(c.faceX, c.faceZ);
        const diff = ((target - npc.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
        npc.yaw += diff * (1 - Math.exp(-(opts.faceEase ?? 0) * dt));
      }
      holder.rotation.y = npc.yaw;
      holder.updateMatrixWorld(true);
    },
    tick(dt, sense) {
      npc.think(dt, sense);
      opts.integrate?.(npc.ctx, dt);
      npc.pose(dt);
    },
  };
  return npc;
}
