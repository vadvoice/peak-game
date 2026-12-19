# Ground and vegetation (runtime)

> **Status:** Designed (2026-12-19). Quality lock for ground paint and plant cover. Runtime paint / blade LOD **not implemented**; live strip is still an untextured ochre heightfield plus sparse Kenney clumps.  
> **Owns:** How the heightfield reads as autumn ground, how vegetation layers on that paint, and the browser budget that keeps the picture without freezes.  
> **Does not own:** Height / masks / AP / path → [WORLD-GEN-CONTRACT.md](../architecture/WORLD-GEN-CONTRACT.md); lots → [SETTLEMENT-BUILD-RULES.md](../architecture/SETTLEMENT-BUILD-RULES.md); which mesh → [region-palettes.md](./region-palettes.md); sun / fog / grade → [lighting-and-atmosphere.md](./lighting-and-atmosphere.md); seat / collide → [physics-and-navigation-rules.md](../physics-and-navigation-rules.md) §2.  
> **Art lock:** [art-direction-brief.md](./art-direction-brief.md) — warm autumn amber, tactile earth, readable silhouettes. Refs: `refs/inspiration/art/world.jpeg`, `forest-golden-hour.jpg`.  
> **Perf lock:** [§3.4](../game-design-and-tech.md) — **60 FPS** desktop Chrome, party-of-10, busy hub.

## What you see in play

| Layer | Live strip today | Target read |
| --- | --- | --- |
| Ground | Heightfield `MeshStandardMaterial` color `0x9a7a48`, roughness 0.95, **no map** (`landform.ts`) | Continuous autumn grass / earth / bank, dirt showing through |
| Path | Visual box `4.5 × 0.06 × 110` m, color `0xb89858`, **no map** (`buildStripChunk.ts`) | Worn dirt grain on the same corridor stamp |
| Tufts | Kenney `grass*` / bushes, amber tint, `slopeGrassCount` **360** + verge **176** (`foliage.ts`) | Accents on a painted carpet, not the only green |
| Trees / rocks | Kenney fall set + play rocks; man→wild | Masses and banks; yards and corridor stay clear |
| Crops | Hub rows, `visible` PROP + soft candy | Croft texture; do not replace wild cover |

Ground truth stays the heightfield. A second ground mesh, Kenney `ground_path*` / `ground_river*` tiles, or KayKit hex tiles are forbidden ([SETTLEMENT-BUILD-RULES](../architecture/SETTLEMENT-BUILD-RULES.md) Tier C).

## Why the world feels empty

`world.jpeg` is interesting to walk because the **ground itself** is a picture: grass carpet, worn path, bank reeds, tree shade. The live strip is a bald mud plane. Sparse clumps (~few hundred instances on **~80×160 m**) read as dark crumbs from the high follow cam. More of the same clumps, or more trees, will not fill that plane.

Cheap tells:

1. Follow-cam ground has no grain, no grass color, no path wear.
2. Path ribbon is a flat card sitting on the stamp.
3. Vegetation starts at tuft scale; there is no short cover between clumps.
4. Combat yards and the corridor are correctly clearer, but the flanks do not get denser.

## Beauty without freezes

The picture is layered. Cheap layers cover the whole strip. Expensive layers live near the Hetman and thin with distance. One shared material per family. No per-blade unique meshes. No photoreal splat stack.

```text
masks (WORLD-GEN L4, refreshed after path)
  → heightfield paint (macro color + one detail tile)
    → short cover near camera (instanced, LOD)
      → Kenney tufts / bushes (accents)
        → trees / rocks / banks (masses)
```

Order of work when this ships: **paint first**, then near cover, then variety. Paint alone should kill the bald-plane read.

## Ground paint

Paint the **existing** heightfield mesh (strip today: **48 × 96** cells, **49 × 97** verts). Do not add a competing terrain.

| Input | Ground read |
| --- | --- |
| Path corridor (`pathHalfWidthM` **2.25** → ~**4.5 m**) | Worn dirt; path box may stay as a thin visual, same grain |
| Hub / fort stamps | Packed earth, thinner grass |
| River banks | Darker mud + later reed bias |
| Slope / moisture / `distPOI` | Grass on flats and wild fill; drier / rockier on steep cells |
| Region profile | Same grammar; `steppe` raises grass weight, `polissia` darkens woods floor |

Rules:

