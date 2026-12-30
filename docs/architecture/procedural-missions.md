# Procedural missions

> **Status:** Draft 2026-12-30. Design only; **not implemented**. The nine hand-authored signals are unchanged; `wild-field` is the first generated one (status in the phase log).
> **Owns:** What a generated mission is, the template fields, the composition rules that turn seed + template into a strip instance, and the mission-level checks.
> **Does not own:** Height, masks and path maths → [world-gen-contract.md](./world-gen-contract.md); settlement lots and roles → [settlement-build-rules.md](./settlement-build-rules.md); streaming → [open-world-regions.md](./open-world-regions.md); which mesh → [region-palettes.md](../art/region-palettes.md); which kit is shippable → [asset-sourcing.md](../art/asset-sourcing.md); break archetypes → the destruction pilot ([pilot.md](../destruction/pilot.md)).

## 1. What exists today

- The overworld has **nine hand-authored distress signals** and one generated signal, `wild-field` (`apps/game/src/overworld/geo.ts`). E opens the mission dialog; the hand-authored signals start the strip with `?mission=<id>`, and `wild-field` opens `/world.html?mission=wild-field`.
- The strip is a hand-placed instance: `CONFIG.hub`, `CONFIG.fort`, `CONFIG.landform.aps`.
- A won gate fight records the signal id (`volya.liberated`, `overworld/liberation.ts`). The id is the key.
- So a mission is already "a strip + an id + a win condition". Procedural missions replace the hand-placed strip with a generated one. They keep the same entry, win and record flow.

## 2. Definition

A **mission** is:

```text
generateMission(missionSeed, template, overrides?) → {
  strip: generateChunk(...)         // world-gen-contract output
  pois: Poi[]                       // settlement + POI rules, §4
  roads: PathPoly[]                 // the road graph between required POIs
  garrison: Spawn[]                 // hostile placement, §6
  objective: Objective              // what "won" means, §5
  destructibles: Placement[]        // breakable bricks only, §7
  id: 'proc-<missionSeed>'          // the liberation key
}
```

Same `(missionSeed, template)` gives the same mission on every machine. The mission id `proc-<seed>` is the liberation key, so a generated mission is recorded the same way as a signal.

## 3. Template fields

A template is data, not code. It sets the knobs and the allowed content.

| Field | Meaning |
| --- | --- |
| `region` | Region profile from the world-gen contract §7 |
| `size` | Count of POIs and garrison bands, not metres. Values live in `CONFIG` |
| `required` | POI types that must exist (e.g. `khutir`, `fort_yard`) |
| `optional` | POI types drawn by weight, within budget |
| `objective` | One of the types in §5 |
| `threat` | Garrison band from the hostile archetype matrix |
| `dressing` | Which breakable archetypes may appear (§7) |

Numbers for sizes, weights and bands go in `CONFIG` (rule 10: name the key, do not copy the number here).

## 4. Composition rules

Order follows the two-phase rule in the settlement doc: nature, then circulation, then settlements, then ecology.

