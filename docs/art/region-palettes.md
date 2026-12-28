# Region palettes — dress role → shipped asset

> **Status:** Thin lookup for Stage 3 / W2. Answers *which mesh*, not *how to generate land* or *how to lay lots*.  
> **Land / masks:** [world-gen-contract.md](../architecture/world-gen-contract.md) (L8 ecology + corridor/yard clear).  
> **Lot grammar:** [settlement-build-rules.md](../architecture/settlement-build-rules.md) (road → entry → lanes → kits).  
> **Ground paint / plant LOD:** [ground-and-vegetation.md](./ground-and-vegetation.md) (this file still only names meshes).  
> **Kit family / license / rebuild tiers:** [asset-sourcing.md](./asset-sourcing.md) · provenance rows in [asset-manifest.json](./asset-manifest.json).  
> **Audio:** [audio-world-strategy.md](./audio-world-strategy.md) (not listed here).

Runtime loads use `/models/…` under `apps/game/public/`. Manifest `id`s are `shipped-*`. Rebuild-from-scratch uses this table (Tier A). A brick needs a public mesh + manifest row + scale-table row. Live scale-table debt: edge-cap cliffs / `rock_tall*`, `fence_simpleLow`, `plant_bushLarge`. No new downloads — only assets already in the strip or manifest.

## Strip today

Live hub→fort strip (`composeStrip` → `dressChunk` → `buildStripChunk` / `hireHub` / foliage) is the **MVP blend**: `forest_steppe` (heartland kits + foliage) + `dnipro` (meander ribbon + bank bias). Same meshes for both IDs; `dnipro` only changes *where* ecology biases (river banks). `steppe` / `polissia` reuse this palette with density knobs from WORLD-GEN §7 — no unique meshes yet. Skip `carpathians` / `pontic` until shipped in `apps/game/`.

**Strip map (forced APs):** hire hub `(0, 50)`, fort yard `(0, -26)`, overlook spine `(-28, 28)` — `CONFIG.landform.aps`. Path corridor Z ∈ `[pathMinZ, pathMaxZ]`. Ground = heightfield only (no ramp / bank / gate-floor boxes).

| Call site | Roles covered |
| --- | --- |
| `villages/hireHub.ts` | `hub_building`, `hub_well`, `hub_market`, `hub_lumbermill`, `hub_farm`, `hub_yard_fence`, `hub_crop`, `hub_prop` |
| `life/fauna.ts` | `fauna_forest`, `fauna_hub` |
| `villages/fortYard.ts` → `createFortYard` | `fort_palisade`, `fort_tower`, fort yard well (reuse `hub_well`). No izbas: the legacy-house rule retires `hub_building` from villages |
| `dressing.ts` → `addPathVerge` | `path_verge`, `prop_verge` (+ wagon) |
| `foliage.ts` → `addGrassClumps` / `addNatureKitProps` | `grass`, `tree`, `rock`, bank fill for `river_edge` |
| `riverWater.ts` | `river_edge` water surface (**code mesh**, no glTF) |
| `edgeCap.ts` | `edge_cap` cliffs + tall rocks on the strip rim |

## Placement rules (one line / role)

Point at WORLD-GEN masks and settlement roles; this file only names the mesh. Seat / collide stays [physics §2](../systems/physics-and-navigation-rules.md).

