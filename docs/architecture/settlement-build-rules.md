# Settlement build rules

> **Status:** Basement live instance (2026-12-19). Quality lock for village / fort layout. Live hub is `composeStrip` + `createHireHub` from rewritten `CONFIG.hub` (west crofts, plank rings, south camp). Live fort is `CONFIG.fort` + `createFortYard`. Runtime seed generator **not implemented**; WORLD-GEN L4 buffers stay future.  

> **Owns:** Road-first settlement grammar, irregular khutir lots, river-in-settlement treatment, seed rebuild vs persist, role → brick mapping.  
> **Does not own:** Height / masks / AP suitability / path stamps → [world-gen-contract.md](./world-gen-contract.md); streaming / depth A–F → [open-world-regions.md](./open-world-regions.md); which mesh → [region-palettes.md](../art/region-palettes.md); kit tiers / ship gate → [asset-sourcing.md](../art/asset-sourcing.md); seat / collide → [physics-and-navigation-rules.md](../systems/physics-and-navigation-rules.md) §2.  
> **Play ref (local):** `refs/inspiration/play/village:cities build rules.mp4` — ~45 s vertical reel. Map the **rules**, not the Mediterranean kit, CTA, or third-party name in public copy.  
> **Scale:** `CONFIG.world` + [`scale-table.json`](../../packages/game-config/src/scale-table.json). A brick without a public mesh + manifest row + scale-table row is not rebuild-ready. Live exceptions (manifested, no scale-table row yet): edge-cap cliffs / `rock_tall*`, `fence_simpleLow`, `plant_bushLarge`.

## What you see in play

| Layer | Where | Owner |
| --- | --- | --- |
| Land + stamps | Heightfield, river carve, hub/fort/path flats | WORLD-GEN L1–L7 |
| Road | Hub → fort corridor (`pathHalfWidthM` 2.25 → ~4.5 m play width) | WORLD-GEN L6 / live `pathMinZ`…`pathMaxZ` |
| Hire khutir | Well + market / lumbermill / west crofts / plank rings; south-meadow camp. No izbas (see the legacy-house rule below) | `villages/hireHub.ts` · `CONFIG.hub` · `campfire.ts` |
| Fort yard | Closed Hexagon palisade rectangle + open gate + cabins / tower / well | `villages/fortYard.ts` · `CONFIG.fort` |
| Verge | Kenney rails + barrels / crates / wagon near settlements | `dressing.ts` · `settlement.ts` |
| Ecology | Grass / trees / rocks, man→wild | WORLD-GEN L8 · `foliage.ts` |
| Water | Code ribbon on the river mask | `riverWater.ts` |

Ground truth is the heightfield. Dirt path is a stamp + verge, not a tile mesh.

## Why villages look generic

A settlement reads as a demo when kits scatter in wild fill, houses ignore the road, the gate sits off the approach, and every reload is a new hand-placed XYZ list. The directed version uses the **same shipped bricks**. The difference is decisions made **before the first lot**.

Cheap tells on the live strip:

1. Village house lots are not placed. A legacy house (`house.glb`) never comes back to a village; the lab house is the only house.
2. Play opens at the south-meadow camp; hub mouth is still an open clearing; the fort gate is the only entry aligned to the road.
3. River has a ribbon, re-carve after L7, and a bank bias, but no crossing lined up with a settlement entry and no dock mesh.
4. West-croft plank rings ship in `CONFIG.hub.fences`; they are authored rails, not seed lots.
5. Reload rebuilds the authored list, not a seed.

## What the reference teaches

The reel is a city-builder lecture. Peak maps the **process**, not the orthogonal streets, sea walls, plaza fountains, or player road-drawing.

| Beat (~s) | On-screen rule | Peak mapping |
| --- | --- | --- |
| 0–5 | City builds itself from rules | Generator fills lots; nobody authors every house |
| 5–10 | **First comes the road.** Gate opens wherever the road arrives. **Only then** streets | WORLD-GEN path first; entry on that arrival; lanes after |
| 10–16 | River through the city → docks, promenade, bridges lined up with the gate | Ford on the road now; bank walk + landing clutter; bridge later |
| 16–23 | Lagoon → islands, sea wall, one way in: causeway + drawbridge | `pontic` later; one sentence only |
| 23–31 | Houses never saved. Reload rebuilds from the seed. Only damage and what people built persist | Generated kits disposable; session state persists later |
| 31–41 | Same rules + different culture → northern town or desert city. Nobody placed a house by hand | Region profile changes palette / density, not grammar |

## Game adaptation (do not paste the city builder)

