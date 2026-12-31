import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createWallet } from './economy';

test('wallet: start 0, chest +3, hire -2 leaves 1, second hire refused', () => {
  const w = createWallet(0);
  assert.equal(w.coins, 0);
  assert.equal(w.spend(2), false);
  w.add(3);
  assert.equal(w.spend(2), true);
  assert.equal(w.coins, 1);
  assert.equal(w.spend(2), false);
  assert.equal(w.coins, 1);
});
