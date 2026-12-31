// Organism composition rules: the rules hold against the library, planned parts are marked, and bad rules are refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OBJECT_LIBRARY } from './index';
import { OBJECT_TAGS } from './tags';
import { COMPOSITIONS, compositionGaps, compositionProblems, type Composition } from './compositions';
import type { ObjectDef } from './types';

const lib = OBJECT_LIBRARY as Record<string, ObjectDef>;

test('every composition rule holds against the library', () => {
  assert.deepEqual(compositionProblems(lib, OBJECT_TAGS, COMPOSITIONS), []);
});

test('the market is anchored on an organism; the firepit and the forge have no model yet', () => {
  assert.equal(COMPOSITIONS.market.anchor, 'market');
  assert.equal(lib.market!.level, 'organism');
  assert.equal(COMPOSITIONS.firepit.anchor, null);
  assert.equal(COMPOSITIONS.forge.anchor, null);
});

test('the known gaps are listed (planned parts with no molecule yet)', (t) => {
  const gaps = compositionGaps(COMPOSITIONS).map((g) => `${g.organism}:${g.tag}`);
  t.diagnostic(`planned gaps: ${gaps.join(', ')}`);
  assert.ok(gaps.includes('forge:metal'));
});

test('a rule on a tag with no molecule must be marked planned', () => {
  const rules: Record<string, Composition> = { x: { anchor: null, parts: [{ tag: 'metal', min: 1, relation: 'near' }] } };
  assert.ok(compositionProblems(lib, OBJECT_TAGS, rules).some((p) => p.includes('mark the part planned')));
});

test('a planned part whose tag now has a molecule is refused', () => {
  const rules: Record<string, Composition> = { x: { anchor: null, parts: [{ tag: 'metal', min: 1, relation: 'near', planned: true }] } };
  assert.ok(compositionProblems(lib, { metal: ['wheelbarrow'] }, rules).some((p) => p.includes('drop planned')));
});

test('an anchor that is a molecule is refused, and a bad count range too', () => {
  const rules: Record<string, Composition> = {
    x: { anchor: 'crate', parts: [{ tag: 'crate', min: 3, max: 1, relation: 'around' }] },
  };
  const probs = compositionProblems(lib, OBJECT_TAGS, rules);
  assert.ok(probs.some((p) => p.includes('not an organism')));
  assert.ok(probs.some((p) => p.includes('bad count')));
});
