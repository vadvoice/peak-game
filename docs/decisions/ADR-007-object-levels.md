# ADR-007: Object levels (Atomic Design, adapted to the game)

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

Placeable objects were declared in several unrelated tables, so one object could be complete in one world and wrong in another ([placeable objects](../architecture/placeable-objects.md)). The object library (`packages/game-config/src/objects/`, `OBJECT_LIBRARY`) fixed that: one definition per id. It did not say what kind of thing each id is. A house, a wheelbarrow and a citadel looked the same in the data, and the dev view showed only a name.

Atomic Design (Brad Frost) gives a shared vocabulary: small parts combine into larger ones, and each level is defined once. We adopt the levels that match real duplication in this game. Templates and pages (zones, whole environments) are not defined yet. The planned generator builds those from the construction blocks, so they come later.

## Decision

1. **Three levels, in this game's terms.**

   | Level | Means here | Where it is declared | Examples |
   | --- | --- | --- | --- |
   | **Atom** | The smallest reusable part: a collider row, a chunk set, a support graph, a fell model, a height key, a scale-table asset | The referenced file or row (`scale-table.json`, `public/data/destruction/*.chunks.json`, `*.support.json`). Not an object entry. | `prop-destruction-crate`, `crate.chunks.json`, `citadel.support.json` |
   | **Molecule** | One placeable thing: a model with its collider, solidity and breakage rule | An `ObjectDef` in `OBJECT_LIBRARY`, with `level: 'molecule'` | `wheelbarrow`, `crate`, `oak`, `wall`, `fence`, `dummy` |
   | **Organism** | A standing structure or assembly built from several parts | An `ObjectDef` with `level: 'organism'` | `citadel`, `lumbermill`, `house`, `watchtower`, `well`, `market`, `cannon` |

   The **template** and **page** levels are not defined. Do not add them until the generator needs them.

2. **The library is the molecule registry.** No second registry. `OBJECT_LIBRARY` already holds one definition per id, validated by `objectDefProblems`. Every entry carries a required `level`.

3. **Level is not breakage mode.** `collapse`, `shatter` and `single` describe how a thing breaks. The level describes what the thing is. A wall and a house both collapse, and only the house is an organism.

4. **Composition rules.** An organism's parts are rules over part kinds (tags), not a list of ids: a count range, a relation (`around`, `near`, `stacked`) and an optional shape. Rules live in `compositions.ts` and are checked against the library. See [organism composition](../architecture/organism-composition.md).

5. **Atoms are checked by reference.** Each molecule's atom references must resolve: colliders exist in the scale table with `destructible` and `hp`, chunk and model files exist, support graphs exist. `library.test.ts` already checks these. Extending the check is cheaper than an atom registry.

6. **Dev view.** `placeObject` tags each placed root with `userData.objectId`. Every seated body under it is named `owner › part` (`seatBodyName`, e.g. `citadel › Block_07`). Shift+Backquote shows `owner › part · level · shape`, with the level read from the owner. Bodies made outside `seatSolid` (for example the cannon's own bodies) keep their builder's name.

## Consequences

- Every new `ObjectDef` must declare `level`. The type makes a missing field a compile error, and `library.test.ts` checks it at test time.
- Changing a level is a data change, and the dev view shows it at once.
- Organism parts and the template grammar are deferred. Do not invent them before the generator exists.
- The strip castle is not yet a library object: its parts are kit units (`castle_*`, molecules), and the keep is built by `buildCastle.ts`. Its migration to a `citadel` organism waits until its work is committed.

Related: [ADR-006](ADR-006-module-boundaries.md) (layers: `game-config` stays pure, so levels are plain data), [placeable objects](../architecture/placeable-objects.md) (the duplication this addresses), [phase log](../log/phase-log.md) (status).
