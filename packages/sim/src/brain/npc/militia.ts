import type { BrainDef } from '../machine';
import type { MilitiaTuning, NpcFoe } from './types';

/**
 * Militia (player side, guards a post). Percepts: position, hp, foes. Intents: velocity, face,
 * `strike` (foe index to hit this step, -1 for none), `alarmRaised` (set on the step an alarm starts).
 */
export type MilitiaCtx = {
  t: MilitiaTuning;
  walkSpeed: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  postX: number;
  postZ: number;
  foes: readonly NpcFoe[];
  target: number;
  strikeCd: number;
  /** Seconds in the current state (reset on enter). */
  sec: number;
  vx: number;
  vz: number;
  faceX: number;
  faceZ: number;
  strike: number;
  alarmRaised: boolean;
};

const dist = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);

/** Nearest living foe the militia can see and that stays inside the leash, or -1. */
function pickFoe(c: MilitiaCtx): number {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < c.foes.length; i++) {
    const f = c.foes[i]!;
    if (!f.alive) continue;
    if (dist(f.x, f.z, c.postX, c.postZ) > c.t.leashM) continue;
    const d = dist(f.x, f.z, c.x, c.z);
    if (d <= c.t.sightM && d < bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}

/** Walk toward (gx, gz) at speed; face it. Returns true when within arriveR. */
function walkTo(c: MilitiaCtx, gx: number, gz: number, speed: number): boolean {
  const dx = gx - c.x;
  const dz = gz - c.z;
  const d = Math.hypot(dx, dz);
  c.faceX = dx;
  c.faceZ = dz;
  c.vx = 0;
  c.vz = 0;
  if (d <= c.t.arriveR) return true;
  c.vx = (dx / d) * speed;
  c.vz = (dz / d) * speed;
  return false;
}

function cooldown(c: MilitiaCtx, dt: number): void {
  c.strikeCd -= dt;
  c.sec += dt;
}

export const MILITIA_BRAIN: BrainDef<MilitiaCtx> = {
  initial: 'post',
  interrupt: (c) => (c.hp <= 0 ? 'down' : null),
  states: {
    post: {
      enter: (c) => {
        c.target = -1;
        c.sec = 0;
      },
      tick: (c, dt) => {
        cooldown(c, dt);
        c.vx = 0;
        c.vz = 0;
        const i = pickFoe(c);
        if (i >= 0) {
          c.target = i;
          return 'alarm';
        }
        if (dist(c.x, c.z, c.postX, c.postZ) > c.t.arriveR) return 'return';
      },
    },
    alarm: {
      enter: (c) => {
        c.alarmRaised = true;
        c.sec = 0;
      },
      tick: (c, dt) => {
        cooldown(c, dt);
        const f = c.foes[c.target];
        if (f) {
          c.faceX = f.x - c.x;
          c.faceZ = f.z - c.z;
        }
        c.vx = 0;
        c.vz = 0;
        if (c.sec >= c.t.alarmSec) return 'engage';
      },
    },
    engage: {
      enter: (c) => {
        c.sec = 0;
      },
      tick: (c, dt) => {
        cooldown(c, dt);
        if (dist(c.x, c.z, c.postX, c.postZ) > c.t.leashM) return 'return';
        let f = c.foes[c.target];
        if (!f || !f.alive || dist(f.x, f.z, c.postX, c.postZ) > c.t.leashM) {
          c.target = pickFoe(c);
          f = c.foes[c.target];
          if (!f) return 'return';
        }
        const d = dist(f.x, f.z, c.x, c.z);
        if (d > c.t.attackRangeM) {
          walkTo(c, f.x, f.z, c.t.runSpeed);
        } else {
          c.vx = 0;
          c.vz = 0;
          c.faceX = f.x - c.x;
          c.faceZ = f.z - c.z;
          if (c.strikeCd <= 0) {
            c.strike = c.target;
            c.strikeCd = c.t.attackIntervalSec;
          }
        }
      },
    },
    return: {
      tick: (c, dt) => {
        cooldown(c, dt);
        // Re-engage only from inside the leash, or a militia chased past it would bounce back.
        const i = dist(c.x, c.z, c.postX, c.postZ) <= c.t.leashM ? pickFoe(c) : -1;
        if (i >= 0) {
          c.target = i;
          return 'alarm';
        }
        if (walkTo(c, c.postX, c.postZ, c.walkSpeed)) return 'post';
      },
    },
    down: {
      enter: (c) => {
        c.sec = 0;
        c.vx = 0;
        c.vz = 0;
        c.target = -1;
      },
      tick: (c, dt) => {
        c.sec += dt;
        if (c.sec >= c.t.downSec) {
          c.hp = c.maxHp;
          return 'return';
        }
      },
    },
  },
};