Peak is commander-in-the-fray on a compact stylized map. Villages stay **irregular khutir** lots: well, market and crofts facing the lane or the well. Fort stays a palisade yard with a gate on the road.

**Legacy-house rule:** real villages (hire khutir and fort yard) carry **no legacy house**. The KayKit izba `house.glb` is not placed in any village. The breakable house of the lab (`pilot.md` Stage 4d) is the only house in the game. Village house lots have no shipped brick yet; choose a replacement before any village gets houses again.

| Keep from the reel | Drop from the reel |
| --- | --- |
| Road first, then entry, then lanes, then kits | Orthogonal street grid |
| Crossing lined up with the entry | Sea wall / lagoon / drawbridge as MVP |
| Seed rebuild; persist damage + player-built | Player-drawn roads / city-builder save |
| Same grammar, different culture | Mediterranean houses, plaza fountain kit |

## Two-phase order

Nature builds **land**. Play builds **circulation**. Settlement dress reads the finished road; it does not invent a second road.

```text
WORLD-GEN L1–L3 land + drainage
  → L5 APs (forced overrides win)
    → L6 path / road connecting required APs
      → L7 play stamps (flatten last)
        → settlement: entry → lanes → lots → river treatment
          → L8 ecology (man→wild; corridors and combat yards clear)
```

1. Nature builds land (WORLD-GEN L1–L3).
2. Play builds circulation: required APs, then the **road** connecting them.
3. Play stamps flatten last (L7) on hub / fort / path / ford.
4. Settlement **entry** (fort gate, hub mouth) sits where that road arrives.
5. Only then **lanes** inside the AP footprint.
6. Only then **kits** on lots that touch a lane or the maidan. Khutir stays irregular; houses face the lane or well, not a scatter in wild fill.
7. River through a settlement: crossing on the road (ford now; bridge later), bank walk along water, landing clutter at the bank.
8. Ecology last (L8).

Forced AP / path overrides still win (WORLD-GEN hybrid control). Hand XYZ in `CONFIG.hub` remains the basement compose list until the settlement generator lands (Phase 3).

## Settlement roles → bricks

Rebuild-from-scratch uses **Tier A** (shipped). Name a **Tier B** candidate only when Tier A has a hole. Full mesh paths live in [region-palettes.md](../art/region-palettes.md). Tiers live in [asset-sourcing.md](../art/asset-sourcing.md).

| Role | Grammar | Tier A brick | Tier B if hole |
| --- | --- | --- | --- |
| `entry` | Opens where the road arrives | Fort: Hexagon `fence_wood_straight_gate` on the corridor. Hub: open mouth on the same road (no palisade) | — |
| `lane` | Dirt inside the AP; houses face it | Heightfield stamp + Kenney verge rails near settlement | Kenney `path_*` tiles are **Tier C** (second ground) |
| `izba lot` | Retired from villages (legacy-house rule). Lab house only | None. `house.glb` is not used in villages | Hexagon `building_home_*` / Quaternius walls — only after a ship; choose before any village gets houses |
| `maidan` | Open yard at well | `well.glb` + `market.glb` + stalls / bench | — |
| `croft` | Farm beds off the combat pad | `farm_plot.glb` + shipped Kenney crops | Extra Kenney crop stages unshipped |
| `workshop` | Edge of hub, off corridor | `lumbermill.glb` | Builder `mill` / `watermill`; Hexagon blacksmith |
| `fort yard` | Flat combat pad behind gate | Palisade + `watchtower` + well (no house) | Hexagon church / tavern / stone wall — later, after ship |
| `river bank` | Walk the bank; dress with shipped clutter | Code ribbon + grass / tree / rock + barrels / crates / wagon | Dock mesh — none shipped |
| `crossing` | On the road, lined up with entry | Ford on carved channel (`ford` stamp) | Kenney `bridge_wood*` or Builder `bridge` |
| `verge` | Settlement-scoped, along the road | Kenney `fence_simple*` + Quaternius barrels / crates / wagon | Extra Kenney fence corners / gates |
| `edge cap` | Strip rim mountain wall | Kenney cliffs + `rock_tall*` (`edgeCap.ts`) | Hexagon hills as **distance cards only**, never playable ground |

Lagoon / causeway / drawbridge: Kenney Castle `bridge-draw` is reserve only; `pontic` later.

## Seed / persist

