// Citadel interior test. Run: `pnpm exec tsx --test src/lab/citadelInterior.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { heroInsideCitadel } from './citadelInterior';

const citadel = [{ x: 3, z: -35 }];

test('inside the walls below the deck', () => {
  assert.equal(heroInsideCitadel(3, 1.6, -35, citadel), true);
  assert.equal(heroInsideCitadel(0.5, 8, -32, citadel), true);
});

test('outside the walls, on the deck, or below ground', () => {
  assert.equal(heroInsideCitadel(3 + 4, 1.6, -35, citadel), false);
  assert.equal(heroInsideCitadel(3, 11.5, -35, citadel), false);
  assert.equal(heroInsideCitadel(3, -0.5, -35, citadel), false);
});

test('no citadels, never inside', () => {
  assert.equal(heroInsideCitadel(0, 1, 0, []), false);
});
