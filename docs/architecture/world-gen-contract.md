# World generation contract

> **Status:** Designed — rules for later location generators; **not implemented** as `generateChunk` yet.  
> **Owns:** How height, masks, action points (APs), and paths are **decided** (layered fields + playability stamps).  
> **Does not own:** Settlement lots / entry / river-in-village dress → [settlement-build-rules.md](./settlement-build-rules.md); streaming / depth stack A–F → [open-world-regions.md](./open-world-regions.md); ground paint / plant LOD → [ground-and-vegetation.md](../art/ground-and-vegetation.md); browser presentation look → [§3.5](../design/game-design.md); art mood → [art-direction-brief.md](../art/art-direction-brief.md); seat / collide → [physics-and-navigation-rules.md](../systems/physics-and-navigation-rules.md) §2.  
> **Runtime sink (locked):** bake → THREE height mesh + Rapier `HeightfieldCollider` + bilinear `HeightSampler` ([`apps/game/src/world/landform.ts`](../../apps/game/src/world/landform.ts)). One authoritative height. P0 scale: **1 unit = 1 m**. Live play chunk: **~80×160 m**.

## 1. Purpose

Peak needs a **generative organic world** that still serves the Hetman loop (hire → path → fort skirmish → overlook) inside a compact ~2–4 km stylized map. This doc is the **contract** an implementer uses to write:

```text
generateChunk(seed, regionId, overrides?) → { heights, masks, aps, paths, dressHints }
```

without inventing layer order or playability rules. The live hub→fort strip is treated as **one seeded instance + forced AP overrides** that must satisfy the same contract.

Industry stance (indie-scaled): **gameplay constraints first**, then layered dependent fields, then validate the seed. Noise fills variety that constraints leave free — not the other way around.

## 2. Ownership

| Concern | Doc / module |
| --- | --- |
| Chunk load/unload, proxy ring, Streams A–F APIs | [open-world-regions.md](./open-world-regions.md) |
| Height / masks / AP placement / path / ecology hints | **This contract** |
| Road-first lots, entry, lanes, river-in-settlement | [settlement-build-rules.md](./settlement-build-rules.md) |
| Fog, sky, distance proxies, overlook camera framing | Streams A / C / E (presentation) |
| Kit scale, meters | `CONFIG.world`, `scale-table.json` |
| Which shipped mesh | [region-palettes.md](../art/region-palettes.md) |
| Ground paint, plant LOD, nature-picture budget | [ground-and-vegetation.md](../art/ground-and-vegetation.md) |

## 3. Game needs → space types

Derived from [vision](../vision.md) and the live strip loop (party ≤10, hire hub, fort gate, choke Follow, overlook).

| Space type | Hard requirements |
| --- | --- |
| `hire_hub` | Flat pad; kit clearance; on/near path; prefer water access |
| `fort_yard` | Flat combat pad; gate approach; party-of-10 readable |
| `path_corridor` | Playable width ≈ `CONFIG.landform.pathHalfWidthM` × 2 (~4.5 m); slope within KCC comfort; connects required APs |
| `choke` | Lateral narrow for Follow compress; optional gate |
| `overlook` | Local height max; sample LOS toward a landmark AP (fort / tower) |
| `ford` | Continuous drainage channel; bed below banks; crossable stamp |
| `wild_fill` | Organic relief + ecology; **no** interesting unreachable POIs past play / proxy ring |

Region IDs (`forest_steppe`, `dnipro`, `steppe`, `polissia`, `carpathians`, `pontic`) are **numeric profiles** (§7), not lore essays.

## 4. Invariants

1. **Determinism** — same `(worldSeed, regionId, chunkId, overrides)` → same outputs on every machine.
2. **One height authority** — all feet, water, physics, and proxies sample the baked grid (or bilinear sampler from it). No second competing ground mesh as truth.
3. **Nature before play stamps** — drainage and organic height run **before** hub / fort / path / ford stamps. Settlement dress **reads** the finished road; it does not invent a second road ([settlement-build-rules](./settlement-build-rules.md)).
4. **Layer dependency** — layer *N* reads only earlier layers; never rewrite an earlier field except L7 stamps on height.
5. **Props on sampler** — dressing / foliage / kits seat the **base** on `sampleHeight`. Seat modes, rock `embed`, and collider bounds: [physics §2](../systems/physics-and-navigation-rules.md) · [prop-seating.mdc](../../.cursor/rules/prop-seating.mdc). Grass clumps and distance proxies stay non-solid.
6. **Scale** — `CONFIG.world.metersPerUnit === 1`.
7. **Border honesty** — proxy ring may show ridges/trees; it must not advertise fake quest POIs the player cannot reach.
8. **Hybrid control** — forced AP overrides always win placement; generator fills land/river/path/ecology between them.
9. **Hits never write to the ground** — combat (strikes, stomps, hits, knockdowns) does not change the height grid, ground paint or paths. Dust and sparks are visual puffs only.