1. **Land** from the world-gen contract (L1–L3).
2. **Required POIs** placed by suitability (contract §8). Forced overrides win. A khutir and a fort yard are always required.
3. **Road graph** connects every required POI (contract L6). A road that cannot connect rejects the seed; it does not connect through a gap.
4. **Crossing**: if the road crosses the river, a ford sits on it. A bridge only after the bridge is shipped.
5. **Entries**: the fort gate and khutir mouth face the road arrival (settlement rule).
6. **Optional POIs** by weight, within the budget. Each must touch the road or the verge. Allowed set at launch:
   - woodcut (four oaks on the corners, two crates; the yard slot stays clear)
   - quarry (two wheelbarrows and two sacks, and two rocks as non-solid scenery)
   - camp (a campfire on the centre as non-solid scenery, a tent, two barrels, a crate and a sack)
   - market (the lab's market, two stalls and two crates)
   - watchtower (a lone sectioned watchtower, two barrels and two crates)
   - The template draws two to four of these per seed, never a repeat. Object kinds come from the lab's breakable list, plus the non-solid scenery kinds `campfire` and `rock` (`LabSceneConfig.scenery`).
   - Any two points keep the point spacing rule (`gen/validate.ts`) and every object keeps the road corridor.
   - A drawn river that cannot clear the layout rejects the sub-seed; the next one is drawn.
   - overlook (height with line-of-sight to a landmark; no brick)
   - farm plot (croft beside the khutir)
   - ruin (destroyed-building variant; after its tier is confirmed)
7. **Flatten** the stamps last (contract L7).
8. **Ecology** last (contract L8). Corridors and combat yards are kept clear.

Only Tier A bricks (shipped, manifested, scale-table row) may be placed. A POI whose bricks are missing is skipped and logged, not faked.

## 5. Objectives

Each objective has a win test and a fail test. The launch set is deliberately small.

| Objective | Win | Fail |
| --- | --- | --- |
| `hold_gate` | Fort gate garrison cleared (today's signal rule) | Hero down with no squad left |
| `clear_camp` | Every hostile in one POI cleared | Same as above |
| `escort` | A named unit reaches the far POI | Unit dies |
| `defend` | Khutir survives a timed wave | Khutir destroyed |

`hold_gate` is the default, so a generated mission works on day one with the existing win flow.

**Gate rule (`gate-clear`).** The gate is an open approach: it sits on the fort's south face inside the yard, and no object (scenery included) stands within `GATE_CLEAR_M` of it. The win test does not read the gate; a spec whose gate is blocked is refused when the objective is built.

## 6. Garrison and encounters

- Fort yard garrison: placed inside the yard, never in the combat clear mask.
- Patrols: on the road and verge, between POIs.
- Ambush: at a choke on the road, optional.
- Archetypes and counts come from the hostile archetype matrix and the duty rules. Pack tactics apply as they do on the signals.
- Hard limit: the garrison count is capped by the same budget as the strip (party of ten, ~60 FPS).

## 7. Destructibles

- Placed only from bricks that have a breakable archetype (see the destruction pilot).
- Each POI carries its own breakables. A khutir's crates, barrels and stalls; a fort's palisade and gate; a camp's tent and sacks; a woodcut's trees.
- Support-graph structures (watchtower, palisade run, house) are placed only as whole pieces, never cut.
- **Chaos radius (`relied-breakable-near`).** A break beyond `CONFIG.destructionPilot.chaos.farM` from the start gets chips only. So the breakables of the khutir and the camp, which the player is meant to smash, stand within that radius of the start. The side bands for those two kinds sit nearest the start (`LAYOUT.nearZM`). The fort is exempt: its gate lies out past the radius, and its garrison is hostiles, which take no chaos.
- The `dressing` field in the template decides which archetypes appear.

## 8. Checks

Mission-level checks run after the world-gen checks (contract §9). On a hard fail, log the mission seed and the failing rule. Never silently re-roll.

1. Every required POI is reachable on the road graph.
2. Objective target exists and is reachable from the hero's spawn.
3. No garrison inside a combat yard, a road corridor or the hero's spawn radius.
4. Garrison and destructible counts are within `CONFIG` budgets.
5. Same seed gives the same mission (determinism test: generate twice, compare hashes).
6. The mission is winnable headlessly (a scripted run clears the objective).
7. Rule checks: the relied-on breakable radius and the gate rule (`apps/game/scripts/check-mission-rules.mjs`).

## 9. Open questions

These are needed before the build starts. Defaults are in brackets.

1. **Scope of the first mission:** strip only, one region [`forest_steppe`], or the whole overworld?
2. **Overworld link:** do generated missions appear as new signals on the map, or only from the nine existing ones (replacing their layout)? [new signals, nine kept]
3. **Objective set:** launch with `hold_gate` only, or all four? [`hold_gate` only]
4. **Reserve bricks:** allowed in the first generator, or Tier A only? [Tier A only]
5. **Destructibles:** which archetypes are allowed at launch? [Shatter and Collapse; Fell only after the oak is playtested]
6. **Who playtests:** gates are "host playtest pending" per the current rules, so each phase needs a host check before the next starts.

## 10. Phases

- **P0 (this doc):** agree §9.
- **P1:** generator for khutir + fort + road on the strip. Checks §8.1–5.
- **P2:** optional POIs, budgets, dressing from the POI list.
- **P3:** garrison and objectives, headless win test (§8.6).
- **P4:** destructibles per POI. Gated on the destruction pilot's playtest result.
- **Overworld link:** only after §9.2 is decided.

## Tunables

None yet. Sizes, weights, garrison bands and budgets will be named `CONFIG.*` keys when P1 starts. Do not add numbers to this doc.

## Related

- [world-gen-contract.md](./world-gen-contract.md) — land, APs, path, stamps, ecology
- [settlement-build-rules.md](./settlement-build-rules.md) — road first, entries, lots, roles → bricks
- [open-world-regions.md](./open-world-regions.md) — streaming and depth stack
- [pilot.md](../destruction/pilot.md) — destruction archetypes and gates
- [asset-sourcing.md](../art/asset-sourcing.md) — tier rules for shippable bricks
- [GDD](../GDD.md) — feature status
