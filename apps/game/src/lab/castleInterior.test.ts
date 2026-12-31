// Keep interior test. Run: `pnpm exec tsx --test src/lab/castleInterior.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heroInsideKeep } from './castleInterior';

const keep = [{ x: 3, z: -35 }];

test('inside the walls below the deck', () => {
  assert.equal(heroInsideKeep(3, 1.6, -35, keep), true);
  assert.equal(heroInsideKeep(0.5, 8, -32, keep), true);
});

test('outside the walls, on the deck, or below ground', () => {
  assert.equal(heroInsideKeep(3 + 4, 1.6, -35, keep), false);
  assert.equal(heroInsideKeep(3, 11.5, -35, keep), false);
  assert.equal(heroInsideKeep(3, -0.5, -35, keep), false);
});

test('no keeps, never inside', () => {
  assert.equal(heroInsideKeep(0, 1, 0, []), false);
});
