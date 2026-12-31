#!/usr/bin/env node
/**
 * Hold E to sit (lab): timing, reach and one sit per press. Drives the pure `src/seats/seatHold.ts`
 * (no renderer). Seat poses and the sit clips are checked by eye on lab.html.
 *
 * Usage: node scripts/check-sit.mjs
 */
import assert from 'node:assert/strict';
import { createSeatHold } from '../src/seats/seatHold.ts';

const TUNE = { holdSec: 0.6, reachM: 1.2 };
const seats = [{ pose: { x: 0, y: 0.9, z: 0, yaw: 0 }, tipY: 1.1 }];
const near = { x: 0.5, z: 0 };
const far = { x: 5, z: 0 };

const run = (name, fn) => {
  fn();
  console.log(`ok  ${name}`);
};
/** One frame: `held` is E down, `open` is "no cannon or keg and the hero can sit". */
const frame = (h, dt, { held = true, open = true, hero = near, list = seats } = {}) =>
  h.update(dt, list, hero, held, open, TUNE);

run('out of reach: no prompt, no hold', () => {
  const h = createSeatHold();
  const f = frame(h, 0.2, { hero: far });
  assert.equal(f.hint, null);
  assert.equal(f.progress, null);
  assert.equal(f.sit, null);
});

run('blocked (open false): no prompt, no sit', () => {
  const h = createSeatHold();
  for (let i = 0; i < 10; i++) {
    const f = frame(h, 0.2, { open: false });
    assert.equal(f.hint, null);
    assert.equal(f.sit, null);
  }
});

run('in reach, not held: prompt shows, no progress', () => {
  const h = createSeatHold();
  const f = frame(h, 0.2, { held: false });
  assert.deepEqual(f.hint, { x: 0, y: 1.1, z: 0 });
  assert.equal(f.progress, null);
  assert.equal(f.sit, null);
});

run('partial hold fills progress and does not sit', () => {
  const h = createSeatHold();
  const f = frame(h, 0.3);
  assert.equal(f.sit, null);
  assert.ok(Math.abs(f.progress - 0.5) < 1e-9, `progress ${f.progress}`);
});

run('release early resets: a second short press does not sit', () => {
  const h = createSeatHold();
  frame(h, 0.3);
  frame(h, 0.1, { held: false });
  const f = frame(h, 0.3);
  assert.equal(f.sit, null);
  assert.ok(Math.abs(f.progress - 0.5) < 1e-9);
});

run('full hold sits exactly once per press', () => {
  const h = createSeatHold();
  let sits = 0;
  for (let i = 0; i < 3; i++) if (frame(h, 0.2).sit) sits++;
  assert.equal(sits, 1);
  // Keep holding for a while: spent, no second sit.
  for (let i = 0; i < 20; i++) if (frame(h, 0.2).sit) sits++;
  assert.equal(sits, 1);
});

run('sit pose is the seat pose', () => {
  const h = createSeatHold();
  let pose = null;
  for (let i = 0; i < 3 && !pose; i++) pose = frame(h, 0.2).sit;
  assert.deepEqual(pose, seats[0].pose);
});

run('release then press again sits again', () => {
  const h = createSeatHold();
  for (let i = 0; i < 3; i++) frame(h, 0.2);
  frame(h, 0.1, { held: false });
  let sat = null;
  for (let i = 0; i < 3 && !sat; i++) sat = frame(h, 0.2).sit;
  assert.ok(sat, 'second press should sit');
});

run('stand-up while still holding E does not re-sit', () => {
  const h = createSeatHold();
  for (let i = 0; i < 3; i++) frame(h, 0.2);
  // Blocked while seated (open false), E still down: the press must not start again.
  for (let i = 0; i < 10; i++) frame(h, 0.2, { open: false });
  for (let i = 0; i < 10; i++) assert.equal(frame(h, 0.2).sit, null);
});

console.log('check-sit: all passed');
