// Noise lure unit checks (no browser, no scene): `pnpm exec tsx --test src/ai/enemyPeace.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG } from '@peak/game-config';
import { createHostileMind, hostileGo, type BrainHostilePhase } from '@peak/sim';
import { hostileBrainTune } from '../units/hostileArchetype';
import { lureHostiles } from './enemyPeace';

const io = {
  claim: () => false,
  beginString: () => false,
  stringActive: () => false,
  cancelString: () => {},
  release: () => {},
  flankSlot: (_rel: unknown, r: number) => ({ x: r, z: 0 }),
  leaveDuty: () => {},
  alarmed: () => {},
  canRecover: () => true,
  staggerEnded: () => {},
};
const profile = { moveSpeed: CONFIG.enemy.moveSpeed, canBlock: true, flankBearingDeg: 90 };

function mk(x: number, z: number, phase: BrainHostilePhase = 'duty', alive = true) {
  const brain = createHostileMind({ kind: 'shieldGuard', tune: hostileBrainTune(profile), io: io as never, home: { x, z }, side: 1 });
  brain.x = x;
  brain.z = z;
  if (phase !== 'duty') hostileGo(brain, phase);
  return { alive, brain, position: () => ({ x: brain.x, y: 0, z: brain.z }) };
}

const { radiusM, sec } = CONFIG.enemy.noiseLure;

test('only duty hostiles inside the radius are lured', () => {
  const near = mk(radiusM * 0.5, 0);
  const far = mk(radiusM * 2, 0);
  lureHostiles([near, far], 0, 0);
  assert.notEqual(near.brain.lure, null);
  assert.equal(far.brain.lure, null);
});

test('radius edge: exactly radiusM is lured, just beyond is not', () => {
  const edge = mk(radiusM, 0);
  const beyond = mk(radiusM + 0.01, 0);
  lureHostiles([edge, beyond], 0, 0);
  assert.notEqual(edge.brain.lure, null, 'distance == radiusM is inside');
  assert.equal(beyond.brain.lure, null, 'distance > radiusM is outside');
});

test('lure target is the blast point and timer is noiseLure.sec', () => {
  const h = mk(3, -4);
  lureHostiles([h], 3.5, -6);
  assert.deepEqual(h.brain.lure, { x: 3.5, z: -6, timer: sec });
});

test('a second blast re-targets an already lured hostile', () => {
  const h = mk(1, 0);
  lureHostiles([h], 0, 0);
  lureHostiles([h], 2, 1);
  assert.deepEqual(h.brain.lure, { x: 2, z: 1, timer: sec });
});

test('dead hostiles are skipped even when in radius and on duty', () => {
  const dead = mk(1, 0, 'duty', false);
  lureHostiles([dead], 0, 0);
  assert.equal(dead.brain.lure, null);
});

test('hostiles not on duty (alert, chase, windup, stagger) are not lured', () => {
  const phases: BrainHostilePhase[] = ['alert', 'chase', 'windup', 'stagger'];
  const hs = phases.map((p) => mk(1, 0, p));
  hs.forEach((h, i) => assert.equal(h.brain.phase, phases[i], 'fixture reached the phase'));
  lureHostiles(hs, 0, 0);
  hs.forEach((h, i) => assert.equal(h.brain.lure, null, `${phases[i]} must not be lured`));
});
