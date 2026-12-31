// Every lab layout kind maps to an existing library id. Run: `pnpm check-objects` from apps/game.
import assert from 'node:assert/strict';
import { test } from 'node:test';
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
