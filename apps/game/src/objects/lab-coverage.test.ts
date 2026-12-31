// Every lab layout kind maps to an existing library id. Run: `pnpm check-objects` from apps/game.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { OBJECT_LIBRARY } from '@peak/game-config';
import {
  LAB_DECOR_KINDS,
  LAB_SCENERY_KINDS,
  LAB_SHATTER_PROP_KINDS,
  LAB_TOPPLE_KINDS,
  LAB_TOWN_BUILDING_KINDS,
  LAB_TOWN_PROP_KINDS,
} from '@peak/scenarios';
import {
  LAB_CAMPFIRE_LOGS_OBJECT,
  LAB_DECOR_OBJECT,
  LAB_KEG_OBJECT,
  LAB_SCENERY_OBJECT,
  LAB_SHATTER_OBJECT,
  LAB_STRUCTURE_OBJECT,
  LAB_TOPPLE_OBJECT,
  LAB_TOWN_BUILDING_OBJECT,
  LAB_TOWN_PROP_OBJECT,
  LAB_TREE_OBJECTS,
} from './labKinds';

const lib = OBJECT_LIBRARY as Record<string, unknown>;

function check(label: string, map: Record<string, string>, kinds: readonly string[]): string[] {
  const missing: string[] = [];
  for (const kind of kinds) {
    const id = map[kind];
    if (id === undefined) missing.push(`${label}.${kind}: no mapping`);
    else if (!(id in lib)) missing.push(`${label}.${kind} -> '${id}' missing from OBJECT_LIBRARY`);
  }
  return missing;
}

test('every lab kind maps to a library id', () => {
  const missing = [
    ...check('shatter', LAB_SHATTER_OBJECT, LAB_SHATTER_PROP_KINDS),
    ...check('decor', LAB_DECOR_OBJECT, LAB_DECOR_KINDS),
    ...check('scenery', LAB_SCENERY_OBJECT, LAB_SCENERY_KINDS),
    ...check('topple', LAB_TOPPLE_OBJECT, LAB_TOPPLE_KINDS),
    ...check('townBuilding', LAB_TOWN_BUILDING_OBJECT, LAB_TOWN_BUILDING_KINDS),
    ...check('townProp', LAB_TOWN_PROP_OBJECT, LAB_TOWN_PROP_KINDS),
    ...check('structure', LAB_STRUCTURE_OBJECT, Object.keys(LAB_STRUCTURE_OBJECT)),
  ];
  for (const id of [LAB_KEG_OBJECT, LAB_CAMPFIRE_LOGS_OBJECT]) {
    if (!(id in lib)) missing.push(`'${id}' missing from OBJECT_LIBRARY`);
  }
  assert.deepEqual(missing, []);
});

/** Lab objects that stay non-breakable on purpose: walk-through scenery and animals, and the town's standing buildings. */
const LAB_NON_BREAKABLE = new Set<string>([
  'campfire',
  'campfire-logs-scenery',
  'rock',
  'cow',
  'horse',
  'donkey',
  'alpaca',
  'town-watchtower',
  'town-well',
  'town-market',
]);

test('every lab object is breakable unless it is on the non-breakable list', () => {
  const placed = [
    ...Object.values(LAB_DECOR_OBJECT),
    ...Object.values(LAB_SCENERY_OBJECT),
    LAB_CAMPFIRE_LOGS_OBJECT,
    ...Object.values(LAB_SHATTER_OBJECT),
    ...Object.values(LAB_TOPPLE_OBJECT),
    ...Object.values(LAB_TOWN_BUILDING_OBJECT),
    ...Object.values(LAB_TOWN_PROP_OBJECT),
    ...Object.values(LAB_STRUCTURE_OBJECT),
    LAB_KEG_OBJECT,
    ...LAB_TREE_OBJECTS,
  ];
  const notBreakable = [...new Set(placed)].filter((id) => {
    const def = OBJECT_LIBRARY[id as keyof typeof OBJECT_LIBRARY] as { breakable: boolean } | undefined;
    return def !== undefined && !def.breakable && !LAB_NON_BREAKABLE.has(id);
  });
  assert.deepEqual(notBreakable, []);
  // The exceptions are really non-breakable in the library (a stale list would hide a breakable change).
  for (const id of LAB_NON_BREAKABLE) {
    const def = OBJECT_LIBRARY[id as keyof typeof OBJECT_LIBRARY] as { breakable: boolean };
    assert.equal(def.breakable, false, id);
  }
});

test('topple defs carry the collider the sim topple table names', async () => {
  const { TOPPLE_COLLIDER } = await import('@peak/sim');
  for (const id of Object.values(LAB_TOPPLE_OBJECT)) {
    const def = OBJECT_LIBRARY[id as keyof typeof OBJECT_LIBRARY] as { breakage?: { mode: string; collider?: string } };
    assert.equal(def.breakage?.mode, 'topple', id);
    assert.equal(def.breakage?.collider, TOPPLE_COLLIDER[id], id);
  }
});

test('every fell def has its cut model on disk, and the lab trees are breakable fells', () => {
  const PUBLIC = resolve(fileURLToPath(new URL('../../public', import.meta.url)));
  for (const [id, def] of Object.entries(OBJECT_LIBRARY) as [string, { breakage?: { mode: string; fellModel?: string } }][]) {
    if (def.breakage?.mode !== 'fell') continue;
    assert.ok(def.breakage.fellModel, `${id}: fell def has no fellModel`);
    assert.ok(existsSync(resolve(PUBLIC, '.' + def.breakage.fellModel)), `${id}: missing ${def.breakage.fellModel}`);
  }
  for (const id of LAB_TREE_OBJECTS) {
    const def = OBJECT_LIBRARY[id] as { breakable: boolean; breakage?: { mode: string } };
    assert.equal(def.breakable, true, id);
    assert.equal(def.breakage?.mode, 'fell', id);
  }
});
