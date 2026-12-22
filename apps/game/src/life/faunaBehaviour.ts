import {
  CONFIG,
  faunaMotionForKind,
  type FaunaBand,
  type FaunaKind,
} from '@peak/game-config';
import {
  blocksPathCorridor,
  blocksPlayCorridor,
  wildness,
} from '../world/playCorridor';

export type FaunaPhase = 'idle' | 'walk' | 'eat' | 'alert' | 'flee' | 'return';

export type FaunaBehaviourState = {
  phase: FaunaPhase;
  timer: number;
  goalX: number;
  goalZ: number;
  homeX: number;
  homeZ: number;
  kind: FaunaKind;
  band: FaunaBand;
};

const ARRIVE_R = 0.55;
const LEASH_RETRIES = 12;

function randRange(lo: number, hi: number): number {
  return lo + Math.random() * (hi - lo);
}

export function createFaunaBehaviour(
  kind: FaunaKind,
  band: FaunaBand,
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
    kind,
    band,
  };
}

function goalAllowed(
  state: FaunaBehaviourState,
  x: number,
  z: number,
): boolean {
  if (state.band === 'forest') {
    if (blocksPlayCorridor(x, z)) return false;
    return wildness(x, z) >= CONFIG.fauna.minForestWildness;
  }
  if (blocksPathCorridor(x, z)) return false;
  const d = Math.hypot(
    x - CONFIG.landform.aps.hireHub.x,
    z - CONFIG.landform.aps.hireHub.z,
  );
  return d <= CONFIG.fauna.hubLivestockRadiusM;
}

function pickLeashGoal(state: FaunaBehaviourState): void {
  const motion = faunaMotionForKind(state.kind, CONFIG.fauna);
  for (let i = 0; i < LEASH_RETRIES; i++) {
    const r = motion.leashRadiusM * (0.35 + Math.random() * 0.65);
    const a = Math.random() * Math.PI * 2;
    const gx = state.homeX + Math.cos(a) * r;
    const gz = state.homeZ + Math.sin(a) * r;
    if (goalAllowed(state, gx, gz)) {
      state.goalX = gx;
      state.goalZ = gz;
      return;
    }
  }
  state.goalX = state.homeX;
  state.goalZ = state.homeZ;
}

/**
 * Advance idle / walk / eat / alert / flee / return.
 * Returns desired XZ velocity (m/s).
 */
export function stepFaunaBehaviour(
  state: FaunaBehaviourState,
  x: number,
  z: number,
  playerX: number,
  playerZ: number,
  dt: number,
): { vx: number; vz: number; faceX: number; faceZ: number; speedRef: number } {
  const motion = faunaMotionForKind(state.kind, CONFIG.fauna);
  const dxP = x - playerX;
  const dzP = z - playerZ;
  const distPlayer = Math.hypot(dxP, dzP);

  const enterFlee = distPlayer <= motion.fleeRadiusM;
  const enterAlert =
    !enterFlee &&
    distPlayer <= motion.alertOuterRadiusM &&
    state.phase !== 'flee' &&
    state.phase !== 'return';

  if (state.phase !== 'flee' && state.phase !== 'return' && enterFlee) {
    state.phase = 'flee';
    state.timer = 4;
  } else if (
    (state.phase === 'idle' || state.phase === 'eat') &&
    enterAlert
  ) {
    state.phase = 'alert';
    state.timer = motion.alertLingerSec;
  }

  let vx = 0;
  let vz = 0;
  let faceX = state.goalX - x;
  let faceZ = state.goalZ - z;
  let speedRef = motion.walkSpeed;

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
    vx = (faceX / len) * motion.gallopSpeed;
    vz = (faceZ / len) * motion.gallopSpeed;
    speedRef = motion.gallopSpeed;
    if (distPlayer >= motion.fleeClearRadiusM) {
      const homeDist = Math.hypot(x - state.homeX, z - state.homeZ);
      if (homeDist > motion.returnHomeDistM) {
        state.phase = 'return';
        state.goalX = state.homeX;
        state.goalZ = state.homeZ;
        state.timer = 18;
      } else {
        state.phase = 'idle';
        const [lo, hi] = CONFIG.fauna.idleSec;
        state.timer = randRange(lo, hi);
      }
    }
    return { vx, vz, faceX, faceZ, speedRef };
  }

  if (state.phase === 'return') {
    const dx = state.homeX - x;
    const dz = state.homeZ - z;
    const dist = Math.hypot(dx, dz);
    faceX = dx;
    faceZ = dz;
    speedRef = motion.walkSpeed;
    if (dist <= ARRIVE_R || state.timer <= 0) {
      state.phase = 'idle';
      const [lo, hi] = CONFIG.fauna.idleSec;
      state.timer = randRange(lo, hi);
    } else {
      vx = (dx / dist) * motion.walkSpeed;
      vz = (dz / dist) * motion.walkSpeed;
    }
    if (enterFlee) {
      state.phase = 'flee';
      state.timer = 4;
    }
    return { vx, vz, faceX, faceZ, speedRef };
  }

  if (state.phase === 'alert') {
    faceX = -dxP;
    faceZ = -dzP;
    if (state.timer <= 0) {
      state.phase = 'idle';
      const [lo, hi] = CONFIG.fauna.idleSec;
      state.timer = randRange(lo, hi);
    }
    return { vx: 0, vz: 0, faceX, faceZ, speedRef: 0 };
  }

  if (state.phase === 'idle') {
    if (state.timer <= 0) {
      if (Math.random() < motion.eatChance) {
        state.phase = 'eat';
        const [lo, hi] = CONFIG.fauna.eatSec;
        state.timer = randRange(lo, hi);
      } else {
        pickLeashGoal(state);
        state.phase = 'walk';
        state.timer = CONFIG.fauna.walkTimeoutSec;
      }
    }
  } else if (state.phase === 'eat') {
    faceX = state.homeX - x;
    faceZ = state.homeZ - z;
    if (state.timer <= 0) {
      state.phase = 'idle';
      const [lo, hi] = CONFIG.fauna.idleSec;
      state.timer = randRange(lo, hi);
    }
  } else {
    const dx = state.goalX - x;
    const dz = state.goalZ - z;
    const dist = Math.hypot(dx, dz);
    faceX = dx;
    faceZ = dz;
    if (dist > ARRIVE_R && state.timer > 0) {
      vx = (dx / dist) * motion.walkSpeed;
      vz = (dz / dist) * motion.walkSpeed;
      speedRef = motion.walkSpeed;
    } else {
      state.phase = 'idle';
      const [lo, hi] = CONFIG.fauna.idleSec;
      state.timer = randRange(lo, hi);
    }
  }

  return { vx, vz, faceX, faceZ, speedRef };
}