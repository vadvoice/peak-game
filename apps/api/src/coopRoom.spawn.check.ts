import assert from 'node:assert/strict';
import { CONFIG } from '@peak/game-config';
import { clampField, nextPosition } from './spawn';

const maxStep = CONFIG.net.maxSpeedMps * (1 / CONFIG.net.tickHz);
const origin = { x: 0, y: 0, z: 0 };

// The room's default input is a zero pose that was never sent: it must not move or spawn the hero.
assert.equal(nextPosition(origin, origin, false, false, maxStep), null, 'default zero pose spawned the hero');

// The first real pose is the spawn: placed exactly, no clamp from the origin.
const spawn = { x: 30, y: 0, z: 30 };
assert.deepEqual(nextPosition(origin, spawn, true, false, maxStep), spawn);

// Later poses are clamped to maxStep per tick.
const far = { x: -30, y: 0, z: 20 };
const step = nextPosition(spawn, far, true, true, maxStep)!;
const moved = Math.hypot(step.x - spawn.x, step.y - spawn.y, step.z - spawn.z);
assert.ok(Math.abs(moved - maxStep) < 1e-9, `moved ${moved}, want ${maxStep}`);
assert.ok(moved < Math.hypot(far.x - spawn.x, far.z - spawn.z), 'pose was not clamped');

// Sanitizer range clamp: NaN lands on the low bound.
assert.equal(clampField(Number.NaN, [-5, 5]), -5);
assert.equal(clampField(1e9, [-5, 5]), 5);
assert.equal(clampField(2, [-5, 5]), 2);

console.log('coopRoom.spawn: ok');
