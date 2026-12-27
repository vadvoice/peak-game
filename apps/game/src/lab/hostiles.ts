import type { Enemy } from '../units/enemy';

/** Chase at once (the `?units=N` stress run); the default pad leaves hostiles on duty until the hero comes near. */
export function primeHostiles(hostiles: readonly Enemy[]): void {
  for (const enemy of hostiles) {
    enemy.brain.phase = 'chase';
    enemy.brain.timer = 0;
    enemy.duty.activityId = null;
  }
}

export function respawnHostiles(hostiles: readonly Enemy[], aggroOnSpawn: boolean): void {
  for (const enemy of hostiles) {
    enemy.respawnHome();
  }
  if (aggroOnSpawn) primeHostiles(hostiles);
}
