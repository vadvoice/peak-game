# Lighting and atmosphere (runtime)

> **Status:** Shipped on the V0 hub→fort strip (2026-12-17).  
> **Art lock:** [art-direction-brief.md](./art-direction-brief.md) — warm autumn amber, warm-rimmed haze, orange pinpricks. Ground albedo stays readable under this sun — [ground-and-vegetation.md](./ground-and-vegetation.md).  
> **Refs:** `refs/inspiration/art/forest-golden-hour.jpg`, `world.jpeg`.

## What you see in play

| Effect | Where | Not a second “light” |
| --- | --- | --- |
| Golden-hour sun + shadows | Whole strip | Sole realtime `DirectionalLight` |
| Sky gradient + soft clouds | Dome follows camera | Sky.js shader |
| Soft sun corona | Billboard on sun dir | Additive radial sprite (`atmosphere`) |
| Warm bounce in shaded faces | PBR on kits / characters | `scene.environment` (Sky PMREM bake) |
| Amber haze depth | Valley → ridge | `FogExp2` + sun-linked tint |
| Warm-dark shadows, soft highlights | Full frame | Split-tone `ShaderPass` before bloom |
| Orange chimney glow | Hub izbas + fort roofs | Emissive spheres + strict bloom |
| God light (crepuscular) | Sky gaps when facing sun | Depth-masked screen streaks + world shaft quads (`forestAir`) |
| Sunbeams + dust | Forest / overlook band | Additive quads + instanced motes |

**HUD / UI** (unchanged by this pass): screen-space only — HP, orders, interact `E` chip, action bar, hurt vignette (CSS). No world lights or post tied to HUD.

## Design rules

1. **One sun** — no hemisphere, fill, or extra directionals. Indirect light = sky IBL only (`atmosphere.environmentIntensity`).
2. **Fixed world sun** — direction from `CONFIG.lights.sunElevationDeg` + `sunAzimuthDeg`; shadow frustum follows the player (`syncSun`).
3. **KayKit White plaster** — tempered at load (`temperPlasterMaterials`) so albedo does not clip under sun + IBL.
4. **Bloom** — day `bloomStrength` ~0.06 + threshold ~0.998. Night uses stronger bloom for moon/pinpricks.
5. **Exposure** — day `toneMappingExposure` ~0.7 (ACES via `OutputPass`); keep below 1.0 when whites run hot.
6. **Sun rays (two paths)** — **OK:** `sunScreenRayIntensity` streaks, projected from **camera + sun direction** (not the 48 m `DirectionalLight` position) and **depth-masked to sky** (Sky does not write depth). World shaft quads + corona stay. **Off:** radial luma/depth **blur** god rays (banding + silhouette smear on KayKit). Depth is a mask only — never a smear source.
7. **Day/night (dev)** — `N` cycles `CONFIG.lights.tod.day|night` via `applyTimeOfDay` (re-bakes sky PMREM, fog, grade, shafts). Boot = day (golden hour). Night hides Sky sun disc / corona and shows a cool moon sphere on the key.
8. **River** — `MeshPhysicalMaterial` Fresnel via clearcoat + env; no custom water GLSL.

## CONFIG map

| Namespace | Keys | Role |
| --- | --- | --- |
| `CONFIG.lights` | `sunColor`, `sunIntensity`, `sunElevationDeg`, `sunAzimuthDeg`, `sunDistanceM`, `shadowExtentM` | Sole directional (live) |
| | `toneMappingExposure` | Renderer + filmic headroom |
| | `shadowTint`, `shadowTintAmount`, `highlightTintAmount` | Post split-tone |
| | `bloomThreshold`, `bloomStrength`, `bloomRadius` | Pinprick-only bloom |
| | `pinprick*` | Hub/fort chimney emissive orbs |
| | `shaftCount`, `shaftOpacity`, `sunScreenRayIntensity`, `motePoolSize`, `forestAirMinZ`, `forestAirMaxZ` | World shafts + screen streaks |
| | `tod.day` / `tod.night` | Presets copied onto live lights + fog/IBL/sky on `N` |
| `CONFIG.atmosphere` | `fogColor`, `fogDensity`, `sunLinkedFog`, `hazeHeight*` | Exp2 haze (live) |
| | `cloudScale`, `cloudSpeed`, `cloudCoverage`, `cloudDensity`, `cloudElevation` | Sky.js clouds (scale ↓ = larger banks) |
| | `environmentIntensity` | Sky PMREM on `MeshStandardMaterial` |

Types: `packages/game-config/src/types.ts` (`LightsConfig`, `AtmosphereConfig`, `LightingTodPreset`, `TimeOfDayId`).

**Debug keys:** `` ` `` scale ruler · Shift+`` ` `` Rapier wire + hero anim clip chip · **`N`** day/night.

