// Object library: rule check, shipped files exist, breakage colliders are destructible, ids do not collide.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { OBJECT_FAMILIES, OBJECT_LIBRARY, assertObjectLibrary, type ObjectDef } from './index';

// This file sits at packages/game-config/src/objects; the repo root is four levels up.
const REPO = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../..');
const PUBLIC = resolve(REPO, 'apps/game/public');
const SCALE_TABLE = JSON.parse(readFileSync(resolve(REPO, 'packages/game-config/src/scale-table.json'), 'utf8')) as {
  colliders: Record<string, { destructible?: boolean; hp?: number }>;
};

const entries = Object.entries(OBJECT_LIBRARY) as [string, ObjectDef][];

test('library passes the rule check', () => {
  assert.doesNotThrow(() => assertObjectLibrary(OBJECT_LIBRARY));
});

test('every model and chunk file exists under apps/game/public', () => {
  for (const [id, def] of entries) {
    const files = [def.model, def.breakage?.mode === 'shatter' ? def.breakage.chunks : undefined].filter(
      (f): f is string => Boolean(f),
    );
    for (const f of files) assert.ok(existsSync(resolve(PUBLIC, '.' + f)), `${id}: missing ${f}`);
  }
});

test('every breakage collider is a destructible scale-table row with hp', () => {
  for (const [id, def] of entries) {
    if (!def.breakage || !('collider' in def.breakage)) continue;
    const c = def.breakage.collider;
    const row = SCALE_TABLE.colliders[c];
    assert.ok(row, `${id}: collider ${c} not in scale-table.json`);
    assert.equal(row.destructible, true, `${id}: collider ${c} is not destructible`);
    assert.ok((row.hp ?? 0) > 0, `${id}: collider ${c} has no hp`);
  }
});

test('every shatter entry has its chunk file under data/destruction', () => {
  for (const [id, def] of entries) {
    if (def.breakage?.mode !== 'shatter') continue;
    assert.ok(def.breakage.chunks.startsWith('/data/destruction/'), `${id}: chunks outside data/destruction`);
    assert.ok(existsSync(resolve(PUBLIC, '.' + def.breakage.chunks)), `${id}: missing chunk set ${def.breakage.chunks}`);
  }
});

test('ids are unique across families', () => {
  const familySize = Object.values(OBJECT_FAMILIES).reduce<number>((n, fam) => n + Object.keys(fam).length, 0);
  assert.equal(Object.keys(OBJECT_LIBRARY).length, familySize, 'an id appears in two families and one overwrote the other');
  for (const [id, def] of entries) {
    if (!def.breakable) continue;
    const owners = Object.entries(OBJECT_FAMILIES).filter(([, fam]) => id in fam).map(([name]) => name);
    assert.equal(owners.length, 1, `${id}: breakable id must live in exactly one family (found ${owners.join(', ')})`);
  }
});

test('every entry declares an Atomic Design level (ADR-007)', () => {
  for (const [id, def] of entries) {
    assert.ok(def.level === 'molecule' || def.level === 'organism', `${id}: level must be molecule or organism`);
  }
});

test('the citadel, lumbermill and cannon are organisms; the wheelbarrow is a molecule', () => {
  assert.equal((OBJECT_LIBRARY as Record<string, ObjectDef>).citadel!.level, 'organism');
  assert.equal((OBJECT_LIBRARY as Record<string, ObjectDef>).lumbermill!.level, 'organism');
  assert.equal((OBJECT_LIBRARY as Record<string, ObjectDef>).cannon!.level, 'organism');
  assert.equal((OBJECT_LIBRARY as Record<string, ObjectDef>).wheelbarrow!.level, 'molecule');
});
