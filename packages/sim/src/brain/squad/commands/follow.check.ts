/** Self-check for the follow command. Run: `apps/api/node_modules/.bin/tsx packages/sim/src/brain/squad/commands/follow.check.ts`. */
import { followIntent, type FollowTune } from './follow';
import { createSquadCtx } from '../index';
import type { SquadCtx, SquadRole, SquadTuning } from '../types';

function assert(ok: boolean, msg: string): void {
  if (!ok) throw new Error(`follow.check: ${msg}`);
}
const near = (a: number, b: number, msg: string) => assert(Math.abs(a - b) < 0.01, `${msg} (got ${a}, want ${b})`);

const TUNE = {
  stance: {
    none: { leashM: 14, aggroM: 6, urgency: 0.4, maxSpeed: 4.2, catchUp: 1.15 },
    follow: { leashM: 6, aggroM: 10, urgency: 1, maxSpeed: 8.5, catchUp: 3.6 },
    hold: { leashM: 4, aggroM: 9, urgency: 1, maxSpeed: 3, catchUp: 3.6 },
    charge: { leashM: 30, aggroM: 25, urgency: 1, maxSpeed: 5.4, catchUp: 3.6 },
  },
  walkSpeed: 6,
  minKeepSpeed: 0.55,
  jogSpeed: 5.4,
  dodgeBurstMult: 0.65,
  windupSec: 0.45,
  ackSec: 0.28,
  ackCloseM: 1.2,
  arriveM: 0.45,
  comfortM: 2.4,
  keepUpRadiusM: 6,
  maxAttackers: 3,
  overcrowdPenalty: 4,
  retargetSec: 0.25,
  engageSlackM: 0.5,
  interceptM: 4.5,
  coverM: 2.2,
  fallbackHp: 0.3,
  fallbackRecoverHp: 0.55,
  kiteM: 3.2,
  kiteStepM: 1.8,
  behindM: 2.2,
  follow: {
    lagM: { fighter: 0, archer: 1.2, mage: 2.2 },
    intercept: { fighter: true, archer: false, mage: false },
  },
} as unknown as SquadTuning & { follow: FollowTune };

/** Member at (sx, sz) on its orbit (angle 0 = +x side of hero), hero at origin facing +z. */
function member(role: SquadRole, sx: number, sz: number): SquadCtx {
  const c = createSquadCtx(TUNE, role);
  c.p.order = 'follow';
  c.p.self.id = 99;
  c.p.self.x = sx;
  c.p.self.z = sz;
  c.p.self.fightRange = 1.4;
  c.p.self.speedScale = 1;
  c.p.self.orbitAngle = 0;
  c.p.self.orbitR = 2;
  c.p.self.ranged = role !== 'fighter';
  c.p.hero = { x: 0, z: 0, yaw: 0.5, down: false };
  return c;
}

// 1. Far from the hero: moves toward a ring at comfortM, at catch-up speed, facing its move.
{
  const c = member('fighter', 20, 0);
  assert(followIntent(c), 'far follow is handled');
  assert(c.out.go !== null, 'far member moves');
  near(Math.hypot(c.out.go!.x, c.out.go!.z), TUNE.comfortM, 'far member catches up onto the comfort ring');
  assert(c.out.go!.x < 20, 'far member closes toward the hero');
  assert(c.out.speed > 0 && c.out.speed <= TUNE.stance.follow.maxSpeed, 'far speed in range');
  assert(c.out.yaw === null, 'moving member faces its movement');
  assert(c.out.focusId === -1 && !c.out.allowMelee, 'no threat, no fight');
}

// 2. On the spot: stands still, faces the hero.
{
  const c = member('fighter', 2, 0);
  assert(followIntent(c), 'on-spot follow is handled');
  assert(c.out.go === null && c.out.speed === 0, 'on the spot stands still');
  near(c.out.yaw!, 0.5, 'on the spot faces the hero yaw');
}

// 3. Threat on the hero, in aggro: fighter steps out to intercept and faces it.
{
  const c = member('fighter', 2, 0);
  c.p.threats = [{ id: 7, x: 0, z: 3 }];
  assert(followIntent(c), 'intercept is handled');
  assert(c.out.go !== null && c.out.go.x === 0 && c.out.go.z === 3, 'fighter steps out to the threat');
  assert(c.out.focusId === 7 && !c.out.allowMelee, 'intercept focuses the threat, no swing yet');
  near(c.out.yaw!, Math.atan2(0 - 2, 3 - 0), 'intercept faces the threat');
}

// 4. Threat in reach: fighter stands and swings.
{
  const c = member('fighter', 2, 0);
  c.p.threats = [{ id: 8, x: 3, z: 0 }];
  assert(followIntent(c), 'in-reach fight is handled');
  assert(c.out.go === null && c.out.allowMelee && c.out.focusId === 8, 'in reach: stand and swing');
}

// 5. Threat in aggro but not on the hero: archer faces it and shoots, does not leave the spot.
{
  const c = member('archer', 2 + 1.2, 0);
  c.p.threats = [{ id: 5, x: 2 + 1.2, z: 6 }];
  assert(followIntent(c), 'archer follow with threat is handled');
  assert(c.out.go === null, 'archer does not chase a threat off the hero');
  assert(c.out.focusId === 5 && c.out.allowMelee, 'archer shoots the threat in aggro');
  near(c.out.yaw!, 0, 'archer faces the threat');
}

// 6. Threat gone after the intercept: fighter returns to its spot.
{
  const c = member('fighter', 4, 0);
  c.p.threats = [];
  assert(followIntent(c), 'return is handled');
  assert(c.out.go !== null && c.out.go.x < 4, 'threat gone: walks back toward the spot');
  near(Math.hypot(c.out.go!.x, c.out.go!.z), 2, 'return target is the orbit spot');
}

// 7. Role lag: archer sits further out than the fighter on the same orbit.
{
  const c = member('archer', 2, 0);
  assert(followIntent(c), 'archer lag is handled');
  assert(c.out.go !== null, 'archer off its lagged spot walks out to it');
  near(c.out.go!.x, 2 + 1.2, 'archer spot sits lagM further out');
}

// 8. Hero down or another order: not handled, role brain decides.
{
  const down = member('fighter', 2, 0);
  down.p.hero.down = true;
  assert(!followIntent(down), 'hero down is left to cover/fallback');
  const hold = member('fighter', 2, 0);
  hold.p.order = 'hold';
  assert(!followIntent(hold), 'non-follow order is not handled');
}
declare const console: { log: (m: string) => void };
console.log('follow.check: ok (far catch-up, on-spot idle, fighter intercept, in-reach swing, archer aggro-face, return to spot, role lag, hero-down hand-off)');
