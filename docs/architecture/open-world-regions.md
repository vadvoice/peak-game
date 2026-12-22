# Open-world regions — depth stack + modular V0

> **Status:** World **presentation** + **depth-stack** plan for Stage 3b+; **V0 (Vista on strip)** scaffolds the live hub→fort strip in place.  
> **Refs:** [`refs/inspiration/art/world.jpeg`](../../refs/inspiration/art/world.jpeg) (far overlook + action points); vintage Ukrainian-republic map as **silhouette memory** only.  
> **Locks:** [ADR-001](../decisions/ADR-001-tech-stack.md) (three.js r187 + Rapier) · [vision](../vision.md) · [§3.4–3.5](../design/game-design.md) performance / open-world presentation · P0 scale (`CONFIG.world`, 1 unit = 1 m) · **evolve the live strip** (no separate `?zone=` scene) · **perceived curvature only** (ridge overlap + haze + sky/fog match — no planetary sphere).  
> **Landform content rules** (height / masks / AP suitability / path stamps): [world-gen-contract.md](./world-gen-contract.md). **Settlement lots / entry / river-in-village:** [settlement-build-rules.md](./settlement-build-rules.md). **Ground paint / plant LOD:** [ground-and-vegetation.md](../art/ground-and-vegetation.md). This file owns streaming + depth-stack presentation (A–F).

## 1. Problem

Peak needs an **open stylized map** that plays like the world.jpeg fantasy: a deep, far-looking valley with river, rolling hills, hamlets/forts as **action points**, and haze that softens the far edge. The player must also get a **minimap key** that *reminds* of a Ukrainian landmass (soft border, river spine, POI dots) without copying real borders, railways, or city placement.

Constraints:

- Browser desktop Chrome **~60 FPS** with party ≤10 + a busy mid-poly village chunk ([§3.4](../design/game-design.md)).
- Not a history/cartography sim; vibe over accuracy ([vision](../vision.md)).
- **Live strip today:** hand-authored **~80×160 m** hub→fort strip ([`apps/game/src/world/buildStripChunk.ts`](../../apps/game/src/world/buildStripChunk.ts)), always loaded. **P0** (scale) and **P1** (dress approach + solid props) are done. Full **W1 streaming** (multi-chunk load/unload) remains deferred; V0 proves depth on this one play chunk first.

### Gap vs `world.jpeg`

| Inspiration (`world.jpeg`) | Live strip today |
| --- | --- |
| Rolling height, river corridor, far ridge silhouettes | Heightfield + FBM/rolls + sine river carve ([`landform.ts`](../../apps/game/src/world/landform.ts)); still lacks seeded drainage / suitability (see [world-gen-contract](./world-gen-contract.md)) |
| Warm sky + haze blending into distance | Atmosphere + sun-linked fog (Stream A); tune vs art brief ongoing |
| Overlook framing / deep vista | Stream E overlook director on west ridge; combat follow remains default |
| Midground smoke / water / path life | Path + kits + river ribbon + chimney smoke; ecology masks still weak |

Closing that gap is the **depth stack (A–F)** below — modular modules with narrow APIs so parallel agents do not fight over `main.ts` / `buildStripChunk.ts`.

## 2. Spatial hierarchy

```text
WorldGraph (stylized Peak Ukraine, ~2–4 km traversable)
  └─ Region (biome palette + height rules + fog tint)
       └─ Chunk (W1 load/unload unit **80 m**; live V0 play chunk = elongated **~80×160 m** strip)
            └─ ActionPoint (village / fort / ford / camp / overlook)
```

| Layer | Role |
| --- | --- |
| **World** | Compact landmass; not geographic scale. One seed + graph of regions and action points. |
| **Region** | Biome feel: height profile, foliage/prop rules, fog tint, soft blend with neighbors. |
| **Chunk** | Streaming unit (**80 m** grid). V0: the elongated strip is **one authored play chunk** using the same `WorldContext` / `HeightSampler` APIs W1 will load later. |
| **Action point** | Player-facing landmark: hire hub, skirmish, ford, overlook — what the minimap marks. |

**Authored vs generated:** hand-place (or force-override) action points and major paths; rule-place verge/foliage and heightfield layers from a **per-region seed** per [world-gen-contract.md](./world-gen-contract.md). Village / fort kits follow [settlement-build-rules.md](./settlement-build-rules.md) (road → entry → lanes → lots). Live strip kits stay authored XYZ. Villages stay modular kits ([§3.5](../design/game-design.md)), not 1:1 maps.

**Modular composition:** `composeStrip` orchestrates layers (landform → sampler → distanceMass + `dressChunk`). Combat / hire / loot keep working; D’s `dressChunk` calls `buildStripChunk` for kits/verge/foliage and owns riverWater / chimneySmoke.

## 3. Depth stack (streams A–F)

