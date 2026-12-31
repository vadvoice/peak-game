// House rule (world-gen): every house is one shared interior layout, so every reused house looks the same.
// Each seat faces the table (yaw from the seat to the table). Run: `pnpm exec tsx --test src/lab/houseLayout.test.ts`.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

type Item = { id: string; x: number; z: number; yaw: number };
const layout = JSON.parse(
  readFileSync(join(import.meta.dirname, '../../public/data/destruction/house.furniture.json'), 'utf8'),
) as { id: string; items: Item[] };

const FACING_TOL_RAD = 0.02;

test('house interior has one layout id and unique item ids', () => {
  assert.equal(layout.id, 'house_interior');
  const ids = layout.items.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('every house seat faces the table', () => {
  const table = layout.items.find((i) => i.id === 'table');
  assert.ok(table, 'house layout needs a table');
  const seats = layout.items.filter((i) => i.id.startsWith('chair') || i.id === 'stool');
  assert.ok(seats.length > 0);
  for (const seat of seats) {
    const want = Math.atan2(table.x - seat.x, table.z - seat.z);
    const diff = Math.abs(Math.atan2(Math.sin(seat.yaw - want), Math.cos(seat.yaw - want)));
    assert.ok(diff < FACING_TOL_RAD, `${seat.id} yaw ${seat.yaw} should face table ${want}`);
  }
});
