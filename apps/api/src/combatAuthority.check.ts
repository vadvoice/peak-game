import assert from 'node:assert/strict';
import type { CoopPlayer } from '@peak/contracts';
import { COMBO_MOVES, CONFIG } from '@peak/game-config';
import { applyHeroDamage, createCombatAuthority } from './combatAuthority';

const hero = (x: number, z: number, yaw = 0): CoopPlayer => ({
  x, y: 1, z, yaw, speed: 0, airborne: false, slot: 0, ready: true, connected: true, name: 'h',
  action: 0, actionTick: 0, hp: CONFIG.hp.max, maxHp: CONFIG.hp.max, downed: false, revenge: 0,
  sprint: false, jumpTick: 0, landTick: 0, hitTick: 0, knockTick: 0,
});

const MOVE = 'hopakKick' as const;
const hit = COMBO_MOVES[MOVE].hit!;
const T0 = 100_000;
const W = CONFIG.net.poseHistoryMs;

function setup() {
  const players = new Map<string, CoopPlayer>([
    ['A', hero(0, 0, 0)],
    ['B', hero(0, 0)],
  ]);
  const room = { state: { players } };
  const auth = createCombatAuthority(room);
  auth.record('A', { x: 0, y: 1, z: 0, yaw: 0 }, T0);
  auth.registerTarget('D', { radiusM: 0.5, hp: 100 });
  // Dummy directly in front, at the swing's centre.
  auth.record('D', { x: 0, y: 1, z: hit.reachM, yaw: 0 }, T0);
  return { players, room, auth };
}
const req = (over: Partial<Record<string, unknown>> = {}) => ({
  targetId: 'D', kind: MOVE, damage: hit.damage, attackTick: T0, eventId: 'A:1', swingId: 1, ...over,
});

// 0. The accepted-hit callback fires once per accepted blow, with the target at the rewound tick; a rejected blow fires nothing.
{
  const { players } = setup();
  const seen: unknown[] = [];
  const auth = createCombatAuthority({ state: { players } }, (ev) => seen.push(ev));
  auth.record('A', { x: 0, y: 1, z: 0, yaw: 0 }, T0);
  auth.registerTarget('D', { radiusM: 0.5, hp: 100 });
  auth.record('D', { x: 0, y: 1, z: hit.reachM, yaw: 0 }, T0);
  auth.hit('A', req({ eventId: 'A:cb1' }), T0);
  auth.hit('A', req({ eventId: 'A:cb1' }), T0);
  auth.hit('A', req({ eventId: 'A:cb2', attackTick: T0 - 1 }), T0);
  assert.equal(seen.length, 1, 'one accepted blow, one broadcast');
  assert.deepEqual(seen[0], { attacker: 'A', targetId: 'D', kind: MOVE, x: 0, y: 1, z: hit.reachM, killed: false });
}

// 1. Valid hit at a rewound pose is accepted.
{
  const { auth } = setup();
  assert.deepEqual(auth.hit('A', req(), T0), { ok: true, killed: false });
  assert.equal(auth.targetHp('D'), 100 - hit.damage);
}

// 2. Out of range is rejected (target far ahead).
{
  const { auth } = setup();
  auth.record('D', { x: 0, y: 1, z: 20, yaw: 0 }, T0 + 1);
  assert.deepEqual(auth.hit('A', req({ attackTick: T0 + 1, eventId: 'A:far' }), T0 + 1), {
    ok: false, reason: 'out of range',
  });
}

// 3. Duplicate eventId is ignored; the HP record moves once.
{
  const { auth } = setup();
  auth.hit('A', req(), T0);
  assert.deepEqual(auth.hit('A', req(), T0), { ok: false, reason: 'duplicate' });
  assert.equal(auth.targetHp('D'), 100 - hit.damage);
}

// 4. attackTick outside the window is rejected.
{
  const { auth } = setup();
  const now = T0 + W + 10;
  assert.deepEqual(auth.hit('A', req({ attackTick: T0 - 1, eventId: 'A:old' }), now), {
    ok: false, reason: 'attack tick outside window',
  });
}

// 5. Rewind: the attacker was in reach at T0 and has since walked away; the hit still lands.
{
  const { auth } = setup();
  auth.record('A', { x: 0, y: 1, z: 50, yaw: 0 }, T0 + 200);
  assert.deepEqual(auth.hit('A', req({ eventId: 'A:rw' }), T0 + 200), { ok: true, killed: false });
}

// 6. A lethal hit reports killed and zeroes the record.
{
  const { auth } = setup();
  auth.registerTarget('L', { radiusM: 0.5, hp: hit.damage });
  auth.record('L', { x: 0, y: 1, z: hit.reachM, yaw: 0 }, T0);
  assert.deepEqual(auth.hit('A', req({ targetId: 'L', eventId: 'A:kill' }), T0), { ok: true, killed: true });
  assert.equal(auth.targetHp('L'), 0);
}