## 5. Hard vs soft constraints

| Kind | Rule | On failure |
| --- | --- | --- |
| **Hard** | Required APs connected by path corridor | Reject seed or widen corridor / re-route (log failing layer) |
| **Hard** | Hub + fort yard max slope after stamps ≤ playable threshold (§8) | Reject or enlarge stamp |
| **Hard** | River channel continuous through chunk; bed below banks | Reject / re-carve |
| **Hard** | Path corridor width ≥ ~4.5 m on play route | Reject / re-stamp |
| **Hard** | Party combat yards clear of tree instances / blocking kits | Clear mask in yard |
| **Hard** | Instance / draw budgets stay within §3.4 spirit (busy village + party-10 @ ~60 FPS) | Cap scatter |
| **Soft** | Tree clustering, knoll beauty, overlook drama | Weight / density; do not reject solely for aesthetics |
| **Soft** | Exact river meander shape | Prefer flow-accumulation; visual polish secondary |
| **Soft** | Landmark composition (painterly frame) | Prefer when overlook AP exists; Stream E can refine camera |

## 6. Layer pipeline

```text
overrides + game needs
  → L0 seed + region profile
    → L1 macro fields (ridge, roll, ruggedness)
      → L2 height detail (eroded fBm)
        → L3 drainage (flow, accumulation, river carve)
          → L4 derived masks (slope, moisture, distPath*, distPOI*)
            → L5 suitability → place or validate APs
              → L6 path graph + corridor mask
                → L7 play stamps (flatten last)
                  → settlement dress (entry → lanes → lots → river treatment)
                    → L8 ecology scatter hints
                      → bake heights + masks (+ ground paint inputs) → HeightSampler
                        → validate hard checks
```

Settlement dress runs **after** the road and stamps exist. Grammar: [settlement-build-rules.md](./settlement-build-rules.md).

`distPath` / `distPOI` in L4 use **provisional** path/AP positions from overrides or a coarse prior; after L5–L6, masks that depend on final APs/paths are **refreshed once** before L8 (still no rewrite of L1–L3).

### L0 — Seed and region profile

| | |
| --- | --- |
| **In** | `worldSeed`, `regionId`, optional `chunkId`, AP `overrides[]` |
| **Out** | Profile knobs (§7); RNG streams derived from seed |
| **Peak** | W0 world-graph later; today = strip as one chunk + hard-coded overrides that mirror current hub/fort/overlook |

### L1 — Macro fields

| | |
| --- | --- |
| **In** | L0 |
| **Out** | `ridge(x,z)`, `roll(x,z)`, `ruggedness(x,z)` ∈ roughly [0,1] or signed rolls in meters |
| **Peak** | Named fields replace ad-hoc overlook Gaussians + sine rolls as the *contract*; amplitudes from profile / `CONFIG.landform` |

### L2 — Height detail

| | |
| --- | --- |
| **In** | L1 |
| **Out** | `height0` before river carve |
| **Rule** | `height0 = macroRoll + ridgeContribution + detailFbm` where detail uses **slope-damped (“eroded”) fBm** (octave amplitude reduced where local slope is already high) — pure TS, no new engine |
| **Peak** | Keep value-noise FBM family already in `landform.ts`; do not add a terrain npm dep unless value-noise fails acceptance |

### L3 — Drainage (bounded map)

| | |
| --- | --- |
| **In** | `height0` grid |
| **Out** | flow direction, accumulation, `riverMask`, carved `height1` |
| **Rule** | Steepest-descent (or D8) + flow accumulation on the chunk/strip grid; carve cells above an accumulation threshold; bed depth from profile / `riverDepthM` |
| **Peak** | Compact world → **bounded hydrology**, not infinite-world “river noise.” Dual-sine meander in current code is **interim debt**, not the long-term rule |

### L4 — Derived masks

| | |
| --- | --- |
| **In** | `height1`, river mask, provisional APs/path |
| **Out** | `slope`, `moisture` (↑ near fresh water), `distPath`, `distPOI` |
| **Peak** | Enough for suitability + ecology; no full climate simulation |

