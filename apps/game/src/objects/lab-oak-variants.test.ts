// Lab oak variant coverage on the scenario data and the labKinds list. The placement closure in
// lab/destruction/placePilotProps.ts (`LAB_TREE_OBJECTS[i % LAB_TREE_OBJECTS.length]`, key `breakableId('oak', i)`)
// is inline and not exported, so it is not called here. Run: `pnpm exec tsx --test src/objects/lab-oak-variants.test.ts`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LAB_SCENES } from '@peak/scenarios';
import { breakableId } from '@peak/sim';
import { LAB_TREE_OBJECTS, labTreeKind } from './labKinds';

const oakSpots = LAB_SCENES.destruction.oaks;

test('the lab has one tree variant per kind in the list, all distinct', () => {
  assert.equal(LAB_TREE_OBJECTS.length, 10);
  assert.equal(new Set(LAB_TREE_OBJECTS).size, LAB_TREE_OBJECTS.length);
});

test('oak spots cycle through the variants so every variant appears in the lab', () => {
  const used = new Set(oakSpots.map((_, i) => LAB_TREE_OBJECTS[i % LAB_TREE_OBJECTS.length]));
  assert.equal(used.size, LAB_TREE_OBJECTS.length, 'more oak spots than variants, or some variant unused');
});

test('each oak spot gets a distinct breakable key', () => {
  const keys = oakSpots.map((_, i) => breakableId('oak', i));
  assert.equal(new Set(keys).size, oakSpots.length);
  assert.equal(breakableId('oak', 3), 'oak:3');
});

test('labTreeKind: spot 0 is the oak, spot 3 is tree_fat, and spot 10 wraps back to the oak', () => {
  assert.equal(labTreeKind(0), 'oak');
  assert.equal(labTreeKind(3), 'tree_fat');
  assert.equal(labTreeKind(10), 'oak');
  assert.equal(labTreeKind(13), 'tree_fat');
});
