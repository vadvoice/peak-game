# Lighting and atmosphere (runtime)

> **Status:** Shipped on the V0 hub→fort strip (2026-12-17); look-core color + god-light redo 2026-12-21 (muted green remint + soft beams restored).  
> **Art lock:** [art-direction-brief.md](./art-direction-brief.md) — warm autumn amber, warm-rimmed haze, orange pinpricks; **secondary muted forest green** must stay readable. Ground albedo stays readable under this sun — [ground-and-vegetation.md](./ground-and-vegetation.md).  
> **Refs:** `refs/inspiration/art/forest-golden-hour.jpg`, `world.jpeg`.

## What you see in play

| Effect | Where | Not a second “light” |
| --- | --- | --- |
| Golden-hour sun + shadows | Whole strip | Sole realtime `DirectionalLight` |
| Sky gradient + soft clouds | Dome follows camera | Sky.js shader |
| Soft sun corona | Billboard on sun dir | Additive radial sprite (`atmosphere`) |
| Warm bounce in shaded faces | PBR on kits / characters | `scene.environment` (Sky PMREM bake) |
| Amber haze depth | Valley → ridge | `FogExp2` + mild sun-linked tint |
| Warm-dark shadows, soft highlights | Full frame | Split-tone `ShaderPass` before bloom |
| Warm character rim | Hetman / allies / hostiles | Static Fresnel on `MeshStandardMaterial` (`warmRim`) |
| Orange chimney glow | Fort roofs; hub izbas retired (legacy-house rule) | Emissive spheres + strict bloom |
| God light (beams + dust) | Mid-strip + sky | Soft shaft quads + depth-masked screen streaks + amber motes (`forestAir`) — **no** radial luma/depth blur |

**HUD / UI** (unchanged by this pass): screen-space only — HP, orders, interact `E` chip, action bar, hurt vignette (CSS). No world lights or post tied to HUD.

## Design rules

1. **One sun** — no hemisphere, fill, or extra directionals. Indirect light = sky IBL only (`atmosphere.environmentIntensity`).
2. **Fixed world sun** — direction from `CONFIG.lights.sunElevationDeg` + `sunAzimuthDeg`; shadow frustum follows the player (`syncSun`).
3. **KayKit White plaster** — tempered at load (`temperPlasterMaterials`) so albedo does not clip under sun + IBL.
4. **Nature remint (single pass, name-driven)** — Kenney fall trees ship peach `leafsFall` + chalk `woodBirch` (env **1**). Hue-band remints miss both and sky IBL turns stems mint. `remintNatureMaterial` / `temperNatureMaterials`: `leaf*` → burnt-orange canopy, `wood*|birch` → warm cream + env **~0.05**, `grass` → autumn olive-amber. `tintWarmAmber` is the same one-shot (hub crops). Rocks/cliffs: `temperStoneMaterials` name-drives `dirt`→weathered grey and `grass`→lichen (Kenney dirt sat ~0.7 skipped old sat gates). Fauna keep kit fur.
5. **Bloom** — day `bloomStrength` ~0.06 + threshold ~0.998. Night uses stronger bloom for moon/pinpricks.
6. **Tone map and grade** — Neutral tone mapping (`createRenderer.ts`; kept over ACES for colour fidelity, AgX tested and rejected as too flat). Exposure is `toneMappingExposure`; the grade pass (`createComposer.ts`) adds `vignetteAmount` and `saturationAmount`. Sky still reads near white under Neutral: known open item, not yet tuned.
7. **God light** — corona + Exp2 haze + amber motes + soft world shaft quads + depth-masked screen streaks. **Off:** radial luma/depth **blur** god rays (banding + silhouette smear on KayKit).
8. **Day/night (dev)** — `N` cycles `CONFIG.lights.tod.day|night` via `applyTimeOfDay` (re-bakes sky PMREM, fog, grade; zeros shafts/streaks/motes at night). Boot = day (golden hour). Night hides Sky sun disc / corona and shows a cool moon sphere on the key.
9. **River** — `MeshPhysicalMaterial` Fresnel via clearcoat + env; no custom water GLSL.
10. **Light fixtures** — a lamp shows warmth with emissive + ground pool, never a realtime light. Night-only pieces (bulb, pool) toggle with `getTimeOfDay()`. Lanterns use `rendering/nightLanterns.ts` (`visualPass.lantern*`, `nightDoorGlow*`). Fires stay the strongest source at night: `visualPass.fireBoostNight` and `nightPoolMul`. To add a fixture to a home, give it a door spot and call `createNightLanterns`.

