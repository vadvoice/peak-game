# Organism composition rules

> **Status:** rules written in code; no generator reads them yet. Host playtest and generator work pending.
> **Owns:** the rules. Code: `packages/game-config/src/objects/compositions.ts` (rules and checks), `tags.ts` (part kinds). Decision: [ADR-007](../decisions/ADR-007-object-levels.md).

## What a rule says

An organism is built from parts. A rule names the part kind (a tag), how many (`min`, `max`), and how the parts sit relative to the anchor:

| Relation | Meaning |
| --- | --- |
| `around` | in a ring round the anchor |
| `near` | close by the anchor |
| `stacked` | on top of each other; `shape: 'pyramid'` narrows to a top |

Tags group library molecules by what they are (`bucket`, `seat`, `crate`, `fruit`, ...). A rule asks for a tag, never for one id, so any molecule with that tag fits.

## Current rules

| Organism | Anchor | Parts |
| --- | --- | --- |
| Firepit | none yet (campfire is a molecule) | bucket near; bushes ×2 around; seats ×3 around; firewood near |
| Forge | none yet | metal near; water buckets ×2 near; workbench near; anvil near; wheelbarrow near; tools near |
| Market | `market` | crates around; fruit around; barrels ×3 stacked as a pyramid |
| Lord's table | the table (`lordsTable`) | seats ×2 near, each facing the table |

Seats face their anchor: a chair or stool's front (local +z) points at the firepit or table. The rule is `facing: 'anchor'`; the yard computes each seat's `rotY` from its anchor, and the yard test checks it within a small tolerance. Counts marked "assumed" in the code's notes are our reading of "several" and "buckets". Change them in `compositions.ts`.

## Yard check

The lab castle yard (`packages/scenarios/src/castleSite/yard.ts`, `CASTLE_ORGANISMS`) is built to these rules. `apps/game/src/lab/labCastleYard.test.ts` measures each part against `RELATION_M`. Shatter props have no height, so the market's barrel pyramid is a flat triangle, not a true stack.

## Known gaps

A part with no molecule yet is marked `planned`. The test prints them; they are the next library work:

- **Bush** (firepit): a bush model exists under `nature/` but is not a library object.
- **Metal, workbench, tools** (forge): no library entry.

The check goes both ways. A planned part that gains a molecule fails until its `planned` flag is removed, so the gap list cannot drift.

## Adding a rule

1. Give the molecules their tag in `OBJECT_TAGS`.
2. Add the organism to `COMPOSITIONS` with its anchor (an organism id, or `null`).
3. Run `pnpm check-objects`. A rule with no molecule for a tag fails unless it is `planned`.

## House (world-gen rule)

Every house is one shared shell plus one interior layout, `house.furniture.json` (`house_interior`). Reused houses must look the same: no per-house furniture, rotation or offset. Seats (chairs, stool) face the table; the yaw is computed from positions. Enforced by `apps/game/src/lab/houseLayout.test.ts`.
