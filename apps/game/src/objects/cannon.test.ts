// The cannon library entry: breakable with mode 'cannon', solid, no model of its own. Pure: `pnpm check-objects`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OBJECT_LIBRARY, objectDefProblems, type ObjectDef } from '@peak/game-config';
import { resolvePlacement } from './resolve';

const cannon = (OBJECT_LIBRARY as Record<string, ObjectDef>).cannon!;

test('the cannon def is solid, breakable, mode cannon, with no model', () => {
  assert.ok(cannon);
  assert.equal(cannon.solid, true);
  assert.equal(cannon.breakable, true);
  assert.deepEqual(cannon.breakage, { mode: 'cannon' });
  assert.equal(cannon.model, undefined);
  assert.equal(cannon.height, undefined);
});

test('the cannon def passes the library rules', () => {
  assert.deepEqual(objectDefProblems('cannon', cannon), []);
});

test('resolvePlacement(cannon) is solid with a cannon breakage', () => {
  assert.deepEqual(resolvePlacement('cannon'), { solid: true, breakage: { mode: 'cannon' } });
  assert.equal(resolvePlacement('cannon', { breakable: false }).breakage, null);
});
