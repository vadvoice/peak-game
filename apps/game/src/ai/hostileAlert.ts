import { CONFIG } from '@peak/game-config';
import type { PartyTarget } from './enemyBrain';

export type HostileAlertStep = {
  vx: number;
  vz: number;
  faceX: number;
  faceZ: number;
  brace: boolean;
  /** True when alert linger elapsed and combat chase may start. */
  readyForChase: boolean;
};

export function beginHostileAlert(timerSec?: number): number {
  return timerSec ?? CONFIG.enemy.duty.alertLingerSec;
}

export function stepHostileAlert(
  x: number,
  z: number,
  target: PartyTarget,
  timerSec: number,
  dt: number,
  canBlock: boolean,
): { step: HostileAlertStep; timerSec: number } {
  const pos = target.position();
  const dx = pos.x - x;
  const dz = pos.z - z;
  const dist = Math.hypot(dx, dz);
  const faceX = dist > 1e-4 ? dx : 0;
  const faceZ = dist > 1e-4 ? dz : 1;
  const nextTimer = timerSec - dt;
  const brace =
    canBlock && dist <= CONFIG.enemy.ringRadius + 0.6 && nextTimer > 0;
  return {
    timerSec: nextTimer,
    step: {
      vx: 0,
      vz: 0,
      faceX,
      faceZ,
      brace,
      readyForChase: nextTimer <= 0,
    },
  };
}