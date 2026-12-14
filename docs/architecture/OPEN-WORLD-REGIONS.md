# Open-world regions — recommendation

> **Status:** Recommendation for Stage 3b+ (2026-12-12). P4 Stage 3a ships an always-loaded ~80×160 hub→fort strip; **no runtime streaming yet**.  
> **Refs:** [`refs/inspiration/art/world.jpeg`](../../refs/inspiration/art/world.jpeg) (far overlook + action points); vintage Ukrainian-republic map as **silhouette memory** only.  
> **Locks:** [ADR-001](../decisions/ADR-001-tech-stack.md) (three.js r187 + Rapier) · [vision](../vision.md) · [§3.4–3.5](../game-design-and-tech.md) performance / open-world presentation · P0 scale (`CONFIG.world`, 1 unit = 1 m).

## 1. Problem

Peak needs an **open stylized map** that plays like the world.jpeg fantasy: a deep, far-looking valley with river, rolling hills, hamlets/forts as **action points**, and haze that softens the far edge. The player must also get a **minimap key** that *reminds* of a Ukrainian landmass (soft border, river spine, POI dots) without copying real borders, railways, or city placement.

Constraints:

- Browser desktop Chrome **~60 FPS** with party ≤10 + a busy mid-poly village chunk ([§3.4](../game-design-and-tech.md)).
- Not a history/cartography sim; vibe over accuracy ([vision](../vision.md)).
- Today: one hand-authored **80×80 m** greybox ([`apps/game/src/world/buildTestChunk.ts`](../../apps/game/src/world/buildTestChunk.ts)). Stage 3 already names “village hubs + chunked open-map traversal” ([§4.4](../game-design-and-tech.md)).

This note recommends how to **author regions**, **auto-load chunks**, and **drive the minimap** from one world graph — for a later implementation plan, not for shipping code in this pass.

## 2. Spatial hierarchy

```text
WorldGraph (stylized Peak Ukraine, ~2–4 km traversable)
  └─ Region (biome palette + height rules + fog tint)
       └─ Chunk (80×80 m load/unload unit)
            └─ ActionPoint (village / fort / ford / camp / overlook)
```

| Layer | Role |
| --- | --- |
| **World** | Compact landmass; not geographic scale. One seed + graph of regions and action points. |
| **Region** | Biome feel: height profile, foliage/prop rules, fog tint, soft blend with neighbors. |
| **Chunk** | Streaming unit. Keep **80 m** to match the current test strip. |
| **Action point** | Player-facing landmark: hire hub, skirmish, ford, overlook — what the minimap marks. |

**Authored vs generated:** hand-place action points and major paths; rule-place verge/foliage and heightfield noise from a **per-region seed**. Villages stay modular kits ([§3.5](../game-design-and-tech.md)), not 1:1 maps.

## 3. Region catalog

Drawn from Ukraine’s natural zones (Polissia → forest-steppe → steppe, plus Carpathians and coastal belt). Game names and readable traits only — interesting geography, not a textbook.

| ID | Game name | Player-facing feel | Key props / foliage |
| --- | --- | --- | --- |
| `polissia` | Northern Woods | Pine/oak, bog edges, low mist | Denser trees, fewer villages |
| `forest_steppe` | Heartland | Rolling hills, oak clearings, izba clusters — **matches world.jpeg** | Villages + dirt roads |
| `steppe` | Wild Steppe | Open grass, ravines, Sich camps | Grass masses, sparse trees, wagons |
| `dnipro` | River Road | Meander corridor linking hubs | Fords/bridges, banks, smoke landmarks |
| `carpathians` | Western Heights | Steep slopes, spruce, overlooks | Height variance, rock outcrops |
| `pontic` | Sea Wind *(later)* | Flat coast, salt air, low scrub | Optional south silhouette edge |

**Stage 3 MVP strip:** `forest_steppe` + `dnipro` + one of `steppe` | `polissia` (three biomes, one river spine). Ship `carpathians` / `pontic` later for silhouette depth.

