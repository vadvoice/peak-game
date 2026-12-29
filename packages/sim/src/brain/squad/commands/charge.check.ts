/** Self-check for the charge command. Run: `apps/api/node_modules/.bin/tsx packages/sim/src/brain/squad/commands/charge.check.ts`. */
import { createSquadCtx } from '../index';
import { chargeIntent, type ChargeTuning } from './charge';
import type { SquadCtx, SquadFriend, SquadRole, SquadStance, SquadThreat, SquadTuning } from '../types';

function assert(ok: boolean, msg: string): void {
  if (!ok) throw new Error(`charge.check: ${msg}`);
}

const stance = (leashM: number, aggroM: number): SquadStance => ({ leashM, aggroM, urgency: 1, maxSpeed: 6, catchUp: 3 });
const TUNE = {
  stance: { none: stance(14, 6), follow: stance(6, 10), hold: stance(4, 9), charge: stance(30, 25) },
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
  maxAttackers: 2,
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
  holdSmoothSec: 0.18,
  charge: { heroPullW: 0.5, heroThreatBonus: 3, hurtFriendBonus: 3, hurtFriendFrac: 0.5 } satisfies ChargeTuning,
} as unknown as SquadTuning & { charge: ChargeTuning };

type Scene = {
  role: SquadRole;
  self: { x: number; z: number };
  threats: SquadThreat[];
  friends?: SquadFriend[];
  focusId?: number;
};

function setup(sc: Scene): SquadCtx {
  const c = createSquadCtx(TUNE, sc.role);
  const p = c.p;
  p.self.id = 99;
  p.self.x = sc.self.x;
  p.self.z = sc.self.z;
  p.self.fightRange = 1.4;
  p.self.speedScale = 1;
  p.hero = { x: 0, z: 0, yaw: 0, down: false };
  p.order = 'charge';
  p.anchor = { x: 0, z: 0 };
  p.threats = sc.threats;
  p.friends = sc.friends ?? [];
  c.mem.focusId = sc.focusId ?? -1;
  return c;
}

const T = (id: number, x: number, z: number): SquadThreat => ({ id, x, z });
const F = (id: number, focusId: number, hpFrac = 1): SquadFriend => ({ id, x: 0, z: 0, hpFrac, ranged: false, focusId });

// 1. Target choice: a foe on the hero beats a farther one.
{
  const c = setup({ role: 'fighter', self: { x: 0, z: -1 }, threats: [T(1, 0, 3), T(2, 0, 15)] });
  assert(chargeIntent(c), 'charge step returns true');
  assert(c.out.focusId === 1, `prefers the foe near the hero (got ${c.out.focusId})`);
}

// 2. Overcrowd: a foe already claimed by maxAttackers (2) friends loses to a free foe of similar distance.
{
  const c = setup({
    role: 'fighter',
    self: { x: 0, z: -1 },
    threats: [T(1, 0, 2.0), T(2, 0, 2.6)],
    friends: [F(10, 1), F(11, 1)],
  });
  chargeIntent(c);
  assert(c.out.focusId === 2, `avoids the crowded foe (got ${c.out.focusId})`);
}

// 3. Melee: dodge-burst toward the foe first, then jog once the burst distance is covered.
{
  const c = setup({ role: 'fighter', self: { x: 0, z: -2 }, threats: [T(1, 0, 8)] });
  chargeIntent(c);
  assert(!c.out.jog, 'dodge step is not a jog');
  assert(Math.abs(c.out.speed - 5.4 * 0.65) < 1e-9, `dodge speed is the burst speed (got ${c.out.speed})`);
  c.p.self.z = -0.4; // moved 1.6 m, past the 1.58 m burst
  chargeIntent(c);
  assert(c.out.jog === true, 'after the burst the member jogs');
  assert(Math.abs(c.out.speed - 5.4) < 1e-9, `jog speed is jogSpeed (got ${c.out.speed})`);
  c.p.self.z = 6.9; // 1.1 m from the foe, inside fightRange + engageSlackM
  chargeIntent(c);
  assert(c.out.allowMelee && c.out.go === null && c.out.speed === 0, 'in reach the member strikes and stands');
}

// 4. Ranged (mage): stops at its fight range, never dives onto the foe.
{
  const c = setup({ role: 'mage', self: { x: 0, z: -6 }, threats: [T(1, 0, 4)] });
  chargeIntent(c);
  assert(c.out.go !== null && Math.abs(c.out.go.z - 2.6) < 1e-6, `mage stops at range, not on the foe (go.z ${c.out.go?.z})`);
  assert(!c.out.allowMelee, 'mage is not firing from range yet');
  c.p.self.z = 2.6;
  chargeIntent(c);
  assert(c.out.allowMelee && c.out.go === null, 'mage fires from range once there');
}

// 5. Archer: backs off a foe closer than kiteM.
{
  const c = setup({ role: 'archer', self: { x: 0, z: 3 }, threats: [T(1, 0, 4)] });
  chargeIntent(c);
  assert(c.out.go !== null && c.out.go.z < 3, 'archer backs away from the close foe');
  assert(c.out.allowMelee, 'archer keeps firing while backing off');
}

// 6. No foe in aggro: stand (returns true, no move). The app's noTargetTimer clears the order.
{
  const c = setup({ role: 'fighter', self: { x: 0, z: -2 }, threats: [T(1, 0, 40)] });
  assert(chargeIntent(c), 'no foe still handled (stand)');
  assert(c.out.go === null && c.out.speed === 0 && c.out.focusId === -1, 'no foe: no move, no focus');
}

// 7. Dead (or out-of-aggro) locked target re-picks at once.
{
  const c = setup({ role: 'fighter', self: { x: 0, z: -1 }, threats: [T(2, 0, 5)], focusId: 1 });
  chargeIntent(c);
  assert(c.mem.focusId === 2, `dead target re-picks next foe (got ${c.mem.focusId})`);
  assert(c.out.focusId === 2, 'out focus follows the re-pick');
}

// Reaching here means every assertion passed (a failure throws).