1. Macro color comes from masks (vertex colors or one generated albedo). Live L4 buffers are still debt — until they land, bake from the same live tests dress already uses (`blocksPlayCorridor`, stamps, `nearRiverBank`, `wildness`).
2. Close follow-cam grain is **one** small tiling detail, world-space UV, multiplied on the macro color. `[ASSUMPTION]` **256²** stylized tile; sRGB albedo; roughness stays high (~0.9).
3. One terrain material. No 4–8 layer photoreal splat, no unique 2k maps per chunk.
4. Heightfield remains the sole collider / sampler. Paint is visual only.

## Vegetation layers

| Layer | Role | Budget rule |
| --- | --- | --- |
| Ground paint | Far and mid grass read | Always on; no instances |
| Short cover | Near-camera blades / cards | Instanced; density LOD; fade before fog edge. `[ASSUMPTION]` full inside ~**18 m**, gone by ~**40 m** |
| Kenney tufts / bushes | Silhouette accents, verge, banks | Keep current families; do not raise `slopeGrassCount` as the beauty fix |
| Trees / rocks | Masses, frames, banks | Existing `slopeTreeCount` **48** / `slopeRockCount` **20**; trunk colliders unchanged |
| Hub crops | Croft rows | Stay settlement dress |

Cover rules:

- Man→wild: thinner in hub / fort yards and on the path corridor; denser on flanks, banks, overlook.
- Grass / short cover stay **non-solid**. Soft-cut candy on saber / dash stays on registered verge instances.
- Wind: cheap vertex sway on near cover only, after paint ships. Lighting doc still owns “no wrap/wind shader this lighting pass.”
- Flowers and extra Kenney clutter stay Tier B until a ship ([asset-sourcing.md](./asset-sourcing.md)).

## Perf budget

Stay inside §3.4. Beauty that hitchs the follow cam fails.

| Rule | Lock |
| --- | --- |
| Frame | **60 FPS** desktop Chrome, party-of-10, busy hub |
| Draw | Shared materials; `InstancedMesh` per plant family |
| Terrain | One mesh, one material, one detail tile |
| LOD | Near cover drops with distance; far picture is paint + haze |
| Shadows | Ground receives; short cover may skip `castShadow` if the map gets expensive `[ASSUMPTION]` |
| Streaming later | Same paint + LOD per chunk; proxy ring stays flat tint + billboard masses ([OPEN-WORLD](../architecture/OPEN-WORLD-REGIONS.md)) |

Do not instance a full-strip lawn of unique grass meshes. Do not load photoreal foliage atlases to fake the carpet.

## Live mapping

| Piece | Live today | Debt |
| --- | --- | --- |
| Heightfield material | Flat `0x9a7a48` | Mask paint + detail tile |
| Path visual | Untextured tan box | Same dirt grain as corridor paint |
| Grass | 360 slope + 176 verge clumps, `grassHeight` **0.45** | Accents on paint; near cover LOD |
| Masks | Dress uses live tests; L4 buffers weak | Feed paint from L4 when buffers land |
| Wind | None | Near-cover vertex sway later |

## Acceptance

Checkable when paint / cover land:

1. From the follow cam, hub→fort ground reads as autumn grass and dirt, not a single ochre fill.
2. Path, hub yard, river bank, and wild flank are different ground colors; the corridor stays walk-readable.
3. Heightfield is still the only ground mesh and the only sampler.
4. Near cover is visible at the Hetman’s feet and gone before the fog edge; tufts still silhouette.
5. Combat yards and the path corridor stay clearer than wild flanks.
6. Strip still holds ~**60 FPS** desktop Chrome with party-of-10 in a busy hub.
7. No Kenney path/river tiles, no hex tiles, no second terrain mesh.

## Non-goals

- Photoreal terrain splat, 2k unique chunk maps, SpeedTree lawns.
- Kenney `ground_path*` / `ground_river*` or KayKit hex tiles as playable ground.
- Filling the bald plane by only raising clump counts.
- Busy high-frequency foliage that kills silhouette readability (art brief).
- New downloads this pass.

## Related

- [WORLD-GEN-CONTRACT.md](../architecture/WORLD-GEN-CONTRACT.md) — masks that drive paint and L8 scatter
- [SETTLEMENT-BUILD-RULES.md](../architecture/SETTLEMENT-BUILD-RULES.md) — yards, lanes, river banks
- [region-palettes.md](./region-palettes.md) — which shipped plant mesh
- [lighting-and-atmosphere.md](./lighting-and-atmosphere.md) — sun, haze, grade
- [game-design-and-tech.md](../game-design-and-tech.md) §3.4–3.5 — perf + presentation
- [OPEN-WORLD-REGIONS.md](../architecture/OPEN-WORLD-REGIONS.md) — chunk LOD / proxy ring