## CONFIG map

| Namespace | Keys | Role |
| --- | --- | --- |
| `CONFIG.lights` | `sunColor`, `sunIntensity`, `sunElevationDeg`, `sunAzimuthDeg`, `sunDistanceM`, `shadowExtentM` | Sole directional (live) |
| | `toneMappingExposure` | Renderer + filmic headroom |
| | `shadowRadiusTexels` | Sun shadow penumbra (PCF disk radius, in shadow-map texels) |
| | `shadowTint`, `shadowTintAmount`, `highlightTintAmount` | Post split-tone |
| | `bloomThreshold`, `bloomStrength`, `bloomRadius` | Pinprick-only bloom |
| | `pinprick*` | Hub/fort chimney emissive orbs |
| | `shaftCount`, `shaftOpacity`, `forestAirMinZ`, `forestAirMaxZ` | Soft world shaft quads (mid-strip) |
| | `sunScreenRayIntensity` | Depth-masked screen streaks |
| | `motePoolSize` | Amber dust in forest band |
| | `characterRimColor`, `characterRimStrength` | Warm Fresnel edge on characters |
| | `tod.day` / `tod.night` | Presets copied onto live lights + fog/IBL/sky on `N` |
| | `lanternPoolStrength`, `lanternPoolRadiusM` | Night light pools: warm screen-space falloff around up to 8 nearest sources (`rendering/lanternLights.ts`, `createComposer.ts` sun-rays pass, which also paints the pools). No realtime light |
| | `visualPass.firePoolWeight` | Campfire's share of the night pool; the flame flicker drives it (`world/campfire.ts`) |
| | `contrastAmount` | S-curve on the split-tone grade (0 = off; day 0) |
| | `vignetteAmount` | Soft edge darkening in the grade pass (0 = off) |
| | `saturationAmount` | Grade saturation after the curve (1 = unchanged); applied in linear light |
| | `characterRimStrength` (per preset) | Live character rim, set by `setWarmRimStrength` on the `N` swap |
| `CONFIG.atmosphere` | `fogColor`, `fogDensity`, `sunLinkedFog`, `hazeHeight*` | Exp2 haze (live) |
| | `cloudScale`, `cloudSpeed`, `cloudCoverage`, `cloudDensity`, `cloudElevation` | Sky.js clouds (scale ↓ = larger banks) |
| | `environmentIntensity` | Sky PMREM on `MeshStandardMaterial` |

Types: `packages/game-config/src/types.ts` (`LightsConfig`, `AtmosphereConfig`, `LightingTodPreset`, `TimeOfDayId`).

**Debug keys:** `` ` `` scale ruler · Shift+`` ` `` Rapier wire + hero anim clip chip · **`N`** day/night (strip and lab). Light sliders and day/night buttons live in the developer panel: [dev tools](../systems/dev-tools.md).

## Code map

```text
apps/game/src/rendering/
  lights.ts           addLights() → { sun }; syncSun(sun, target)
  atmosphere.ts       createAtmosphere → sky + corona + PMREM + fog; rebakeEnvironment on TOD
  timeOfDay.ts        applyTimeOfDay / toggleTimeOfDay (dev N)
  fog.ts              syncAtmosphereFog — mild sun-linked Exp2
  createRenderer.ts   WebGL + Neutral tone map + exposure from CONFIG
  createComposer.ts   RenderPass → sun streaks + night lantern pools (one pass, one depth read) → split-tone → UnrealBloomPass → OutputPass
  sunScreenRays.ts    projectSunScreenUv (sky sun → UV)
  pinpricks.ts        Orange emissive at chimney XY (dressChunk smoke source list)
  forestAir.ts        Soft shaft quads + amber motes (Z-band); setTod zeros at night
  warmRim.ts          Warm amber Fresnel on character MeshStandardMaterials

apps/game/src/assets/loadGltf.ts
  temperPlasterMaterials()  — KayKit building kits at load
  remintNatureMaterial()    — one mat: leaf/wood/grass/cyan by Kenney name
  temperNatureMaterials()   — traverse → remintNatureMaterial (call once)
  tintWarmAmber()           — alias of temperNatureMaterials (hub crops)
  temperStoneMaterials()    — dirt→grey, grass→lichen, kill env

apps/game/src/world/riverWater.ts
  MeshPhysicalMaterial clearcoat + env Fresnel

main.ts (frame order)
  … → follow.update → syncSun → atmosphere.update → forestAir.update → setSunScreenRays → composer.render()
```

