import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SCALE_TABLE } from '../scaleTable';
import { OBJECT_LIBRARY, assertObjectLibrary } from './index';
import { STRUCTURE_OBJECTS } from './structures';
import type { ObjectDef } from './types';

const STRUCTURES: Record<string, ObjectDef> = STRUCTURE_OBJECTS;

const PUBLIC = fileURLToPath(new URL('../../../../apps/game/public', import.meta.url));
const publicExists = (url: string) => existsSync(`${PUBLIC}${url}`);

test('every collapse graph file exists, and house uses the house graph', () => {
  for (const [id, def] of Object.entries(STRUCTURES)) {
    if (def.breakage?.mode !== 'collapse') continue;
    const file = `/data/destruction/${def.breakage.graph}.support.json`;
    assert.ok(publicExists(file), `${id}: missing ${file}`);
  }
  assert.equal(STRUCTURES.house!.breakage?.mode === 'collapse' && STRUCTURES.house!.breakage.graph, 'house');
});

test('every model and ground layer model exists under apps/game/public', () => {
  for (const [id, def] of Object.entries(STRUCTURES)) {
    for (const url of [def.model, def.groundLayer?.model]) {
      if (url) assert.ok(publicExists(url), `${id}: missing ${url}`);
    }
  }
});

test('every breakage collider is a destructible prop-destruction-* with hp > 0', () => {
  for (const [id, def] of Object.entries(STRUCTURES)) {
    if (!def.breakage || !('collider' in def.breakage)) continue;
    const c = def.breakage.collider;
    assert.ok(c.startsWith('prop-destruction-'), `${id}: ${c} is not a prop-destruction-* collider`);
    const row = SCALE_TABLE.colliders[c];
    assert.ok(row, `${id}: collider ${c} not in scale-table`);
    assert.equal(row.destructible, true, `${id}: ${c} is not destructible`);
    assert.ok((row.hp ?? 0) > 0, `${id}: ${c} has no hp`);
  }
});

test('the object library passes its rules', () => {
  assert.doesNotThrow(() => assertObjectLibrary(OBJECT_LIBRARY));
});