### L5 — Suitability and APs

| | |
| --- | --- |
| **In** | L4 masks + overrides |
| **Out** | Final `aps[]` with types + reason tags (`water` \| `road` \| `ridge` \| `resource`) |
| **Rule** | Forced overrides win (still **validated** against hard slope/water rules). Else pick local maxima of suitability with **min spacing**. Every AP must carry ≥1 reason tag |

### L6 — Path graph

| | |
| --- | --- |
| **In** | Final APs, slope, river mask |
| **Out** | Path polylines + `corridorMask` |
| **Rule** | Connect required APs; path cost favors gentle slope, avoids deep channel / cliffs; deliberate ford where crossing is required |

### L7 — Play stamps (last height write)

| | |
| --- | --- |
| **In** | `height1`, corridor + AP footprints |
| **Out** | Final `height` grid |
| **Rule** | Flatten hub / fort / path / ford **after** nature. Feather edges (`pathFeatherM`). Combat flats near playable Y — do not stamp the entire chunk flat |

### L8 — Ecology hints

| | |
| --- | --- |
| **In** | Final height + masks + APs |
| **Out** | `dressHints`: grass / tree / rock density fields or count caps |
| **Rule** | Rule-place grass; sparse trees/rocks. **Kits are not L8** — lots live in [settlement-build-rules](./settlement-build-rules.md) after the path exists. Density rises with wildness (`distPOI`) and falls in corridors/yards (man→wild gradient). Respect `CONFIG.landform.slopeGrassCount` / `slopeTreeCount` / `slopeRockCount` as strip-scale budgets until per-region caps land in config. Ground **paint** and near-cover LOD live in [ground-and-vegetation.md](../art/ground-and-vegetation.md) — L8 scatter is not the carpet. |

### Bake

Sample final height onto `cellsX` × `cellsZ` (strip today: **48 × 96** on ~80×160 m ≈ 1.67 m/cell). Publish `HeightSampler`; build Rapier heightfield from the **same** `Float32Array`. Attach mask buffers for dress/debug as needed. Ground paint consumes those masks on the **same** mesh ([ground-and-vegetation.md](../art/ground-and-vegetation.md)); it does not add a second terrain.

### Validate

Run §9 checks; on hard fail, record **seed + failing layer** (do not silent-reroll without a log).

## 7. Region profiles

Starting knobs `[ASSUMPTION]` — tune in `@peak/game-config` when W0/W2 land. Relative to strip defaults in `CONFIG.landform` (`noiseAmpM` 2.8, `rollAmpM` 2.2, `riverDepthM` 2.0).

| Region ID | Height amp | Ruggedness | River weight | Tree density | Notes |
| --- | --- | --- | --- | --- | --- |
| `forest_steppe` | 1.0× | mid | mid | mid | MVP heartland / `world.jpeg` |
| `dnipro` | 0.9× | low–mid | **high** | mid banks | River spine; fords |
| `steppe` | 0.85× | mid ravines | low | **low** | Open grass, wagons |
| `polissia` | 0.9× | low | mid bog | **high** | Dense woods, mist |
| `carpathians` | **1.4×** | **high** | mid | high spruce | Overlooks, steeper |
| `pontic` | 0.7× | low | coastal later | low scrub | Silhouette edge later |

Blend bands between adjacent regions: ~20–40 m (OPEN-WORLD) so materials/density never pop in one frame.

## 8. Suitability formulas

Scores ∈ [0, 1] after clamp. Thresholds `[ASSUMPTION]` — first numbers for implementation.

**Shared helpers**

- `flat = 1 - saturate(slope / slopeRef)` with `slopeRef ≈ 0.35` (rise/run)
- `nearWater = saturate(1 - distWater / 25)` (meters)
- `notFlood = 1` if accumulation below ford threshold else `0` (hubs/forts avoid channel bed)
- Yard max slope after L7: **≤ 0.08** rise/run inside stamp core; path cells favor slope compatible with `CONFIG.physics.autostepMaxHeight` (**0.85 m**) over cell size

| AP type | Score (sketch) | Min spacing |
| --- | --- | --- |
| `hire_hub` | `0.45*flat + 0.25*nearWater + 0.20*nearPathPrior + 0.10*notFlood` | ≥ 60 m from other hubs |
| `fort_yard` | `0.50*flat + 0.20*approachFlat + 0.20*notFlood + 0.10*ridgeOwnability` | ≥ 80 m from hub |
| `overlook` | `0.55*localMaxHeight + 0.25*losToLandmark + 0.20*(1-nearPath)` | ≥ 40 m |
| `ford` | `0.50*onRiverMask + 0.30*lowBankSlope + 0.20*pathNeed` | as path requires |