**Blend bands:** ~20–40 m soft mixes between adjacent regions so borders never pop materials or density in one frame.

## 4. Auto-loading & performance

Extends [§3.4](../game-design-and-tech.md). Chosen policy: **ring streaming** around the Hetman.

| Layer | Policy |
| --- | --- |
| Visual | Active **3×3** chunks around Hetman. Next ring = cheap proxies (flat ground tint + billboard tree clumps) or unloaded. |
| Physics | Colliders only in the active ring; sleep far bodies. No full-world physics. |
| AI / nav | Per-chunk nav data when exploration AI exists (Yuka hooks later). |
| Foliage | `InstancedMesh` pools keyed by region palette; density LOD by distance. |
| Fog / LOD | Warm Exp2 or linear fog ([art brief](../art/art-direction-brief.md)) doubles as “barely visible edges” (art + distance culling). |
| Lighting | One warm directional + soft fill; no many realtime lights. |
| Unload | Hysteresis buffers on enter/exit so walking chunk seams does not thrash GC. |

**Budget target (unchanged):** 60 FPS desktop Chrome with 10 stylized allies + busy village chunk + fog/plants.

## 5. Minimap key

Corner parchment panel driven by the **same `WorldGraph` / action-point table** the streamer uses (one source of truth).

| Trait | Rule |
| --- | --- |
| Typography | **Arsenal SC** labels; **Monomakh** accents |
| Silhouette | Soft glowing border — Ukraine-*like* outline, distorted to fit game POIs; **not** identical political borders |
| Landmarks | Thick river stroke; icons for village, fort/gate, ford, camp; player arrow |
| Edges | Fade / haze at map margin (matches world fog) |
| Regions | Subtle biome wash; no dense real-world city/rail labels |
| Scale | Stylized; readability over cartography |

## 6. Phased implementation (later coding)

Do not expand beyond the single test chunk until **P0** (scale) and **P1** (dress approach) are done.

| Phase | After | Deliverable |
| --- | --- | --- |
| **W0** | P0 + P1 | Data: region / world-graph types + JSON in `@peak/game-config`; no streaming yet |
| **W1** | Stage 3 start | Chunk coordinator: 3×3 load around Hetman on 2–3 authored chunks |
| **W2** | Stage 3 | Region palettes + blend; MVP strip (`forest_steppe` + `dnipro` + steppe or Polissia) |
| **W3** | Stage 3 | Minimap key wired to graph + POIs |
| **W4** | Stage 4+ | Carpathians / Pontic; more hubs; hire flow on the open map |

### Acceptance seeds (for when code lands)

1. Cross a region blend without a hitch or material pop.
2. Leave a chunk → its physics and full meshes unload (proxies optional).
3. Minimap POI position matches the world action point.
4. Still ~60 FPS desktop Chrome with party-of-10 in a busy hub chunk.

## 7. Non-goals

- Real political borders, railways, or accurate city placement.
- Photoreal open-world density in browser.
- Full-world physics or loading every chunk at once.
- 100% historical geography or kit accuracy.

## 8. Suggested module map (when implementing)

```text
packages/game-config/     # regions.json / world graph types + tunables
apps/game/src/
  world/
    chunkCoordinator.ts   # 3×3 ring + hysteresis
    regionPalettes.ts     # biome materials / foliage rules
    buildChunk.ts         # evolves from buildTestChunk.ts
  ui/
    minimap.ts            # parchment key from WorldGraph
```

## Related

- [game-design-and-tech.md](../game-design-and-tech.md) §1.4 world flow · §3.4–3.5 perf / presentation · §4.4 Stage 3
- [ADR-001-tech-stack.md](../decisions/ADR-001-tech-stack.md)
- [art-direction-brief.md](../art/art-direction-brief.md)
- [audio-world-strategy.md](../art/audio-world-strategy.md) — per-region ambience / music / SFX sourcing (vibe gate + API keys)
- [GDD.md](../GDD.md) feature index