| Role | Rule |
| --- | --- |
| `hub_building` | Hire AP lots that touch a lane or the maidan ([settlement rules](../architecture/settlement-build-rules.md)); irregular khutir; live XYZ = `CONFIG.hub.houses`. Not L8 wild_fill. |
| `hub_well` | Hire AP center (`CONFIG.hub.well`); scenery landmark for villager leash — not an interact volume. |
| `hub_market` | Maidan kit near well (`CONFIG.hub.landmarks` kind `market`); solid. |
| `hub_lumbermill` | West-edge shed (`CONFIG.hub.landmarks` kind `lumbermill`); outside path corridor. |
| `hub_farm` | Croft beds (`CONFIG.hub.farmPlots`); solid farm_plot. |
| `hub_yard_fence` | Domestic Kenney rails (`CONFIG.hub.fences` — **empty** until croft rings return). Izba porch rails are KayKit house `BrownDark`, not this role. |
| `hub_crop` | Kenney crops (`CONFIG.hub.crops`). Live: `visible` PROP + soft candy; `dirtRow` stays dress-only. |
| `fauna_forest` | Authored mid-strip wild band (`CONFIG.fauna` spawns `band: forest`); atmosphere; no combat. |
| `fauna_hub` | Hub-yard livestock (`band: hub`); graze + short flee; no combat. |
| `hub_prop` | Maidan/porch clutter + activity props (bench/anvil/wagon); authored in `CONFIG.hub.props` / activities. |
| `fort_palisade` | Fort AP / gate yard only (`createFortYard` from `CONFIG.fort.palisade`); closed Hexagon rectangle + open gate on the road. |
| `fort_tower` | Fort yard kit (`CONFIG.fort.buildings`); keep yardClear free of trees. |
| `path_verge` | Sparse Kenney rails **along** the ±Z road (`rotY ±π/2`), only inside `vergeSettlementRadiusM` of hub/fort APs; asymmetric gaps OK; seat with `conform`. Not mid-wilderness, not inside yards. |
| `grass` | Accents on painted ground ([ground-and-vegetation.md](./ground-and-vegetation.md)); L8 wild_fill + path verge; reject `blocksPlayCorridor`; density rises with `wildness` (`distPOI`). |
| `tree` | L8 wild_fill / ridge / bank; never path corridor or combat yard clear; denser farther from settlements. |
| `rock` | Bank/flank bias + man→wild; seat with `embed` (see physics §2); keep scale near `world.rockHeight`; not path/hub/fort clear masks. |
| `river_edge` | Water = code ribbon on river mask; bank props = grass/tree/rock with `nearRiverBank` bias. Crossing = ford on the road until a bridge ships. |
| `prop_verge` | Settlement clutter only (hub edge + fort approach barrels/crates + one wagon); destructible — not yard kits, not mid-path junk. |
| `edge_cap` | Strip-rim mountain wall (`edgeCap.ts`); Kenney cliffs + tall rocks. Not play-ring scatter. |

## Palette tables

Paths are repo paths; load URL = strip `apps/game/public/` → `/…`.

### `forest_steppe` (Heartland — strip primary)

| Role | Asset path / manifest id | Notes |
| --- | --- | --- |
| `hub_building` | `apps/game/public/models/environment/house.glb` · `shipped-house` | **Retired from villages** (legacy-house rule). Still placed in code by `villages/hireHub.ts` and `villages/fortYard.ts` until the change lands. The lab's breakable house is the only house. |
| `hub_well` | `apps/game/public/models/environment/well.glb` · `shipped-well` | KayKit Builder; fort yard well reuses same mesh. |
| `hub_market` | `…/market.glb` · `shipped-market` | KayKit Builder maidan. |
| `hub_lumbermill` | `…/lumbermill.glb` · `shipped-lumbermill` | KayKit Builder west-edge workshop. |
| `hub_farm` | `…/farm_plot.glb` · `shipped-farm-plot` | KayKit Builder croft. |
| `hub_yard_fence` | `fence_planks.glb` · `shipped-fence-planks` + existing `shipped-fence-simple*` | Kenney domestic rails. |
| `hub_crop` | wheat A/B, dirt row, carrot, pumpkin, turnip, melon, corn C, leafs B · `shipped-crops-*` / `shipped-crop-*` | Kenney; `visible` PROP + soft candy (`dirtRow` dress-only). |
| `fauna_forest` | Deer / Stag / Fox / Wolf / Husky / ShibaInu · `shipped-animal-*` | Quaternius UAA; Idle/Walk/Eating/Gallop + alert/return. |
| `fauna_hub` | Cow / Horse / Alpaca / Donkey · `shipped-animal-*` | Quaternius UAA; hub croft yards only. |
| `hub_prop` | Stall / cart / bucket / farm crates / barrel apples / bench / anvil / wagon · `shipped-stall-*` etc. | Quaternius clutter + life POIs. |
| `fort_palisade` | `…/fence_wood_straight.gltf` · `shipped-fence-wood-straight` + `…/fence_wood_straight_gate.gltf` · `shipped-fence-wood-straight-gate` | KayKit Hexagon; atlas `shipped-hexagons-medieval-atlas`. |
| `fort_tower` | `apps/game/public/models/environment/watchtower.glb` · `shipped-watchtower` | KayKit Builder. |
| `path_verge` | `…/fence_simple.glb` · `shipped-fence-simple` + `…/fence_simpleLow.glb` · `shipped-fence-simple-low` | Kenney posts (not fort palisade). `fence_simpleLow` is manifested; **scale-table row still debt**. |
| `grass` | `grass.glb` / `grass_large.glb` / `grass_leafs.glb` / `plant_bush.glb` / `plant_bushLarge.glb` · `shipped-grass*` / `shipped-plant-bush*` | Kenney; amber tint in `foliage.ts`. `plant_bushLarge` is manifested; **scale-table row still debt**. |
| `tree` | `tree_*_fall.glb` · `shipped-tree-*-fall` (oak, thin, cone, fat, tall, simple, detailed) | Kenney fall set; canopy via `CONFIG.world.treeCanopy*`. |
| `rock` | `rock_smallA.glb` / `rock_smallB.glb` / `rock_largeA.glb` · `shipped-rock-*` | Kenney. |
| `river_edge` | *(water)* none — `riverWater.ts` MeshPhysical ribbon | Bank dress = grass/tree/rock rows above. No shipped bridge / dock. |
| `prop_verge` | `Barrel.gltf` · `shipped-barrel`; `Crate_Wooden.gltf` · `shipped-crate-wooden`; fence posts as `path_verge`; wagon `Prop_Wagon.gltf` · `shipped-prop-wagon` | Quaternius props + Kenney posts. |
| `edge_cap` | `cliff_large_rock.glb` / `cliff_block_rock.glb` / `cliff_half_rock.glb` / `cliff_blockSlope_rock.glb` / `cliff_top_rock.glb` · `shipped-cliff-*`; `rock_tallA/C/E/G.glb` · `shipped-rock-tall-*` | Kenney; `edgeCap.ts` authored heights (no scale-table row yet — add before a generator places them). |
| `banner` | `flag_blue.gltf` / `flag_red.gltf` · `shipped-flag-*` | Fort / capture dress. |