Forced overrides: skip competition, still fail validation if yard slope or water rules break.

## 9. Acceptance / seed validation

Checkable seeds for generators and playtests:

1. All **required** APs reachable via corridor mask (4-connected / path graph).
2. Hub and fort stamp cores: max slope ≤ §8 yard threshold.
3. River: one continuous channel (or documented distributary) across the play span; no dry “dead end into a cliff” without a lake/sink rule.
4. Path corridor width ≥ ~4.5 m on the hire→fort route.
5. Overlook (if present): ≥1 path sample has clear height LOS toward fort landmark.
6. No tree/kit instances inside combat yard clear masks.
7. Dress budgets ≤ configured caps; strip still targets ~60 FPS desktop Chrome with party-of-10 (§3.4).
8. Outside stamps, relief reads multi-meter (order of `noiseAmpM` + `rollAmpM`), not a flat plate.

## 10. Mapping to current code

| Contract piece | Live strip today | Debt |
| --- | --- | --- |
| L1–L2 height | `authorHeight` rolls → fBm + knolls + overlook (`CONFIG.landform.aps.overlook`) | Fields not named/seeded per region; knoll XYZ still in `landform.ts` |
| L3 river | Dual-sine `riverCarve` + `riverWater` ribbon | Not flow-accumulation; replace under this contract |
| L5 APs | Forced overrides in `CONFIG.landform.aps` (hub / fort / overlook) | Add slope/water validation |
| L6 path | Authored corridor stamp `pathMinZ`…`pathMaxZ` (~4.5 m play width) | Not graph-routed between APs |
| L7 stamps | `stampCorridor` / `stampFlat` after carve from `aps` + stamp radii | **Order already correct** — keep |
| Settlement lots | Authored `CONFIG.hub.*` + `CONFIG.fort` kits in `hireHub.ts` / `fortYard.ts` | Seed lots on lanes / maidan per settlement rules |
| L8 ecology | `foliage.ts` + `settlement.ts` `distPOI` / `wildness`; verge fences settlement-scoped in `dressing.ts` | Full L4 mask buffers still debt; moisture weak; strip dress already uses live `distPOI` |
| Bake | Shared grid → mesh + Rapier + `HeightSampler` | **Keep as sink** — no ramp/bank/gate-floor ground boxes |
| Seed / L0 | None | Add with W0 / generator |

Target API shape (future):

```text
generateChunk(input) → {
  heights: Float32Array,  // (cellsX+1)*(cellsZ+1)
  masks: { slope, moisture, river, corridor, yardClear, ... },
  aps: ActionPoint[],
  paths: PathPoly[],
  dressHints: { grass, tree, rock, ... }
}
→ buildLandformChunk / settlement dress / dressChunk consume outputs
```

## 10b. Generated map cover (rules)

Applies to generated mission maps (`mission/build/terrain.ts`, `dressGeneratedCover`). The strip keeps its fixed counts and hand lists.

- Densities are per m² of map in `CONFIG.generatedCover`; counts are density × area. Wild ground takes more plants; settlements thin them by acceptance (`world/generatedCover.ts`).
- No tree or rock on the road (road edge plus `treeRoadClearM`), in a settlement's clear radius, or in a stamp footprint. No grass on the road. The river channel is clear of all cover.
- Trees and rocks keep the river bank band; grass stays non-solid.
- Road verge fences and clutter (`planVerge`, `addGeneratedVerge`) sit by settlements, in a band just beyond the road feather. Never on the road or in the river channel. Pieces are static.
- The far ring (`world/farRing.ts`, shared with the standalone world) sits past the map's corners, so it reads as horizon and never inside the play area.
- Every plant position is finite. The cover check (`scripts/check-generated-terrain.mjs`) fails a grid cell that has no plant within the check's bare radius, unless the cell is on the road or just outside a yard.

## 10c. Generated kit structures (rules)

Applies to castle rings and other kit structures placed by a generator.