| Stream | Technique | Module | CONFIG | Acceptance (V0+) | Non-goals |
| --- | --- | --- | --- | --- | --- |
| **A Atmosphere** | Sky + sun-linked fog / PMREM bounce + proportional clouds | `atmosphere.ts` → `createAtmosphere(scene, sun, renderer)` | `atmosphere` + `lights` (sun only) | One directional; sky IBL fill — see [lighting-and-atmosphere.md](../art/lighting-and-atmosphere.md) | Terrain meshes, props |
| **B Landform** | Heightfield mesh + Rapier + river cut; later mask paint on the same mesh | `apps/game/src/world/landform.ts` → `sampleHeight` / `buildLandformChunk` | `landform` (`noiseAmpM`≈2.8, `rollAmpM`≈2.2, overlook≈4.6 m; path flat ≈4.5 m wide only) | Multi-meter rolling relief + river cut; combat flats kept; paint per [ground-and-vegetation.md](../art/ground-and-vegetation.md) | Sky, foliage instances |
| **C Distance** | Far hill / tree proxies (no physics) | `apps/game/src/world/distanceMass.ts` → `createDistanceMass(scene, sampler, proxyRing?)` | `distanceMass` | Far ridges read under haze; no pop at play edge | Physics play ring |
| **D Midground** | Paths, kits, smoke, pinpricks, water, ambience hooks | `dressChunk(..., sampler)` → dressing / foliage / riverWater / chimneySmoke / `pinpricks` | existing `world` / hub / encounter | Strip still playable; chimney XY drives smoke + orange emissive dots | Fog/sky uniforms |
| **E Camera** | Overlook framing over follow | `apps/game/src/camera/overlookDirector.ts` → `createOverlookDirector(follow)` | `overlook` | Optional deeper framing without breaking combat cam | World geometry |
| **F Streaming** | Chunk ids, 3×3, hysteresis; V0 = 1 play + proxy ring | `apps/game/src/world/chunkCoordinator.ts` → `createChunkCoordinator` | (W1 ring tunables later) | V0 always one play chunk; API ready for W1 | Combat systems |

### Shared contracts

```text
WorldContext   { scene, physics, sun, config }
HeightSampler  { sampleHeight(x, z): number }   // V0-0 flat → y = 0
```

- **Public APIs** are the only cross-stream seams. Streams must not edit each other’s modules or invent alternate names.
- **Strip = one authored chunk** using these APIs; W1 loads more chunks through the same coordinator + landform/dress entry points.

| Stream | Owns | Public API | Must not touch |
| --- | --- | --- | --- |
| A Atmosphere | Sky + sun-linked fog + PMREM | `createAtmosphere(scene, sun, renderer) → { update, dispose }` | Terrain meshes, props |
| B Landform | Heightfield + Rapier + river | `sampleHeight(x,z)`, `buildLandformChunk(...)`, `createFlatHeightSampler` / `getStripHeightSampler` | Sky, foliage instances |
| C Distance | Far hill/tree proxies | `createDistanceMass(scene, sampler, proxyRing?)` | Physics play ring |
| D Midground | Paths, kits, smoke, water, ambience | `dressChunk(..., sampler)` + chimneySmoke / riverWater | Fog/sky uniforms |
| E Camera | Overlook framing | `createOverlookDirector(follow)` | World geometry |
| F Streaming | Chunk ids, 3×3, hysteresis | `createChunkCoordinator` (V0: single chunk + proxy ring) | Combat systems |

## 4. Region catalog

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

## 5. Auto-loading & performance

Extends [§3.4](../design/game-design.md). Chosen policy: **ring streaming** around the Hetman (full behavior = **W1**).

| Layer | Policy |
| --- | --- |
| Visual | Active **3×3** chunks around Hetman. Next ring = cheap proxies (flat ground tint + billboard tree clumps) or unloaded. **V0:** one always-loaded play chunk + proxy ring API only. |
| Physics | Colliders only in the active ring; sleep far bodies. No full-world physics. |
| AI / nav | Per-chunk nav data when exploration AI exists (Yuka hooks later). |
| Foliage | Painted heightfield first; `InstancedMesh` near cover + clumps keyed by region palette; density LOD by distance — [ground-and-vegetation.md](../art/ground-and-vegetation.md). |
| Fog / LOD | Warm Exp2 or linear fog ([art brief](../art/art-direction-brief.md)) doubles as “barely visible edges” (art + distance culling); A owns sky/fog match. |
| Lighting | One warm directional + soft fill; no many realtime lights. |
| Unload | Hysteresis buffers on enter/exit so walking chunk seams does not thrash GC (W1). |

**Budget target (unchanged):** 60 FPS desktop Chrome with 10 stylized allies + busy village chunk + fog/plants.

## 6. Minimap key

Corner parchment panel driven by the **same `WorldGraph` / action-point table** the streamer uses (one source of truth).