### `dnipro` (River Road — strip river spine)

Same rows as `forest_steppe`. Difference is placement bias only: L8 / `foliage.ts` prefer `nearRiverBank` and river-adjacent rocks/trees; water ribbon is the region’s landmark mesh substitute. No separate bank glTF.

### `steppe` (Wild Steppe — reuse)

| Role | Asset | Notes |
| --- | --- | --- |
| Kits / verge / props | Same as `forest_steppe` | No unique meshes shipped. |
| `grass` | Same Kenney grass/bush set | Primary ground cover; raise grass budget vs trees when W2 caps land. |
| `tree` | Same Kenney fall trees | Sparse — WORLD-GEN §7 tree density **low**. |
| `prop_verge` | Prefer wagon + crates when authored | Matches open-camp feel; still only shipped Quaternius paths. |
| `river_edge` | Same code water if a dry ravine/cut exists | Optional; not required for steppe chunks. |

### `polissia` (Northern Woods — reuse)

| Role | Asset | Notes |
| --- | --- | --- |
| Kits / verge / props | Same as `forest_steppe` | No unique pine/bog meshes shipped. |
| `tree` | Same Kenney fall set | Density **high** (WORLD-GEN §7); cone/tall read denser until a spruce kit ships. |
| `grass` | Same Kenney set | Keep corridor/yard rejects; fill wild_fill heavier. |
| `rock` / `river_edge` | Same rocks + code water | Bog-edge feel = bank bias + mist (atmosphere), not new props. |

## Rebuild gaps (Tier B — not in this palette)

Do not load these until a ship (copy-in + manifest + scale-table + a row here). Candidates only:

| Hole | First reserve candidates |
| --- | --- |
| Road crossing mesh | Kenney `bridge_wood*` · KayKit Builder `bridge` |
| Dock / landing | none shipped — bank clutter stays barrels / crates / wagon |
| Extra workshop | Builder `mill` / `watermill` · Hexagon blacksmith |
| Church / tavern | Hexagon `building_church` / `building_tavern` |
| Drawbridge / stone fort | Kenney Castle `bridge-draw` · `pontic` later |

Forbidden as ground: KayKit hex/square tiles, Kenney `ground_path*` / `ground_river*`, Hexagon hills as playable terrain. Full tiers: [asset-sourcing.md](./asset-sourcing.md).

## Non-goals

Full Whittaker tables · new asset research · photoreal splat stacks · audio beds · `carpathians` / `pontic` rows. Stylized ground paint lives in [ground-and-vegetation.md](./ground-and-vegetation.md). Lot **grammar** lives in settlement rules; this file still only names meshes.

## Related

- [world-gen-contract.md](../architecture/world-gen-contract.md) — height / masks / L8 ecology (where)
- [settlement-build-rules.md](../architecture/settlement-build-rules.md) — road / entry / lots / river treatment
- [ground-and-vegetation.md](./ground-and-vegetation.md) — heightfield paint and plant LOD
- [asset-manifest.json](./asset-manifest.json) — provenance for every shipped path
- [asset-sourcing.md](./asset-sourcing.md) — kit family choice (which kit) + rebuild tiers
- [open-world-regions.md](../architecture/open-world-regions.md) — region IDs + depth stack