Boot: `syncSun` once at origin before `createAtmosphere` so the PMREM bake matches sun direction.

## Day shipped baseline (look-core redo)

| Knob | Day value | Notes |
| --- | --- | --- |
| `sunIntensity` | 1.35 | Golden key |
| `toneMappingExposure` | see CONFIG | Neutral headroom |
| `sunAzimuthDeg` | 125 | SE / behind fort approach |
| `sunElevationDeg` | 18 | Low golden hour |
| `environmentIntensity` | 0.26 | Sky bounce; keep ≤ ~0.26 |
| `fogColor` / `fogDensity` | `0x8f7345` / **0.01** | Thin amber Exp2 (was 0.015 wash) |
| `shadowTintAmount` | **0.26** | Warm-dark split-tone without mono cast |
| `characterRimStrength` | 0.2 | Static warm Fresnel edge |
| `shaftCount` / `shaftOpacity` | 8 / **0.11** | Soft world beams |
| `sunScreenRayIntensity` | **0.09** | Depth-masked sky streaks |
| `bloomThreshold` / `strength` / `radius` | 0.998 / 0.06 / 0.14 | Pinprick-only |
| `skyTurbidity` / `skyRayleigh` | 5.2 / 1.45 | Soft golden haze |
| `motePoolSize` | 120 | Amber dust in forest band |
| `cloudCoverage` / `density` / `elevation` / `speed` | 0.62 / 0.9 / 0.55 / 0.00003 | Drifting banks |
| Sky mie / disc / clamp | 0.0022 / 0.68 / disc 0.22 / HDR≤1.35 | Soft disc |
| Corona size / dist / opacity | 40 m / 72 m / 0.68 | Soft backlight for follow cam |

## Tuning playbook

| Symptom | Try first |
| --- | --- |
| White-out / amber fog wall | ↓ Sky HDR clamp / disc; ↓ corona opacity; ↓ `fogDensity`; ↓ bloom / exposure |
| White walls / chalk bloom | ↓ `sunIntensity`, ↓ `environmentIntensity`, ↓ `toneMappingExposure`; ↑ `bloomThreshold` |
| Flat, muddy midtones | Slight ↑ `sunIntensity` (≤1.5) or ↑ `environmentIntensity` (≤0.28) |
| Sepia / colorblind frame | ↓ `shadowTintAmount`; ↓ `tintWarmAmber` green lerp; check no third ochre pass on foliage |
| Clouds washed / invisible | ↑ `cloudCoverage` / `cloudDensity`; ↓ `skyTurbidity` |
| Clouds too fine / huge | Adjust `cloudScale` (default `0.000055` vs three.js `0.0002`) |
| Faces too dark in backlight | ↑ `environmentIntensity` only — still one sun |
| Night flat, no warm pools | ↑ `lanternPoolStrength` / `lanternPoolRadiusM` (night preset); the pool is painted on screen, not lit, so it has no falloff across walls |
| Night ground too dark after lowering the moon | ↑ night `sunIntensity` before raising exposure |
| Dust too loud / quiet | ↓/↑ `motePoolSize` or mote base opacity in `forestAir` |
| God light thin | ↑ `shaftOpacity` / `sunScreenRayIntensity` slightly; soften corona; do **not** add radial blur |
| Orange dots too loud | ↓ `pinprickIntensity` or `bloomStrength` |
| Streak banding / silhouette smear | Confirm depth mask + no radial blur pass; ↓ `sunScreenRayIntensity` |

## Out of scope (current)

- Second realtime light / HemisphereLight, point/spot shadows, HDR file IBL, volumetric raymarch / **radial luma-or-depth blur god rays**, foliage wrap shaders, distance-mass window glow, LUT textures. Soft shafts + depth-masked screen streaks + character warm Fresnel rim (`warmRim`) and near-cover vertex sway ship — see [ground-and-vegetation.md](./ground-and-vegetation.md) for cover wind.

## Related

- [open-world-regions.md](../architecture/open-world-regions.md) stream **A** / **D**  
- [ground-and-vegetation.md](./ground-and-vegetation.md) — ground paint under this light
- `AGENTS.md` Current Phase — golden-hour / look-core bullets  
- ADR-001 — one main light, browser-safe density
