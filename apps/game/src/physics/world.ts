import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '@peak/game-config';

export type PhysicsWorld = {
  rapier: typeof RAPIER;
  world: RAPIER.World;
  eventQueue: RAPIER.EventQueue;
};

export async function createPhysicsWorld(): Promise<PhysicsWorld> {
  await RAPIER.init();
  const gravity = { x: 0, y: CONFIG.physics.gravity, z: 0 };
  const world = new RAPIER.World(gravity);
  world.timestep = CONFIG.physics.timestep;
  const eventQueue = new RAPIER.EventQueue(true);
  return { rapier: RAPIER, world, eventQueue };
}

export function stepPhysics(physics: PhysicsWorld): void {
  physics.world.timestep = CONFIG.physics.timestep;
  physics.world.step(physics.eventQueue);
}
