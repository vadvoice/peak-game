// Keep interior test. Run: `pnpm exec tsx --test src/lab/castleInterior.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heroInsideKeep } from './castleInterior';

const keep = [{ x: -20, z: -18 }];

test('inside the walls below the deck', () => {
  assert.equal(heroInsideKeep(-20, 1.6, -18, keep), true);
  assert.equal(heroInsideKeep(-22.5, 8, -15, keep), true);
});

test('outside the walls, on the deck, or below ground', () => {
  assert.equal(heroInsideKeep(-20 + 4, 1.6, -18, keep), false);
  assert.equal(heroInsideKeep(-20, 11.5, -18, keep), false);
  assert.equal(heroInsideKeep(-20, -0.5, -18, keep), false);
});

test('no keeps, never inside', () => {
  assert.equal(heroInsideKeep(0, 1, 0, []), false);
});