## Code map

```text
apps/game/src/rendering/
  lights.ts           addLights() → { sun }; syncSun(sun, target)
  atmosphere.ts       createAtmosphere → sky + corona + PMREM + fog; rebakeEnvironment on TOD
  timeOfDay.ts        applyTimeOfDay / toggleTimeOfDay (dev N)
  fog.ts              syncAtmosphereFog — sun-tinted Exp2
  createRenderer.ts   WebGL + ACES + exposure from CONFIG
  createComposer.ts   RenderPass → depth-masked sun streaks → split-tone → UnrealBloomPass → OutputPass
  sunScreenRays.ts    Project camera + sun dir onto UV (behind-camera gate)
  pinpricks.ts        Orange emissive at chimney XY (dressChunk smoke source list)
  forestAir.ts        Player-anchored shaft quads + motes; setTod for night opacity 0

apps/game/src/world/riverWater.ts
  MeshPhysicalMaterial clearcoat + env Fresnel

apps/game/src/assets/loadGltf.ts
  temperPlasterMaterials()  — KayKit building kits at load

main.ts (frame order)
  … → follow.update → syncSun → atmosphere.update → forestAir.update → setSunScreenRays → composer.render()
```

Boot: `syncSun` once at origin before `createAtmosphere` so the PMREM bake matches sun direction.

## Day shipped baseline (2026-12-17)

| Knob | Day value | Notes |
| --- | --- | --- |
| `sunIntensity` | 1.2 | Less chalk on plaster/foliage |
| `toneMappingExposure` | 0.7 | Was 0.88 |
| `sunAzimuthDeg` | 125 | SE / behind fort approach |
| `sunElevationDeg` | 18 | Low golden hour |
| `environmentIntensity` | 0.22 | Was 0.28 |
| `fogColor` / `fogDensity` | `0x8f7345` / 0.01 | Darker amber, thin Exp2 |
| `bloomThreshold` / `strength` / `radius` | 0.998 / 0.06 / 0.14 | Pinprick-only |
| `skyTurbidity` / `skyRayleigh` | 5.2 / 1.45 | Soft golden haze |
| `shaftOpacity` | 0.14 | World god-light beams |
| `cloudCoverage` / `density` / `elevation` / `speed` | 0.62 / 0.9 / 0.55 / 0.00003 | Drifting banks |
| Sky mie / disc / clamp | 0.0022 / 0.68 / disc 0.22 / HDR≤1.35 | Soft disc + corona sprite |

## Tuning playbook

| Symptom | Try first |
| --- | --- |
| White-out / amber fog wall | ↓ Sky HDR clamp / disc; ↓ `fogDensity`; ↓ bloom / exposure |
| White walls / chalk bloom | ↓ `sunIntensity`, ↓ `environmentIntensity`, ↓ `toneMappingExposure`; ↑ `bloomThreshold` |
| Flat, muddy midtones | Slight ↑ `sunIntensity` (≤1.5) or ↑ `environmentIntensity` (≤0.28) |
| Clouds washed / invisible | ↑ `cloudCoverage` / `cloudDensity`; ↓ `skyTurbidity` |
| Clouds too fine / huge | Adjust `cloudScale` (default `0.000055` vs three.js `0.0002`) |
| Faces too dark in backlight | ↑ `environmentIntensity` only — still one sun |
| Beams too strong | ↓ `shaftOpacity` |
| God light missing | Face sun; ↑ `shaftOpacity`; check forestAir Z band |
| Orange dots too loud | ↓ `pinprickIntensity` or `bloomStrength` |
| Rays painted over hills / roofs | Depth mask / sky-direction UV — not `shaftOpacity`; do **not** blur the framebuffer |
| Blocky / smeared shafts | Lower `sunScreenRayIntensity`; do **not** use depth/occlusion god-ray blur |
| Sun feels flat / cheap | Face sun; ↑ `sunScreenRayIntensity` (~0.12); ↑ `shaftOpacity`; check `forestAir*` Z band |

## Out of scope (current)

- Second realtime light / HemisphereLight, point/spot shadows, HDR file IBL, volumetric raymarch / **radial luma-or-depth blur god rays**, foliage wrap/wind shaders, distance-mass window glow, character `layers` rim light. Depth-masked sun streaks stay in scope. Near-cover vertex sway, when it lands, is owned by [ground-and-vegetation.md](./ground-and-vegetation.md).

## Related

- [OPEN-WORLD-REGIONS.md](../architecture/OPEN-WORLD-REGIONS.md) stream **A** / **D**  
- [ground-and-vegetation.md](./ground-and-vegetation.md) — ground paint under this light
- `AGENTS.md` Current Phase — golden-hour bullet  
- ADR-001 — one main light, browser-safe density
