import { CONFIG } from '@peak/game-config';

export type FaunaPhase = 'idle' | 'walk' | 'eat' | 'flee';

export type FaunaBehaviourState = {
  phase: FaunaPhase;
  timer: number;
  goalX: number;
  goalZ: number;
  homeX: number;
  homeZ: number;
};

const ARRIVE_R = 0.55;

function randRange(lo: number, hi: number): number {
  return lo + Math.random() * (hi - lo);
}

export function createFaunaBehaviour(
  homeX: number,
  homeZ: number,
): FaunaBehaviourState {
  const [lo, hi] = CONFIG.fauna.idleSec;
  return {
    phase: 'idle',
    timer: randRange(lo, hi),
    goalX: homeX,
    goalZ: homeZ,
    homeX,
    homeZ,
  };
}

function pickLeashGoal(state: FaunaBehaviourState): void {
  const r = CONFIG.fauna.leashRadiusM * (0.35 + Math.random() * 0.65);
  const a = Math.random() * Math.PI * 2;
  state.goalX = state.homeX + Math.cos(a) * r;
  state.goalZ = state.homeZ + Math.sin(a) * r;
}

/**
 * Advance idle / walk / eat / flee. Returns desired XZ velocity (m/s).
 */
export function stepFaunaBehaviour(
  state: FaunaBehaviourState,
  x: number,
  z: number,
  playerX: number,
  playerZ: number,
  dt: number,
): { vx: number; vz: number; faceX: number; faceZ: number } {
  const fauna = CONFIG.fauna;
  const dxP = x - playerX;
  const dzP = z - playerZ;
  const distPlayer = Math.hypot(dxP, dzP);

  if (state.phase !== 'flee' && distPlayer <= fauna.fleeRadiusM) {
    state.phase = 'flee';
    state.timer = 4;
  }

  let vx = 0;
  let vz = 0;
  let faceX = state.goalX - x;
  let faceZ = state.goalZ - z;

  state.timer -= dt;

  if (state.phase === 'flee') {
    if (distPlayer < 0.15) {
      faceX = Math.cos(Math.random() * Math.PI * 2);
      faceZ = Math.sin(Math.random() * Math.PI * 2);
    } else {
      faceX = dxP;
      faceZ = dzP;
    }
    const len = Math.hypot(faceX, faceZ) || 1;
    vx = (faceX / len) * fauna.gallopSpeed;
    vz = (faceZ / len) * fauna.gallopSpeed;
    if (distPlayer >= fauna.fleeClearRadiusM) {
      state.phase = 'idle';
      const [lo, hi] = fauna.idleSec;
      state.timer = randRange(lo, hi);
      state.goalX = state.homeX;
      state.goalZ = state.homeZ;
    }
    return { vx, vz, faceX, faceZ };
  }

  if (state.phase === 'idle') {
    if (state.timer <= 0) {
      if (Math.random() < fauna.eatChance) {
        state.phase = 'eat';
        const [lo, hi] = fauna.eatSec;
        state.timer = randRange(lo, hi);
      } else {
        pickLeashGoal(state);
        state.phase = 'walk';
        state.timer = fauna.walkTimeoutSec;
      }
    }
  } else if (state.phase === 'eat') {
    faceX = state.homeX - x;
    faceZ = state.homeZ - z;
    if (state.timer <= 0) {
      state.phase = 'idle';
      const [lo, hi] = fauna.idleSec;
      state.timer = randRange(lo, hi);
    }
  } else {
    const dx = state.goalX - x;
    const dz = state.goalZ - z;
    const dist = Math.hypot(dx, dz);
    faceX = dx;
    faceZ = dz;
    if (dist > ARRIVE_R && state.timer > 0) {
      vx = (dx / dist) * fauna.walkSpeed;
      vz = (dz / dist) * fauna.walkSpeed;
    } else {
      state.phase = 'idle';
      const [lo, hi] = fauna.idleSec;
      state.timer = randRange(lo, hi);
    }
  }

  return { vx, vz, faceX, faceZ };
}
