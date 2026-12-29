import assert from 'node:assert/strict';
import { REVENGE_UNARMED_ID, type CoopPlayer } from '@peak/contracts';
import { COMBO_MOVES, COMBAT_TUNING, CONFIG } from '@peak/game-config';
import { createCombatAuthority } from './combatAuthority';

// Spirit of Revenge on the server: the revenge damage cap and the slam burst shove.

const hero = (x: number, z: number, revenge = 0): CoopPlayer => ({
  x, y: 1, z, yaw: 0, speed: 0, airborne: false, slot: 0, ready: true, connected: true, name: 'h',
  action: 0, actionTick: 0, hp: CONFIG.hp.max, maxHp: CONFIG.hp.max, downed: false, revenge,
  sprint: false, jumpTick: 0, landTick: 0, hitTick: 0, knockTick: 0,
});

const MOVE = 'spiritSlam' as const;
const hit = COMBO_MOVES[MOVE].hit!;
const T0 = 200_000;
const cap = hit.damage * COMBAT_TUNING.revenge.damageMul;

function setup(revenge: number) {
  const players = new Map<string, CoopPlayer>([['A', hero(0, 0, revenge)]]);
  const auth = createCombatAuthority({ state: { players } });
  auth.record('A', { x: 0, y: 1, z: 0, yaw: 0 }, T0);
  auth.registerTarget('D', { radiusM: 0.5, hp: 1000 });
  auth.record('D', { x: 0, y: 1, z: hit.reachM, yaw: 0 }, T0);
  return { auth };
}
const req = (damage: number, eventId: string) => ({
  targetId: 'D', kind: MOVE, damage, attackTick: T0, eventId, swingId: 1,
});

// 1. Not revenge: a blow above the move's own damage is rejected.
{
  const { auth } = setup(0);
  assert.deepEqual(auth.hit('A', req(hit.damage * 1.2, 'A:plain'), T0), { ok: false, reason: 'damage above move' });
  assert.equal(auth.targetHp('D'), 1000);
}

// 2. Revenge (unarmed): a blow within the multiplied cap is accepted.
{
  const { auth } = setup(REVENGE_UNARMED_ID);
  assert.deepEqual(auth.hit('A', req(cap * 0.95, 'A:rev'), T0), { ok: true, killed: false });
  assert.ok(Math.abs(auth.targetHp('D')! - (1000 - cap * 0.95)) < 1e-9);
}

// 3. Revenge: above the multiplied cap is still rejected. Checked on a lighter move: the slam's cap sits at the schema max.
{
  const kick = COMBO_MOVES.hopakKick.hit!;
  const { auth } = setup(REVENGE_UNARMED_ID);
  const over = { ...req(kick.damage * COMBAT_TUNING.revenge.damageMul * 1.05, 'A:over'), kind: 'hopakKick' };
  assert.deepEqual(auth.hit('A', over, T0), { ok: false, reason: 'damage above move' });
}

// 4. A revenge-sized blow from an armed hero is rejected.
{
  const { auth } = setup(0);
  assert.deepEqual(auth.hit('A', req(cap * 0.95, 'A:armed'), T0), { ok: false, reason: 'damage above move' });
}

// 5. Burst: a shovable target inside burstRadiusM is pushed; one outside is not.
{
  const players = new Map<string, CoopPlayer>([['A', hero(0, 0, REVENGE_UNARMED_ID)]]);
  const auth = createCombatAuthority({ state: { players } });
  auth.record('A', { x: 0, y: 1, z: 0, yaw: 0 }, T0);
  const pushes: Record<string, { dx: number; dz: number; impulse: number }> = {};
  const shovable = (id: string) => ({
    radiusM: 0.5, hp: 100,
    shove: (dx: number, dz: number, impulse: number) => { pushes[id] = { dx, dz, impulse }; },
  });
  auth.registerTarget('near', shovable('near'));
  auth.registerTarget('far', shovable('far'));
  auth.record('near', { x: 2, y: 1, z: 0, yaw: 0 }, T0);
  auth.record('far', { x: COMBAT_TUNING.revenge.burstRadiusM + 1, y: 1, z: 0, yaw: 0 }, T0);
  assert.deepEqual(auth.burst('A', T0), { ok: true, pushed: 1 });
  assert.ok(pushes.near, 'inside radius is shoved');
  assert.equal(pushes.near.dx, 1);
  assert.equal(pushes.near.impulse, COMBAT_TUNING.revenge.burstImpulse);
  assert.equal(pushes.far, undefined, 'outside radius is not shoved');
  // Spam gate: a second burst right after is refused.
  assert.deepEqual(auth.burst('A', T0 + 1), { ok: false, reason: 'burst too soon' });
}

// 6. Burst only while unarmed.
{
  const players = new Map<string, CoopPlayer>([['A', hero(0, 0, 0)]]);
  const auth = createCombatAuthority({ state: { players } });
  assert.deepEqual(auth.burst('A', T0), { ok: false, reason: 'not revenge' });
}

console.log('spirit: ok');
