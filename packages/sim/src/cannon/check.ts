/**
 * Headless self-check for the cannon hand state machine, ballistics and drive maths in @peak/sim.
 * Run: `pnpm --filter @peak/sim check-cannon`.
 */
import {
  barrelDir,
  createHandState,
  driveFor,
  stepBall,
  stepHand,
  type Ball,
  type HandInput,
  type HandState,
} from '../index';

declare const console: { log(msg: string): void };

let checks = 0;
function ok(cond: boolean, msg: string): void {
  checks += 1;
  if (!cond) throw new Error(`check-cannon: ${msg}`);
}
const near = (a: number, b: number, eps = 1e-6): boolean => Math.abs(a - b) <= eps;

const base: HandInput = {
  dt: 0.1,
  pickupSec: 0.3,
  loadSec: 0.5,
  fuseSec: 0.4,
  fireHoldSec: 0.2,
  tap: false,
  held: false,
  interrupt: false,
  moving: false,
  fwd: 0,
  nearPile: false,
  nearCannon: false,
  nearRear: false,
  loaded: false,
  downed: false,
};
const step = (s: HandState, e: Partial<HandInput>) => stepHand(s, { ...base, ...e });

// Pickup: a tap beside the pile starts the timed pickup, which ends with the ball in hand.
{
  const s = createHandState();
  const first = step(s, { tap: true, nearPile: true });
  ok(s.mode === 'picking' && first.pose === 'pickup', 'a tap beside the pile starts a pickup');
  for (let i = 0; i < 3; i += 1) step(s, {});
  ok(s.mode === 'free' && s.ball, 'the pickup completes with the ball in hand');
}

// Load: a hold beside the loaded-less cannon completes after loadSec; a release resets the hold.
{
  const s: HandState = { mode: 'free', ball: true, t: 0 };
  step(s, { tap: true, nearCannon: true, held: true });
  ok(s.mode === 'loading', 'a tap with the ball starts the load');
  const out = [0, 1, 2, 3, 4].map(() => step(s, { held: true, nearCannon: true }));
  ok(out.some((o) => o.loaded) && s.mode === 'free' && !s.ball, 'a full hold seats the ball');
  const r: HandState = { mode: 'free', ball: true, t: 0 };
  step(r, { tap: true, nearCannon: true });
  step(r, { held: false, nearCannon: true });
  ok(r.mode === 'free' && r.ball, 'letting go before the load ends keeps the ball in hand');
}

// Fire: aim after a loaded cannon, then the hold arms the fuse and the fuse fires the shot once.
{
  const s: HandState = { mode: 'free', ball: false, t: 0 };
  step(s, { tap: true, nearCannon: true, loaded: true, held: true });
  ok(s.mode === 'aim' && s.t === -1, 'a tap at a loaded cannon enters aim');
  step(s, { held: false, nearCannon: true, loaded: true });
  let fired = 0;
  for (let i = 0; i < 10; i += 1) if (step(s, { held: true, nearCannon: true, loaded: true }).fired) fired += 1;
  ok(fired === 1 && s.mode === 'free', 'the fuse fires exactly one shot');
}

// Downed clears the hand at once.
{
  const s: HandState = { mode: 'fuse', ball: false, t: 0.1 };
  step(s, { downed: true });
  ok(s.mode === 'free' && s.t === 0, 'downed cancels a lit fuse');
}

// Ballistics: from ground level at 45 degrees the apex is (v sin)^2 / 2g and the flat range v^2 sin 2 / g.
{
  const g = -10;
  const v = 10;
  const dir = barrelDir(0, Math.PI / 4);
  ok(near(dir.y, Math.SQRT1_2) && near(dir.z, Math.SQRT1_2) && near(dir.x, 0), 'barrel at 45 degrees on yaw 0 points +Z and up');
  const b: Ball = { x: 0, y: 0, z: 0, vx: 0, vy: v * dir.y, vz: v * dir.z };
  let apex = 0;
  const dt = 1 / 1000;
  for (let i = 0; i < 5000; i += 1) {
    stepBall(b, dt, g);
    apex = Math.max(apex, b.y);
    if (b.y < 0) break;
  }
  ok(near(apex, (v * v * 0.5) / (2 * -g), 0.05), 'apex matches (v sin)^2 / 2g');
  ok(near(b.z, (v * v) / -g, 0.2), 'range matches v^2 / g');
}

// Drive: the gunner stands beside the rear point, and idle grip walks back to the rear point.
{
  const cannon = { x: 0, z: 0, yaw: 0 };
  const grip = driveFor('grip', 0, cannon, 2, 1.5, 1);
  ok(grip !== null && near(grip.z, -2) && grip.speedMps === 1.5 && !grip.backwards, 'grip walks to the rear point at push speed');
  ok(driveFor('picking', 0, cannon, 2, 1.5, 1) === null, 'no drive outside grip, aim and fuse');
}

console.log(`check-cannon: ${checks} checks passed`);