- Generated kits are disposable. Same `(worldSeed, regionId, chunkId, overrides)` rebuilds the same village.
- Persist only session state: party, loot, smashed wood, later player-built pieces. Peak has no city-builder save today — this is the later contract, not a live feature.
- Live strip: one basement instance + forced AP overrides. `composeStrip` + `createHireHub` place `CONFIG.hub` XYZ; `createFortYard` places `CONFIG.fort` until the generator lands.

## Culture = region profile

Same grammar. Region IDs change height / density / bank bias ([WORLD-GEN §7](./world-gen-contract.md), [region-palettes](../art/region-palettes.md)). No new biomes this pass. `steppe` / `polissia` reuse shipped meshes. Skip `carpathians` / `pontic` until those rows ship.

## Live strip mapping

| Contract piece | Live strip today | Debt |
| --- | --- | --- |
| Road | Authored ±Z corridor `pathMinZ` −40 … `pathMaxZ` 58 | Not graph-routed |
| Hub entry | South-meadow camp sit (`CONFIG.camp.fire` (−9, 68)); village / well north | Mouth not scored against road arrival |
| Fort entry | Open gate on the corridor at `CONFIG.fort.entryGate` `(0, −24)`; rear **backdoor** gap at `(0, −36.5)` (~2.4 m); yard `±13.25 × 10.5 m` on stamp inner 18 m | Keep gate↔road lock + one flank exit; no stacked palisade |
| Izba lots | Retired: `CONFIG.hub.houses` and fort cabins in `CONFIG.fort.buildings` still place `house.glb` in code until the legacy-house change lands | Seed lots on lanes / maidan once a replacement is chosen |
| Maidan / croft / workshop | Authored `CONFIG.hub` well, landmarks, west farmPlots, crops, props | Same kits; rule-place later |
| Yard fences | West-croft Kenney plank rings in `CONFIG.hub.fences` | Generator-placed rings later |
| Crossing | River re-carve after L7 + code ribbon; no bridge mesh | Ford stamp; ship a bridge before placing one |
| Seed | None | Add with W0 / generator |

## Acceptance

Basement compose is the live instance, not a generator close. Checkable when a generator or a from-scratch rebuild lands (Phase 3). Leftover basement debt that does not need `generateChunk`: market on the well maidan (not the camp meadow), lots touching lane/maidan, hub mouth vs road arrival.

1. Required APs connected by the road **before** any settlement kit is placed.
2. Fort gate (and hub mouth) sits on that road arrival; party-of-10 can walk the throat.
3. Every workshop / croft lot (and any future house lot) touches a lane or the maidan; none sit in L8 wild_fill.
4. Any house, once a replacement exists, faces the lane or the well; cluster stays irregular khutir, not a street grid.
5. River crossing, if the road crosses water, lines up with the settlement entry. Live default = ford.
6. Combat yards and the path corridor stay clear of trees and blocking kits.
7. Every placed brick is Tier A (public + manifest + scale-table), or a named Tier B ship landed first.
8. Same seed + overrides → same lots. Smashed wood / party / loot are the persist set, not the house list.
9. Strip still targets ~60 FPS desktop Chrome with party-of-10 in a busy hub ([§3.4](../design/game-design.md)).

## Non-goals

- Galia street grid, lagoon cities, sea walls, plaza fountains, player road-drawing.
- Zipf megacities, village BSP metrics, 1:1 historical maps.
- Hex / square tiles or Kenney `ground_path*` / `ground_river*` as playable ground.
- Mixing KayKit Builder + Quaternius Village + Hexagon as co-equal hero architecture in one view.
- New downloads this pass. Reserve kits stay in `refs/assets/` until a ship.

## Castle siting

A castle always sits on an elevated position, never on the level ground of the strip. The keep stands on a flat top that reaches at least `CONFIG.castleSite.apronMinM` past the castle walls, so the walls never meet the slope. The hill rises between `CONFIG.castleSite.riseMinM` and `CONFIG.castleSite.riseMaxM` above the flat ground at its foot, with the chosen rise in `CONFIG.castleSite.riseM`. The flat top and the foot are set by `CONFIG.castleSite.flatTopM` and `CONFIG.castleSite.hillFootM`.

The site is not a circle. Its outline is wobbled by bearing (`CONFIG.castleSite.outlineAmp`, read through `packages/scenarios/src/castleSite/siteShape.ts`), and the flat top, the hill foot, the moat and the bridge all follow that one outline, so the rings keep their order at every bearing.

**Hill dressing.** The hill's foot band is lumpy (`CONFIG.castleSite.hillBumpM`, zero at the flat top and at the foot), and rocks and cliff pieces stand on that slope, kept clear of the bridge bearing (`packages/scenarios/src/castleSite/rocks.ts` (seated by `apps/game/src/lab/labHillRocks.ts`)). The flat top stays flat for the castle and the palisade.

