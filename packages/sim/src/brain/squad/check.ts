/** Self-check for the squad brains. Run: `pnpm --filter @peak/sim check-brain-squad`. */
import { stepBrain, switchState } from '../machine';
import { createSquadAgent, type SquadAgent } from './index';
import type { SquadTuning, SquadRole, SquadOrder } from './types';

function assert(ok: boolean, msg: string): void {
  if (!ok) throw new Error(`check-brain-squad: ${msg}`);
}
function eq<T>(a: T, b: T, msg: string): void {
  assert(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
}

const stance = (leashM: number, aggroM: number) => ({ leashM, aggroM, urgency: 1, maxSpeed: 6, catchUp: 3 });
const TUNE: SquadTuning = {
  stance: {
    none: stance(14, 6),
    follow: stance(6, 10),
    hold: stance(4, 9),
    charge: stance(30, 25),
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
  follow: { lagM: { fighter: 0, archer: 1.2, mage: 2.2 }, intercept: { fighter: true, archer: false, mage: false } },
  hold: { arcRadiusM: 2.6, arcSpanRad: 2.2, rangedBackM: 2.2, arcDepthFrac: 0.35 },
  charge: { heroPullW: 0.5, heroThreatBonus: 3, hurtFriendBonus: 3, hurtFriendFrac: 0.5 },
} as unknown as SquadTuning;

/** Put one member at (self) with a hero at origin facing +z and a given world. */
function setup(role: SquadRole, order: SquadOrder, self: { x: number; z: number; hpFrac?: number }) {
  const a: SquadAgent = createSquadAgent(TUNE, role);
  const p = a.ctx.p;
  p.self.id = 99;
  p.self.x = self.x;
  p.self.z = self.z;
  p.self.hpFrac = self.hpFrac ?? 1;
  p.self.fightRange = 1.4;
  p.self.speedScale = 1;
  p.self.orbitR = 2;
  p.hero = { x: 0, z: 0, yaw: 0, down: false };
  p.order = order;
  p.anchor = order === 'charge' ? { x: 10, z: 0 } : { x: 0, z: 0 };
  return a;
}
const run = (a: SquadAgent, dt: number, n: number) => {
  for (let i = 0; i < n; i++) stepBrain(a.brain, a.ctx, dt);
};

// 1. Hear then ack then stance: a follow order goes escort after the ack window.
{
  const a = setup('fighter', 'follow', { x: 5, z: 0 });
  switchState(a.brain, a.ctx, 'hear');
  a.ctx.mem.reactLeft = 0.05;
  run(a, 0.1, 1);
  eq(a.brain.state, 'ack', 'hear hands off to ack after the react delay');
  run(a, 0.1, 5);
  eq(a.brain.state, 'command', 'ack hands off to the follow command');
}

// 2. Fighter escort intercepts a threat at the hero (in reach: strike, focus set).
{
  const a = setup('fighter', 'follow', { x: 0.5, z: 0 });
  a.ctx.p.threats = [{ id: 7, x: 0, z: 1 }];
  run(a, 0.05, 2); // ack switches to the command on one step; its first tick lands on the next
  eq(a.ctx.out.focusId, 7, 'fighter intercepts the threat next to the hero');
  eq(a.ctx.out.allowMelee, true, 'fighter in reach strikes');
}

// 3. Charge is owned by the charge command (commands/charge.check.ts covers the steps).
{
  const a = setup('fighter', 'charge', { x: 0, z: 0 });
  a.ctx.p.threats = [{ id: 3, x: 0, z: 8 }];
  run(a, 0.1, 3);
  eq(a.brain.state, 'command', 'charge runs through the command state');
  eq(a.ctx.out.focusId, 3, 'charge picks the threat in aggro');
}

// 4. Charge spread: an overcrowded threat loses to a free one of equal distance.
{
  const a = setup('fighter', 'charge', { x: 0, z: 0 });
  a.ctx.p.threats = [
    { id: 1, x: 0, z: 4 },
    { id: 2, x: 0, z: 4.5 },
  ];
  a.ctx.p.friends = [1, 2, 3].map((i) => ({ id: 10 + i, x: 0, z: 0, hpFrac: 1, ranged: false, focusId: 1 }));
  a.ctx.mem.focusId = -1;
  run(a, 0.05, 4); // hear, ack, then the command's first tick
  eq(a.ctx.mem.focusId, 2, 'charge spreads off the overcrowded threat');
}

// 5. Fallback when badly hurt, back to stance once recovered.
{
  const a = setup('fighter', 'follow', { x: 3, z: 0, hpFrac: 0.2 });
  run(a, 0.05, 1);
  eq(a.brain.state, 'fallback', 'hurt member falls back');
  a.ctx.p.self.hpFrac = 0.9;
  run(a, 0.05, 1);
  eq(a.brain.state, 'command', 'recovered member returns to its command');
}

// 6. Fighter covers a knocked-down hero.
{
  const a = setup('fighter', 'follow', { x: 3, z: 0 });
  a.ctx.p.hero.down = true;
  a.ctx.p.threats = [{ id: 4, x: 0, z: 9 }];
  run(a, 0.05, 1);
  eq(a.brain.state, 'cover', 'fighter covers a downed hero');
}

// 7. Archer kites a close threat.
{
  const a = setup('archer', 'hold', { x: 0, z: 0 });
  a.ctx.p.threats = [{ id: 5, x: 0, z: 2 }];
  run(a, 0.05, 3);
  eq(a.brain.state, 'command', 'archer holds through the hold command');
  eq(a.ctx.out.go !== null && a.ctx.out.go.z < 0, true, 'kite steps away from the threat');
}

// 8. Mage targets whoever hurts the most wounded friend.
{
  const a = setup('mage', 'follow', { x: 0, z: -2 });
  a.ctx.p.threats = [
    { id: 1, x: 0, z: 5 },
    { id: 2, x: 4, z: 0 },
  ];
  a.ctx.p.friends = [
    { id: 20, x: 0, z: 0, hpFrac: 0.9, ranged: false, focusId: 1 },
    { id: 21, x: 0, z: 0, hpFrac: 0.2, ranged: false, focusId: 2 },
  ];
  run(a, 0.05, 3);
  eq(a.ctx.out.focusId, 2, 'mage focuses the attacker of the most hurt friend');
}

// 9. Mage stays behind the hero on escort.
{
  const a = setup('mage', 'follow', { x: 0, z: 0 });
  run(a, 0.05, 3);
  eq(a.ctx.out.go !== null && a.ctx.out.go.z < -1, true, 'mage moves to the spot behind the hero');
}

declare const console: { log: (m: string) => void };
console.log('check-brain-squad: ok (ack hand-off, fighter intercept, charge through the command, spread, fallback, cover, hold kite via command, mage focus)');
