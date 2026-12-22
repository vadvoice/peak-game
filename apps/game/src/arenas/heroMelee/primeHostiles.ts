import type { Enemy } from '../../units/enemy';

export function primeArenaHostiles(hostiles: readonly Enemy[]): void {
  for (const enemy of hostiles) {
    enemy.brain.phase = 'chase';
    enemy.brain.timer = 0;
    enemy.duty.activityId = null;
  }
}

export function respawnArenaHostiles(hostiles: readonly Enemy[]): void {
  for (const enemy of hostiles) {
    enemy.respawnHome();
  }
  primeArenaHostiles(hostiles);
}