- Place by library id through `placeObject`, with the placement's `rotY`; never by model URL. Ring units start non-breakable; breakable variants are separate library entries.
- Size from footprints (native size × scale-table `runtimeScale`), not from points. Keep at least `CONFIG` clearance between objects and from the ground edge.
- One ring uses one kit family. Corners are towers, never wall pieces. A tower span is filled whole: the centre distance minus one tower footprint, in whole wall-piece footprints. The gate takes the middle slot of its side.
- Every wall faces outward from the structure's centre. The local front is −x: a piece with `rotY` 0 faces −x, and `rotY = atan2(dz, −dx)` for outward `(dx, dz)`. The gate follows the same rule as the walls on its side.
- A gate uses the `doorway` collider, so its passage stays open. The passage must clear the widest body in the game (its capsule radius, from `CONFIG`) with clearance; check it on the real model, not by eye.
- Nothing is placed in the cannon lane or outside the ground margin.
- Centres come from free ground (search with clearance), not a fixed grid. Orientation is set when each piece is placed, never fixed afterwards.
- Every castle is a ring plus its citadel, and the citadel sits at the ring centre (the centre of its corner towers). A ring without its citadel is not a castle.

## 10d. Generated citadel units (rules)

Applies to a citadel unit: a citadel (keep), or any walled structure of block pieces that a generator places as one unit. Placement of the unit follows §10c above.

- **One recipe builds the unit.** The unit's geometry, its block pieces and its support graph come from one generator script (`apps/game/scripts/blender-peak-chunk-castle-tower.py`). Nothing is hand-placed or hand-edited in the model or the JSON. A change to the castle is a change to the recipe, then regenerated outputs.
- **Outputs move together.** The generator writes the model (`.gltf` + `.bin`) and the support graph (`citadel.support.json`) in the same run. Every graph piece id exists as a node in the model, ids are unique, and each piece has an explicit collider box in glTF space.
- **Support links come from the generator.** Each piece lists what it rests on (`restsOn`, `minSupports`), and a piece rests only on pieces earlier in the generator's fixed order, so the graph is acyclic. Side bonds are written as links, not inferred at runtime. The load rule itself does not change for castles.
- **Walls, floors and openings.** Walls are split into pieces no longer than the generator's segment length. Windows and doors are cut from wall pieces. A flight's wall side has no window. Floor panels leave holes where a flight passes.
- **Stairs are wall-mounted ramps.** Each storey has one flight per wall pair. A flight is as wide as its generator constant, flush against the wall it runs along, and its treads are thin slabs one riser thick, so the space below stays open. Each tread carries a sloped `hull` in the support graph; neighbouring treads form one ramp for physics. The visible steps are unchanged.
- **Stairs clear the widest body.** A flight's width and its foot and headroom clearance must let the widest body in the game (its capsule radius, from `CONFIG`) climb, checked by the walk check on the real model, not by eye. The tread heights are fixed by the recipe, so a riser change re-runs the walk check.
- **Break behaviour is per piece.** Each graph piece is a breakable with its own HP row from the scale table. Breaking a piece removes its collider and its support links; reset rebuilds the same collider the piece was created with.
- **Textures are shared.** A citadel reuses shipped destruction-kit textures by path; it does not copy them into its own folder.
- **Proof.** A unit is accepted only when these pass: `check-support-graph` (graph shape), `check-batch-d` (the lab landmark, headless break and reset), and `check-castle-walk` (hero, ally and enemy climb to the deck at real speeds). A change to the recipe re-runs all three.

## 10e. Castle yard (rules)

