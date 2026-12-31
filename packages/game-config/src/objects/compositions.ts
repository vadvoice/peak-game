import type { ObjectDef } from './types';
import type { ObjectTag } from './tags';

/**
 * Composition rules for organisms (ADR-007): what an organism is built from and how the parts sit.
 * Pure data. The generator reads these to build a valid organism; nothing places them yet.
 *
 * - `anchor`: the organism id in the library, or `null` while the organism has no model yet.
 * - `tag`: a part kind from `OBJECT_TAGS`. Counts only match molecules with that tag.
 * - `relation`: `around` (in a ring round the anchor), `near` (close by), `stacked` (on top of each other).
 * - `shape`: `pyramid` for a stacked group that narrows to a top.
 * - `planned`: no molecule carries the tag yet. Required while that is true; a validator error once one exists.
 */
export type PartRelation = 'around' | 'near' | 'stacked';

export type PartRule = {
  tag: ObjectTag;
  min: number;
  max?: number;
  relation: PartRelation;
  shape?: 'pyramid';
  /** `anchor`: a seat's front (local +z, see seats/seats.ts) points at the organism's anchor. */
  facing?: 'anchor';
  planned?: true;
  note?: string;
};

export type Composition = {
  anchor: string | null;
  parts: readonly PartRule[];
  note?: string;
};

/**
 * Relation distances in metres, measured by apps/game/src/lab/labCastleYard.test.ts. `near` is from the
 * organism centre; `around` is from the anchor; `stack*` is the spacing between stacked pieces.
 */
export const RELATION_M = { near: 7, aroundMin: 3, aroundMax: 7, stackMin: 2, stackMax: 2.5 } as const;

export const COMPOSITIONS = {
  firepit: {
    anchor: null,
    note: 'The campfire is a molecule, so the firepit has no organism entry yet. "Several" seats = 3, "bushes" = 2 (assumed).',
    parts: [
      { tag: 'bucket', min: 1, relation: 'near' },
      { tag: 'bush', min: 2, relation: 'around', planned: true },
      { tag: 'seat', min: 3, relation: 'around', facing: 'anchor' },
      { tag: 'firewood', min: 1, relation: 'near' },
    ],
  },
  lordsTable: {
    anchor: null,
    note: 'The lord\'s table is the anchor; its seats sit beside it and face it.',
    parts: [{ tag: 'seat', min: 2, relation: 'near', facing: 'anchor' }],
  },
  forge: {
    anchor: null,
    note: 'No forge model yet. Counts "buckets of water" = 2 (assumed).',
    parts: [
      { tag: 'metal', min: 1, relation: 'near', planned: true },
      { tag: 'water-bucket', min: 2, relation: 'near' },
      { tag: 'workbench', min: 1, relation: 'near', planned: true },
      { tag: 'anvil', min: 1, relation: 'near' },
      { tag: 'wheelbarrow', min: 1, relation: 'near' },
      { tag: 'tools', min: 1, relation: 'near', planned: true },
    ],
  },
  market: {
    anchor: 'market',
    note: 'A pyramid of three barrels is the smallest stack (assumed).',
    parts: [
      { tag: 'crate', min: 1, relation: 'around' },
      { tag: 'fruit', min: 1, relation: 'around' },
      { tag: 'barrel', min: 3, relation: 'stacked', shape: 'pyramid' },
    ],
  },
} satisfies Record<string, Composition>;

export type CompositionId = keyof typeof COMPOSITIONS;

/**
 * Rule breaks for the composition set. `lib` and `tags` are passed in, so this stays pure and has no import cycle.
 * Empty when every rule holds.
 */
export function compositionProblems(
  lib: Record<string, ObjectDef>,
  tags: Record<string, readonly string[]>,
  comps: Record<string, Composition>,
): string[] {
  const out: string[] = [];
  for (const [id, c] of Object.entries(comps)) {
    const bad = (msg: string) => out.push(`${id}: ${msg}`);
    if (c.anchor !== null && lib[c.anchor]?.level !== 'organism') bad(`anchor ${c.anchor} is not an organism in the library`);
    if (c.parts.length === 0) bad('no parts');
    for (const p of c.parts) {
      const ids = tags[p.tag];
      if (!ids) {
        bad(`tag ${p.tag} is not in OBJECT_TAGS`);
        continue;
      }
      if (p.min < 0 || (p.max !== undefined && p.max < p.min)) bad(`${p.tag}: bad count ${p.min}..${p.max ?? '∞'}`);
      const molecules = ids.filter((oid) => lib[oid]?.level === 'molecule').length;
      if (molecules === 0 && !p.planned) bad(`${p.tag} has no molecule yet: mark the part planned`);
      if (molecules > 0 && p.planned) bad(`${p.tag} now has ${molecules} molecule(s): drop planned`);
    }
  }
  return out;
}

/** Parts that have no molecule yet. The test prints these as the known gaps. */
export function compositionGaps(comps: Record<string, Composition>): { organism: string; tag: string }[] {
  return Object.entries(comps).flatMap(([organism, c]) =>
    c.parts.filter((p) => p.planned).map((p) => ({ organism, tag: p.tag })),
  );
}
