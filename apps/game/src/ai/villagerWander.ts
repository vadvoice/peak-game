import { CONFIG } from '@peak/game-config';

export type WanderPhase = 'idle' | 'walk' | 'busy';

export type VillagerWanderState = {
  phase: WanderPhase;
  timer: number;
  goalX: number;
  goalZ: number;
  homeX: number;
  homeZ: number;
};

const IDLE_MIN = 1.2;
const IDLE_MAX = 3.2;
const BUSY_MIN = 0.8;
const BUSY_MAX = 1.8;
const ARRIVE_R = 0.45;

export function createWanderState(
  homeX: number,
  homeZ: number,
): VillagerWanderState {
  return {
    phase: 'idle',
    timer: IDLE_MIN + Math.random() * (IDLE_MAX - IDLE_MIN),
    goalX: homeX,
    goalZ: homeZ,
    homeX,
    homeZ,
  };
}

function pickGoal(state: VillagerWanderState): void {
  const r = CONFIG.hub.wanderRadius * (0.35 + Math.random() * 0.65);
  const a = Math.random() * Math.PI * 2;
  state.goalX = state.homeX + Math.cos(a) * r;
  state.goalZ = state.homeZ + Math.sin(a) * r;
}

/**
 * Advance idle/walk/busy. Returns desired XZ velocity (m/s) for this frame.
 */
export function stepVillagerWander(
  state: VillagerWanderState,
  x: number,
  z: number,
  dt: number,
): { vx: number; vz: number; faceX: number; faceZ: number } {
  const speed = CONFIG.hub.walkSpeed;
  let vx = 0;
  let vz = 0;
  let faceX = state.goalX - x;
  let faceZ = state.goalZ - z;

  state.timer -= dt;

  if (state.phase === 'idle') {
    if (state.timer <= 0) {
      if (Math.random() < 0.28) {
        state.phase = 'busy';
        state.timer = BUSY_MIN + Math.random() * (BUSY_MAX - BUSY_MIN);
        // Face toward home / well while "busy".
        faceX = state.homeX - x;
        faceZ = state.homeZ - z;
      } else {
        pickGoal(state);
        state.phase = 'walk';
        state.timer = 6;
      }
    }
  } else if (state.phase === 'busy') {
    faceX = state.homeX - x;
    faceZ = state.homeZ - z;
    if (state.timer <= 0) {
      state.phase = 'idle';
      state.timer = IDLE_MIN + Math.random() * (IDLE_MAX - IDLE_MIN);
    }
  } else {
    const dx = state.goalX - x;
    const dz = state.goalZ - z;
    const dist = Math.hypot(dx, dz);
    faceX = dx;
    faceZ = dz;
    if (dist <= ARRIVE_R || state.timer <= 0) {
      state.phase = 'idle';
      state.timer = IDLE_MIN + Math.random() * (IDLE_MAX - IDLE_MIN);
    } else {
      vx = (dx / dist) * speed;
      vz = (dz / dist) * speed;
    }
  }

  return { vx, vz, faceX, faceZ };
}
