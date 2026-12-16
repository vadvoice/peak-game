import { CONFIG } from '@peak/game-config';
import type { Damageable } from '../combat/melee';
import type { PhysicsWorld } from '../physics/world';
import type { Ally } from '../units/ally';
import { avoidRushDirection } from './obstacleSteer';
import {
  chargeTargetValid,
  filterChargeHostiles,
  pickChargeTarget,
} from './chargeTarget';
import type { MainCharacterPose } from './formation';

export type ChargeSteerMode = 'hold' | 'rush' | 'engage';

export type ChargeSteer = {
  vx: number;
  vz: number;
  yaw: number | null;
  /** True when closing the gap (builds momentum). */
  seeking: boolean;
  mode: ChargeSteerMode;
};

export type ChargeOrderBrain = {
  phase: 'windup' | 'rush' | 'idle';
  windupLeft: number;
  noTargetTimer: number;
  enter: () => void;
  exit: () => void;
  steerAlly: (
    ally: Ally,
    allies: readonly Ally[],
    pose: MainCharacterPose,
    hostiles: readonly Damageable[],
    dt: number,
    hornMove: number,
  ) => ChargeSteer;
  tickSquad: (dt: number, localHostileCount: number) => boolean;
  fillLocal: (
    pose: MainCharacterPose,
    hostiles: readonly Damageable[],
    out: Damageable[],
  ) => void;
};

const ZERO: ChargeSteer = {
  vx: 0,
  vz: 0,
  yaw: null,
  seeking: false,
  mode: 'hold',
};

export function createChargeOrderBrain(
  physics: PhysicsWorld,
): ChargeOrderBrain {
  const { rapier: RAPIER, world } = physics;
  let phase: 'windup' | 'rush' | 'idle' = 'idle';
  let windupLeft = 0;
  let noTargetTimer = 0;

  return {
    get phase() {
      return phase;
    },
    get windupLeft() {
      return windupLeft;
    },
    get noTargetTimer() {
      return noTargetTimer;
    },
    enter() {
      phase = 'windup';
      windupLeft = CONFIG.party.chargeWindupSec;
      noTargetTimer = 0;
    },
    exit() {
      phase = 'idle';
      windupLeft = 0;
      noTargetTimer = 0;
    },
    fillLocal(pose, hostiles, out) {
      filterChargeHostiles(pose, hostiles, out);
    },
    tickSquad(dt, localHostileCount) {
      if (phase === 'idle') return false;

      if (phase === 'windup') {
        windupLeft -= dt;
        if (windupLeft <= 0) {
          windupLeft = 0;
          phase = 'rush';
        }
      }

      if (localHostileCount === 0) {
        noTargetTimer += dt;
        if (noTargetTimer >= CONFIG.party.chargeFallbackSec) {
          phase = 'idle';
          noTargetTimer = 0;
          return true;
        }
      } else {
        noTargetTimer = 0;
      }
      return false;
    },
    steerAlly(ally, allies, _pose, localHostiles, dt, hornMove) {
      if (phase === 'idle') return ZERO;

      if (phase === 'windup') {
        ally.chargeTarget = null;
        ally.chargeSprintTime = 0;
        if (localHostiles.length === 0) return ZERO;
        const face = nearestLocal(ally, localHostiles);
        if (!face) return ZERO;
        const t = ally.body.translation();
        const p = face.position();
        return {
          vx: 0,
          vz: 0,
          yaw: Math.atan2(p.x - t.x, p.z - t.z),
          seeking: false,
          mode: 'hold',
        };
      }

      if (localHostiles.length === 0) {
        ally.chargeTarget = null;
        ally.chargeSprintTime = 0;
        return ZERO;
      }

      const t = ally.body.translation();
      ally.chargeRetargetCd -= dt;
      const needPick =
        ally.chargeRetargetCd <= 0 ||
        !chargeTargetValid(ally.chargeTarget, localHostiles);
      if (needPick) {
        ally.chargeTarget = pickChargeTarget(
          t.x,
          t.z,
          localHostiles,
          allies,
          ally,
        );
        ally.chargeRetargetCd = CONFIG.party.chargeRetargetSec;
      }

      const target = ally.chargeTarget;
      if (!target) return ZERO;

      const p = target.position();
      const dx = p.x - t.x;
      const dz = p.z - t.z;
      const dist = Math.hypot(dx, dz);
      const yaw = dist > 1e-4 ? Math.atan2(dx, dz) : ally.yaw;
      const meleeRange = CONFIG.combat.allyRange;

      // Engage: stand and fight with normal saber — Charge only closed the gap.
      if (dist <= meleeRange) {
        ally.chargeSprintTime = 0;
        return {
          vx: 0,
          vz: 0,
          yaw,
          seeking: false,
          mode: 'engage',
        };
      }

      if (dist < 1e-4) {
        return { vx: 0, vz: 0, yaw, seeking: true, mode: 'rush' };
      }

      const dir = avoidRushDirection(RAPIER, world, ally, dx, dz, dist);
      const speed =
        CONFIG.party.followMaxSpeed *
        CONFIG.party.chargeSpeedMult *
        ally.speedScale *
        hornMove;

      ally.chargeSprintTime += dt;
      if (ally.chargeSprintTime >= CONFIG.party.chargeMomentumBuildSec) {
        ally.chargeMomentum = 1;
      }

      return {
        vx: dir.x * speed,
        vz: dir.z * speed,
        yaw: Math.atan2(dir.x, dir.z),
        seeking: true,
        mode: 'rush',
      };
    },
  };
}

function nearestLocal(
  ally: Ally,
  localHostiles: readonly Damageable[],
): Damageable | null {
  const t = ally.body.translation();
  let best: Damageable | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < localHostiles.length; i++) {
    const h = localHostiles[i]!;
    const p = h.position();
    const d = Math.hypot(p.x - t.x, p.z - t.z);
    if (d < bestDist) {
      bestDist = d;
      best = h;
    }
  }
  return best;
}