Applies to the furnished ground around a castle ring (the lab's castle now; a generator later).

- **Zones by role.** Market and stable by the front gate, stores at the back, the lord's table in the keep's courtyard. Each zone's contents come from one data list, not placed by hand in the scene.
- **The gate lane stays clear.** From the citadel door out past the front gate, nothing stands in the lane's width.
- **Walls close the ring.** A side's pieces butt end to end and run exactly from one tower edge to the other, so no gap is left at a tower or between pieces (`placeLabCastle.test`, the gapless check).
- **Pieces clear the walls.** No yard piece overlaps a ring wall, gate, tower or the citadel, and no two yard pieces overlap (the yard test checks this with conservative per-kind radii).
- **Breakables keep their index.** Yard entries append to the end of each scene list, so earlier breakable ids stay put.

## 10f. Village life (rules)

Applies to a village's people: its villagers, their job loops, their routes and their panic. Data lives in one plan; the brain is shared.

- **Jobs, not scripts.** A villager's job is a named loop of post kinds (`BRAIN_NPC.villager.professions`). The brain runs the loop; the plan says where the posts are. A job whose posts are missing fails at spawn, not silently.
- **Every job has its posts.** Each post kind a job uses exists in the village plan, and each villager starts from a home post of its own.
- **Lanes are built, not drawn.** Walkable lanes come from one grid over the village box, kept clear of solids by the lane clearance (`LAB_VILLAGE.laneClearM` for the castle village). Fields and the moat are blocked. A post and its straight leg to the lanes stay clear of solids. No route crosses the moat.
- **Routes are graph routes.** A villager walks the lane route to its post; with no lanes it walks straight (the strip hub). A goal that the lanes do not connect keeps the straight walk.
- **Walks use the enemy's routine.** A walk that stops moving is side-slid round the obstacle by the enemy's stuck watch, then given up. A walk that stops getting closer to its waypoint is given up too, even while sliding. Travel timeouts grow with route length.
- **Notice before reacting.** A threat in reach is first noticed: the villager turns to it and holds still for the enemy's alert linger, and only then scares. A threat that leaves during the beat is not reacted to.
- **Scares pick one act.** A scare picks the next act in a fixed cycle over the villager's scare count, so a crowd shows all acts at once. A village without hide spots or homes keeps the plain flee.
- **Panic stays in the village.** A screamer's zigzag stays in the village box; a hider or home-runner runs to a free post and holds it until the threat is clear, then frees it.

Code: `packages/sim/src/brain/npc/lanes.ts` (lanes, route), `villager.ts` (loops, panic), `packages/game-config/src/BrainNpcConfig.ts` (`BRAIN_NPC.villager`), `packages/scenarios/src/castleSite/village.ts` (plan data), `apps/game/src/lab/villageLanes.ts` (lane build), tests `villageLanes.test.ts` and `villageLife.test.ts`.

## 11. Non-goals

- REDengine / ZBrush / SpeedTree as Peak toolchain.
- Oxenfurt-style city BSP metrics as terrain generation rules.
- Second height source of truth (e.g. Blender mesh fighting the heightfield).
- Photoreal terrain splat AAA density in browser. Stylized mask paint on the heightfield is in scope — [ground-and-vegetation.md](../art/ground-and-vegetation.md).
- Infinite voxel / No Man’s Sky-scale streaming math.
- Full Whittaker 20-biome tables, Zipf megacities, H3 population models.
- Runtime village generator this milestone (lot **rules** live in [settlement-build-rules.md](./settlement-build-rules.md); live kits stay authored).

Hand-touched AAA quality remains a **bar** (“every play cell intentional via stamps + validation”), not a mandate to sculpt offline.

## 12. References (industry patterns)

| Pattern | Use in Peak |
| --- | --- |
| Gameplay constraints before noise ([Amit Patel — polygonal map generation](http://www-cs-students.stanford.edu/~amitp/game-programming/polygon-map-generation/)) | Space types + hard AP/path rules |
| Multi-noise / layered fields (Minecraft 1.18-style climate fields; see also layered three.js worldgen writeups) | L1 fields → L2 height → masks; Peak-scaled, few biomes |
| Slope-damped / “eroded” fBm (Iñigo Quílez; analytic-derivative terrain talks) | L2 detail without full hydraulic sim |
| Bounded flow-accumulation rivers | L3 on 80 m grids / strip |
| Habitability + spacing for settlements | L5 suitability |
| Hard vs soft PCG constraints ([Game AI Pro 2 ch.40 overview](https://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter40_Procedural_Content_Generation_An_Overview.pdf)) | §5 |
| Validate topology; log failing layer | §9 |

## Related

- [settlement-build-rules.md](./settlement-build-rules.md) — road-first khutir lots, entry, river treatment, seed rebuild
- [procedural-missions.md](./procedural-missions.md) — mission templates, POI composition and mission checks built on this contract (draft)
- [open-world-regions.md](./open-world-regions.md) — depth stack, streaming, region catalog names
- [region-palettes.md](../art/region-palettes.md) — region × dress role → shipped mesh (which asset)
- [ground-and-vegetation.md](../art/ground-and-vegetation.md) — heightfield paint, plant LOD, nature-picture budget
- [physics-and-navigation-rules.md](../systems/physics-and-navigation-rules.md) §2 — seat / collide
- [docs/tech/stack-and-budgets.md](../tech/stack-and-budgets.md) §3.4–3.5 — perf + presentation
- [ADR-001-tech-stack.md](../decisions/ADR-001-tech-stack.md) — three.js r187 + Rapier
- [vision.md](../vision.md) — fantasy + loop
