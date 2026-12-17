# Lighting and atmosphere (runtime)

> **Status:** Shipped on the V0 hub→fort strip (2026-12-17).  
> **Art lock:** [art-direction-brief.md](./art-direction-brief.md) — warm autumn amber, warm-rimmed haze, orange pinpricks.  
> **Refs:** `refs/inspiration/art/forest-golden-hour.jpg`, `world.jpeg`.

## What you see in play

| Effect | Where | Not a second “light” |
| --- | --- | --- |
| Golden-hour sun + shadows | Whole strip | Sole realtime `DirectionalLight` |
| Sky gradient + soft clouds | Dome follows camera | Sky.js shader |
| Warm bounce in shaded faces | PBR on kits / characters | `scene.environment` (Sky PMREM bake) |
| Amber haze depth | Valley → ridge | `FogExp2` + sun-linked tint |
| Warm-dark shadows, soft highlights | Full frame | Split-tone `ShaderPass` before bloom |
| Orange chimney glow | Hub izbas + fort roofs | Emissive spheres + strict bloom |
| Sunbeams + dust | Mid-strip forest band only | Additive quads + instanced motes |

**HUD / UI** (unchanged by this pass): screen-space only — HP, orders, interact `E` chip, action bar, hurt vignette (CSS). No world lights or post tied to HUD.

## Design rules

1. **One sun** — no hemisphere, fill, or extra directionals. Indirect light = sky IBL only (`atmosphere.environmentIntensity`).
2. **Fixed world sun** — direction from `CONFIG.lights.sunElevationDeg` + `sunAzimuthDeg`; shadow frustum follows the player (`syncSun`).
3. **KayKit White plaster** — tempered at load (`temperPlasterMaterials`) so albedo does not clip under sun + IBL.
4. **Bloom** — high threshold (`bloomThreshold` ~0.98+) so lit walls do not bloom; only emissive accents pop.
5. **Exposure** — `toneMappingExposure` below 1.0 when whites run hot; ACES via `OutputPass`.
6. **Day/night (dev)** — `N` cycles `CONFIG.lights.tod.day|night` via `applyTimeOfDay` (re-bakes sky PMREM, fog, grade, shafts). Boot = day (golden hour). Night hides Sky sun disc and shows a cool moon sphere on the key; brighter readable moonlight preset.
7. **River** — `MeshPhysicalMaterial` Fresnel via clearcoat + env; no custom water GLSL.

## CONFIG map

| Namespace | Keys | Role |
| --- | --- | --- |
| `CONFIG.lights` | `sunColor`, `sunIntensity`, `sunElevationDeg`, `sunAzimuthDeg`, `sunDistanceM`, `shadowExtentM` | Sole directional (live) |
| | `toneMappingExposure` | Renderer + filmic headroom |
| | `shadowTint`, `shadowTintAmount`, `highlightTintAmount` | Post split-tone |
| | `bloomThreshold`, `bloomStrength`, `bloomRadius` | Pinprick-only bloom |
| | `pinprick*` | Hub/fort chimney emissive orbs |
| | `shaftCount`, `shaftOpacity`, `motePoolSize`, `forestAirMinZ`, `forestAirMaxZ` | Forest sunbeams |
| | `tod.day` / `tod.night` | Presets copied onto live lights + fog/IBL/sky on `N` |
| `CONFIG.atmosphere` | `fogColor`, `fogDensity`, `sunLinkedFog`, `hazeHeight*` | Exp2 haze (live) |
| | `cloudScale`, `cloudSpeed`, `cloudCoverage`, `cloudDensity`, `cloudElevation` | Sky.js clouds (scale ↓ = larger banks) |
| | `environmentIntensity` | Sky PMREM on `MeshStandardMaterial` |

Types: `packages/game-config/src/types.ts` (`LightsConfig`, `AtmosphereConfig`, `LightingTodPreset`, `TimeOfDayId`).

**Debug keys:** `` ` `` scale ruler · Shift+`` ` `` Rapier wire · **`N`** day/night.

## Code map

```text
apps/game/src/rendering/
  lights.ts           addLights() → { sun }; syncSun(sun, target)
  atmosphere.ts       createAtmosphere → sky + PMREM + fog; rebakeEnvironment on TOD
  timeOfDay.ts        applyTimeOfDay / toggleTimeOfDay (dev N)
  fog.ts              syncAtmosphereFog — sun-tinted Exp2
  createRenderer.ts   WebGL + ACES + exposure from CONFIG
  createComposer.ts   RenderPass → split-tone → UnrealBloomPass → OutputPass; applyLightsGrade
  pinpricks.ts        Orange emissive at chimney XY (dressChunk smoke source list)
  forestAir.ts        Mid-strip shafts + motes; setTod for night opacity 0

apps/game/src/world/riverWater.ts
  MeshPhysicalMaterial clearcoat + env Fresnel

apps/game/src/assets/loadGltf.ts
  temperPlasterMaterials()  — KayKit building kits at load

main.ts (frame order)
  … → follow.update → syncSun → atmosphere.update → forestAir.update → composer.render()
```

Boot: `syncSun` once at origin before `createAtmosphere` so the PMREM bake matches sun direction.

## Tuning playbook

| Symptom | Try first |
| --- | --- |
| White walls / chalk bloom | ↓ `sunIntensity`, ↓ `environmentIntensity`, ↓ `toneMappingExposure`; ↑ `bloomThreshold` |
| Flat, muddy midtones | Slight ↑ `sunIntensity` (≤1.8) or ↑ `environmentIntensity` (≤0.35) |
| Clouds too fine / huge | Adjust `cloudScale` (default `0.000055` vs three.js `0.0002`) |
| Faces too dark in backlight | ↑ `environmentIntensity` only — still one sun |
| Beams too strong | ↓ `shaftOpacity`; narrow Z with `forestAirMinZ` / `MaxZ` |
| Orange dots too loud | ↓ `pinprickIntensity` or `bloomStrength` |

## Out of scope (current)

- Second realtime light / HemisphereLight, point/spot shadows, HDR file IBL, volumetric raymarch / radial god-ray pass, foliage wrap/wind shaders, distance-mass window glow, character `layers` rim light.

## Related

- [OPEN-WORLD-REGIONS.md](../architecture/OPEN-WORLD-REGIONS.md) stream **A** / **D**  
- `AGENTS.md` Current Phase — golden-hour bullet  
- ADR-001 — one main light, browser-safe density