| Trait | Rule |
| --- | --- |
| Typography | **Arsenal SC** labels; **Monomakh** accents |
| Silhouette | Soft glowing border — Ukraine-*like* outline, distorted to fit game POIs; **not** identical political borders |
| Landmarks | Thick river stroke; icons for village, fort/gate, ford, camp; player arrow |
| Edges | Fade / haze at map margin (matches world fog) |
| Regions | Subtle biome wash; no dense real-world city/rail labels |
| Scale | Stylized; readability over cartography |

## 7. Phased implementation

| Phase | After | Deliverable |
| --- | --- | --- |
| **V0** | P0 + P1 done | **Vista on strip:** prove A–E on the elongated live strip; F = coordinator + proxy ring with **one always-loaded play chunk** until W1. Scaffold = V0-0 (stubs + `composeStrip`). |
| **W0** | P0 + P1 | Data: region / world-graph types + JSON in `@peak/game-config`; no multi-chunk streaming yet (can land alongside V0). |
| **W1** | Stage 3 / post-V0 | Chunk coordinator: 3×3 load around Hetman on 2–3 authored chunks |
| **W2** | Stage 3 | Region palettes + blend; MVP strip (`forest_steppe` + `dnipro` + steppe or Polissia) |
| **W3** | Stage 3 | Minimap key wired to graph + POIs |
| **W4** | Stage 4+ | Carpathians / Pontic; more hubs; hire flow on the open map |

Integrate **V0 before or alongside W1** — depth presentation on the current strip first; streaming expands the same APIs.

### Acceptance seeds (for when code lands)

1. Cross a region blend without a hitch or material pop.
2. Leave a chunk → its physics and full meshes unload (proxies optional) — **W1**; V0 keeps one play chunk loaded.
3. Minimap POI position matches the world action point.
4. Still ~60 FPS desktop Chrome with party-of-10 in a busy hub chunk.
5. **V0:** ridge + haze + sky/fog read closer to world.jpeg on the live strip without breaking combat/hire/loot.

## 8. Non-goals

- Real political borders, railways, or accurate city placement.
- Photoreal open-world density in browser.
- Full-world physics or loading every chunk at once.
- 100% historical geography or kit accuracy.
- Planetary / spherical terrain (perceived curvature only).
- A separate `?zone=` scene (evolve the live hub→fort strip in place).

## 9. Module map (V0 scaffold)

```text
packages/game-config/          # atmosphere, landform, distanceMass, overlook (+ world graph later)
apps/game/src/
  main.ts                      # createAtmosphere + composeStrip (not buildStripChunk directly)
  rendering/
    atmosphere.ts              # A — createAtmosphere(scene, sun)
    fog.ts                     # helper used by atmosphere (legacy applyFog)
    lights.ts
    createRenderer.ts
  camera/
    followCamera.ts
    overlookDirector.ts        # E — createOverlookDirector(follow)
  world/
    types.ts                   # WorldContext, HeightSampler, layer stubs
    composeStrip.ts            # orchestrator → DestructibleProp[]
    landform.ts                # B — HeightSampler + buildLandformChunk (sole ground truth)
    distanceMass.ts            # C — createDistanceMass
    chunkCoordinator.ts        # F — createChunkCoordinator (V0 single play chunk)
    dressChunk.ts              # D — river → strip dress → chimney smoke
    buildStripChunk.ts         # D path dress / palisade / kits / verge / foliage
    dressing.ts / foliage.ts   # D kits, settlement verge, grass/trees
    settlement.ts              # distPOI / wildness for dress + L8 density
    chimneySmoke.ts / riverWater.ts  # D pooled smoke + bed-aligned water ribbon (not tube)
    … combat/loot/hire helpers unchanged
  ui/
    minimap.ts                 # W3 parchment key from WorldGraph
```

## Related

- [world-gen-contract.md](./world-gen-contract.md) — layered height/masks/AP/path rules for location generation
- [settlement-build-rules.md](./settlement-build-rules.md) — road-first khutir lots, entry, river treatment
- [ground-and-vegetation.md](../art/ground-and-vegetation.md) — heightfield paint, plant LOD, nature-picture budget
- [region-palettes.md](../art/region-palettes.md) — region × dress role → shipped mesh (strip-backed)
- [docs/design/game-design.md](../design/game-design.md) §1.4 world flow · [docs/tech/stack-and-budgets.md](../tech/stack-and-budgets.md) §3.4–3.5 perf / presentation · §4.4 Stage 3
- [ADR-001-tech-stack.md](../decisions/ADR-001-tech-stack.md)
- [art-direction-brief.md](../art/art-direction-brief.md)
- [audio-world-strategy.md](../art/audio-world-strategy.md) — per-region ambience / music / SFX sourcing (vibe gate + API keys)
- [GDD.md](../GDD.md) feature index