At the foot of the hill runs a water moat (`CONFIG.castleSite.moat`). A round palisade sits on the flat top (see below). A bridge deck (`CONFIG.castleSite.bridgeHalfWidthM`, spanning `bridgeStartM` to `bridgeEndM` on the +z side) crosses it. Beyond the moat sit the village houses and grain fields. Keep this light: one castle gets `CONFIG.castleSite.villageHouses` peasant houses, plus the resources and outbuildings a castle needs. The village centre is `CONFIG.castleSite.villageCentre`.

**Palisade on the flat top.** A palisade of fence runs stands as a round circle on the castle's flat top, on the castle side of the bridge. It sits outside the castle walls and inside the flat-top edge, so every run stands on level ground and never on the hill slope. One gate, `CONFIG.castleSite.palisade.gateWidthM` wide, is cut on the bridge bearing, so the bridge leads over the moat, up the slope, to the gate. Runs are whole fence runs (`CONFIG.castleSite.palisade.runLengthM`) spaced on the chord, so run ends meet; the spacing is stretched to close the circle. Planner: `packages/scenarios/src/castleSite/palisade.ts`. Test: `apps/game/src/lab/labPalisade.test.ts`.

**Watch towers on the road.** Two watch towers flank the castle road midway between the bridge start and the palisade gate, one either side, spaced as `CONFIG.castleSite.watchTowers.spacingM`. They keep clear of the road and of the palisade runs; rocks on the slope keep clear of them too. Planner: `packages/scenarios/src/castleSite/watchTowers.ts`, test `apps/game/src/lab/labWatchTowers.test.ts`.

**Flora on the castle site.** Grass, bushes, flower patches and mushroom groups cover the flat top outside the palisade, the hill slope and the village ground. They stay off the road, the bridge, the castle pieces, the palisade ring, the watch towers, the props and the moat water. Counts are `CONFIG.castleSite.flora`; placement is `packages/scenarios/src/castleSite/flora.ts`, test `apps/game/src/lab/labFloraPlan.test.ts`.

**Trees round the castle.** Breakable fell-trees (the lab's oaks, from the object library) stand on rings round the castle centre, a count per ring in `CONFIG.castleSite.trees`, clear of the village, the road and the yard. Placement is `packages/scenarios/src/castleSite/trees.ts`, test `apps/game/src/lab/labCastleTrees.test.ts`.

**Natural dressing beside the castle road.** A band either side of the road, between the palisade gate and the bridge, holds breakable trees, stones, grass and flower patches. It keeps clear of the watch towers, the village and the castle pieces. Band and spacing are `CONFIG.castleSite.roadside`; placement is in `castleSite/trees.ts` (trees), `castleSite/rocks.ts` (stones) and `castleSite/flora.ts` (grass and flowers). No loose props on the road.

The strip has no castle now. The lab castle is the only castle, and it follows this section.

**One planner.** `planCastleSite(centre, seed, groundHalfM)` in `packages/scenarios/src/castleSite/castleSite.ts` returns the whole site as plain data: ring, citadel, yard, village, towers, palisade, trees, rocks, flora and the garrison. The lab builds from that plan. Authored pieces sit in one reference frame (`CONFIG.castleSite.reference`) and shift to the given centre. Random parts use one seed (`CONFIG.castleSite.seed`) with one salt per layer. Tunables live in `CONFIG.castleSite`.

**Garrison.** The plan carries about 30 hostile guards with `castle_*` ids, one per post, each running a duty routine from the hostile duty branch ([hostile-duty-rules](../systems/hostile-duty-rules.md)).

**Village people.** The village beyond the moat has six villagers on job loops, routed on lanes and panicking as a crowd when scared. Rules and data: [world-gen-contract](world-gen-contract.md) §10f.

## Related

- [world-gen-contract.md](./world-gen-contract.md) — land, APs, path, stamps, L8 ecology
- [open-world-regions.md](./open-world-regions.md) — streaming + depth stack
- [region-palettes.md](../art/region-palettes.md) — role → shipped mesh
- [asset-sourcing.md](../art/asset-sourcing.md) — kit family + rebuild brick tiers
- [physics-and-navigation-rules.md](../systems/physics-and-navigation-rules.md) §2 — seat / collide
- [docs/tech/stack-and-budgets.md](../tech/stack-and-budgets.md) §3.5 — presentation
- [ground-and-vegetation.md](../art/ground-and-vegetation.md) — ground paint and plant cover
