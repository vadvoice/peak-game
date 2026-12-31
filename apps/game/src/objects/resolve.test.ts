// Pure resolver checks (no three.js): `npx tsx --test apps/game/src/objects/resolve.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ObjectDef } from '@peak/game-config';
import { resolveDef, shatterSpecOf } from './resolve';

const crate: ObjectDef = {
  model: '/models/props/Crate_Wooden.gltf',
  height: { key: 'propHeight' },
  solid: true,
  breakable: true,
  breakage: { mode: 'shatter', chunks: '/data/destruction/crate.chunks.json', collider: 'prop-destruction-crate' },
};
const keg: ObjectDef = { ...crate, breakage: { mode: 'shatter', chunks: '/data/destruction/barrel.chunks.json', collider: 'prop-destruction-barrel', onBreak: 'keg' } };
const plain: ObjectDef = { model: '/models/props/Bench.gltf', height: { m: 0.6 }, solid: true, breakable: false };

test('breakable flag defaults to the def', () => {
  const r = resolveDef(crate);
  assert.equal(r.solid, true);
  assert.deepEqual(r.breakage, crate.breakage);
});

test('override breakable false yields no breakage but keeps the solid model', () => {
  const r = resolveDef(crate, { breakable: false });
  assert.equal(r.breakage, null);
  assert.equal(r.solid, true);
});

test('a keg keeps onBreak on its breakage', () => {
  const b = resolveDef(keg).breakage;
  assert.ok(b && b.mode === 'shatter');
  assert.equal(b.onBreak, 'keg');
});

test('a shatter def maps to the ShatterPropSpec shape', () => {
  assert.deepEqual(shatterSpecOf(crate), {
    intactUrl: '/models/props/Crate_Wooden.gltf',
    chunksJsonUrl: '/data/destruction/crate.chunks.json',
    colliderId: 'prop-destruction-crate',
    targetKey: 'propHeight',
  });
  // A metre height rides on the propHeight target as an explicit override.
  const metres = shatterSpecOf({ ...crate, height: { m: 0.45 } });
  assert.equal(metres.height, 0.45);
  assert.equal(metres.targetKey, 'propHeight');
});

test('a breakable def without breakage throws', () => {
  const broken = { ...plain, breakable: true } as ObjectDef;
  assert.throws(() => resolveDef(broken), /no breakage spec/);
  // The override path throws the same way.
  assert.throws(() => resolveDef(plain, { breakable: true }), /no breakage spec/);
});

test('a non-breakable solid def resolves solid with no breakage', () => {
  assert.deepEqual(resolveDef(plain), { solid: true, breakage: null });
});
