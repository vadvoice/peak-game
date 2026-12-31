# Strip castle

> **Status:** Built 2026-12-31 on the strip's west bench. Checks: `check-castle` (layout) and `check-castle-strip` (live build). Host playtest pending. Dated detail in [phase log](../log/phase-log.md).
> **Owns:** the castle's shape on the strip: two wall rings, gates, towers, moat, causeway, peasant houses, and what it clears.
> **Does not own:** the land under it ([world-gen-contract](./world-gen-contract.md) and the `landform` stamps), the lab kits themselves ([destruction pilot](../destruction/pilot.md)), or the house collapse rules ([physics and navigation](../systems/physics-and-navigation-rules.md)).

## Purpose

A walled stronghold for the strip, built from the lab's own kits. Placed: the castle-kit tower stacks and the breakable lab citadel, the stone wall piece, the lab watchtowers (breakable gatehouses), home_A (breakable barracks), lumbermill, well, market, crates, barrels, stools, buckets, all ten decor kinds, campfire and rock scenery, flags on the tower tops, the open wood gate, the archery target, two cannons (parked, not fired), and the breakable house. The keep and courtyard hold the important buildings. The peasants' houses sit beyond the second wall, outside the moat.

Also placed: live oaks (lab fell-tree, combat targets), training dummies, one breakable wall section and one breakable palisade run (both lab graphs, with the lab fence scale).

Also placed: explosive kegs (a break blasts the strip's breakables in radius; hero and hostile damage is not wired yet, since the castle has no people getter), floor weapons and a garrison of hostiles (both wired in `main.ts` from the castle layout). The rings are static stone pieces and the gate is static and open.

Reuse: the castle draws on the shared helpers in `lab/` and `world/stripBreakables.ts`. A kit library for other environments is the planned next step, not built yet.

## Rules

1. **One description, three readers.** `castle/castleLayout.ts` is pure geometry. The coverage map (terrain), the clearing test and the builder all read it. Nothing else holds castle coordinates.
2. **Rings are concentric** about `CONFIG.castle.centre`. The inner ring is the keep wall, the outer ring the curtain wall. Both have one gate, facing east toward the main road.
3. **The moat is a river.** It is a ring channel carved into the heightfield and filled with the river's water surface. It is open only at the gate sector, where the causeway crosses on dry ground.
4. **Terrain order.** The castle platform is flattened first, and the keep terrace is raised inside it. The causeway flattens to play height. The moat is carved after the stamps, so the platform does not fill it back in.
5. **Clearing is strip-only.** Trees, rocks and grass stay out of the castle's clear disc on the strip. A generated mission map keeps its own clearing (`blocksPlayCorridorFor`).
6. **Peasant houses are breakable.** They are the lab's breakable house (`addBreakableHouse`). The ring of houses sits inside the flat platform, beyond the moat, and off the gate sector and the road.
7. **The world is wider for it.** The strip is widened so the castle, its moat and village fit with the perimeter rim clear of the platform. The castle's own land is not part of the rim.

## Tunables

All numbers live in `CONFIG.castle` and `CONFIG.landform` (`stripWidthM`, `cellsX`). Read the keys, not this page.

- Layout: `centre`, `innerWallR`, `outerWallR`, `gateHalfM`, `wallSegM`, `wallHeightM`.
- Moat and causeway: `moat`, `causeway`.
- Terrain: `platform`, `keepTerrace`.
- Towers: `towerHeightM`, `keepHeightM`.
- Village: `houses`.
- Clearing: `clearRadiusM`.

## Status

Built, with the shipped kits. Host playtest pending: how the castle reads from the hero's camera, the moat depth, and the boot cost of the extra wall pieces.

Siting rule: the castle must sit on an elevated hill with a moat and bridge ([Castle siting](./settlement-build-rules.md#castle-siting)). The strip castle does not conform yet; it stands on a flat platform.

## Open questions

- Walkable ramparts and a keep stair (the levels are the stacked towers and the raised keep terrace for now).
- A gate that opens and closes, and a bridge model (the causeway is a flat path for now).