// 7. Friendly fire: a teammate is a valid melee target and takes the blow; a hero cannot hit itself.
{
  const { players, auth, room } = setup();
  auth.record('B', { x: 0, y: 1, z: hit.reachM, yaw: 0 }, T0);
  assert.deepEqual(auth.hit('A', req({ targetId: 'B', eventId: 'A:ff' }), T0), { ok: true, killed: false });
  assert.equal(players.get('B')!.hp, CONFIG.hp.max - hit.damage, 'teammate takes the move damage');
  assert.deepEqual(auth.hit('A', req({ targetId: 'A', eventId: 'A:self' }), T0), { ok: false, reason: 'self hit' });
  assert.equal(applyHeroDamage(room, 'B', 5, 'A', T0), true, 'teammate source accepted');
}

// 8. A lethal hit from a hostile downs the hero; a downed hero takes no more damage.
{
  const { players, room } = setup();
  assert.equal(applyHeroDamage(room, 'B', CONFIG.hp.max, 'hostile:1', T0), true);
  const b = players.get('B')!;
  assert.equal(b.downed, true);
  assert.equal(b.hp, 0);
  assert.equal(applyHeroDamage(room, 'B', 5, 'hostile:1', T0), false);
}

// 9. Revive: a teammate in reach holds for the set time and restores HP.
{
  const { players, room, auth } = setup();
  applyHeroDamage(room, 'B', CONFIG.hp.max, 'hostile:1', T0);
  auth.setReviving('A', true);
  const holdMs = CONFIG.net.reviveHoldSec * 1000;
  auth.step(0, T0);
  assert.equal(players.get('B')!.downed, true, 'not yet');
  auth.step(0, T0 + holdMs);
  const b = players.get('B')!;
  assert.equal(b.downed, false);
  assert.equal(b.hp, b.maxHp * CONFIG.net.reviveHpFrac);
}

// 10. Revive out of reach does nothing.
{
  const { players, room, auth } = setup();
  applyHeroDamage(room, 'B', CONFIG.hp.max, 'hostile:1', T0);
  players.get('A')!.x = 50;
  auth.setReviving('A', true);
  auth.step(0, T0 + CONFIG.net.reviveHoldSec * 1000 * 2);
  assert.equal(players.get('B')!.downed, true);
}

// 11. One swing hits a target once: repeats of the same swing (new eventIds, same swingId) are refused.
{
  const { auth } = setup();
  const swing = { swingId: 7 };
  assert.deepEqual(auth.hit('A', req({ ...swing, eventId: 'A:s1' }), T0), { ok: true, killed: false });
  assert.deepEqual(auth.hit('A', req({ ...swing, eventId: 'A:s2' }), T0), {
    ok: false, reason: 'swing already hit target',
  });
  assert.deepEqual(auth.hit('A', req({ ...swing, eventId: 'A:s3' }), T0), {
    ok: false, reason: 'swing already hit target',
  });
  assert.equal(auth.targetHp('D'), 100 - hit.damage, 'one swing, one damage application');
}

// 12. A new swing may hit the same target again; another target in the same swing also lands.
{
  const { auth } = setup();
  auth.registerTarget('E', { radiusM: 0.5, hp: 100 });
  auth.record('E', { x: 0, y: 1, z: hit.reachM, yaw: 0 }, T0);
  assert.deepEqual(auth.hit('A', req({ swingId: 8, eventId: 'A:n1' }), T0), { ok: true, killed: false });
  assert.deepEqual(auth.hit('A', req({ swingId: 8, targetId: 'E', eventId: 'A:n2' }), T0), { ok: true, killed: false });
  assert.deepEqual(auth.hit('A', req({ swingId: 9, eventId: 'A:n3' }), T0), { ok: true, killed: false });
  assert.equal(auth.targetHp('D'), 100 - 2 * hit.damage);
}

// 13. A rejected blow does not use up the swing: a later, valid blow in the same swing still lands.
{
  const { auth } = setup();
  auth.record('D', { x: 0, y: 1, z: 20, yaw: 0 }, T0 + 1);
  assert.deepEqual(auth.hit('A', req({ swingId: 3, attackTick: T0 + 1, eventId: 'A:far2' }), T0 + 1), {
    ok: false, reason: 'out of range',
  });
  auth.record('D', { x: 0, y: 1, z: hit.reachM, yaw: 0 }, T0 + 2);
  assert.deepEqual(auth.hit('A', req({ swingId: 3, attackTick: T0 + 2, eventId: 'A:near2' }), T0 + 2), {
    ok: true, killed: false,
  });
}

console.log('combat authority: ok');
