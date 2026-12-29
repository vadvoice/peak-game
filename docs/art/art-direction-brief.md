# Art Direction Brief

> Status: **Locked (v1.1)** — primary inspiration stills updated Dec 2025 (`world.jpeg`, `getman.jpeg`, `character-clerk.webp`). Lore/world gaps filled later.

## Decisions Locked

| Axis | Choice |
| --- | --- |
| Medium | **Stylized 3D** |
| World mood / color | **Warm autumn amber** |
| Character proportions | **Squat / large-head** (chunky arcade heroic) |
| Source refs | `refs/inspiration/art/world.jpeg`, `getman.jpeg`, `character-clerk.webp`, `forest-golden-hour.jpg`, `character-kozak-warrior.webp`; play: `refs/inspiration/play/play-ref-final-battle.mp4` (local-only) |

## Core Style Keywords (use in every asset prompt)

1. **Warm-rimmed haze**
2. **Squat heroic silhouettes**
3. **Tactile earth materials**
4. **Orange accent glow**
5. **Soft stylized volumes**

## Negative Guardrails (do not generate)

1. Hard black comic outlines
2. Photoreal skin / pore detail as the default look
3. Cold blue night lighting as the default mood
4. Ultra-thin anime proportions
5. Neon cyber / purple-glow UI chrome
6. Flat vector clip-art with no material feel
7. Busy high-frequency foliage that kills silhouette readability

## One Art Style (rule, 2026-12-27)

Every shipped or lab set piece reads as one style, so the world stays consistent.

1. **One kit family per area.** Surround an object with pieces from one kit family first (Kenney, KayKit or Quaternius, flat-shaded low-poly). Mix families only to fill a gap no kit covers, and say so in the asset manifest notes.
2. **Reuse before you build.** Look in `refs/assets/` and the shipped `apps/game/public/models/` for an existing piece or texture before you write procedural geometry or a bake.
3. **No smooth plastic.** Props and structures use matte, rough surfaces (roughness about 0.7 or more; no clearcoat, no glossy finish, no uniform flat colour standing in for a finished model). Procedural primitives are greybox only and are replaced before a feature counts as shipped.
4. **Every shipped model gets a row in `asset-manifest.json`.** Kit payloads stay gitignored; copy only the selected GLBs into `apps/game/public/models/`.

Known gaps, not yet migrated: the lab cannon body (carriage, wheels, barrel, handspike, wedge) is still procedural greybox with wood and bronze bakes in `lab/destruction/cannonModel.ts`.

---

## Per-Reference Roles

### `refs/inspiration/art/world.jpeg`
- **Role:** Environment mood, open-map fantasy, exploration camera
- **Keep:** Over-shoulder Hetman on ridge; vast autumn valley + winding river; wooden palisade Sich/village with thatched cottages; warm golden-hour amber haze; distant campfires as orange pinpricks; rolling hills and simplified tree masses
- **Ignore:** Painterly realism as the in-engine render target — translate layout and lighting into **stylized 3D** + KayKit-scale party; do not require photoreal brush detail in runtime

### `refs/inspiration/art/getman.jpeg`
- **Role:** **Hetman** (player leader) — costume, dignity, kit read
- **Filename note:** `getman` = Hetman hero ref (working filename).
- **Keep:** Seasoned commander face (calm, not caricature); oseledets lock + natural mustache; fur-lined cloak; simple metal gorget; restrained red embroidery on linen; red sash; curved shablya; flint pistol; powder horn; leather belt/pouches; warm earthy key light
- **Ignore:** Fully realistic adult body scale in-engine — **squat / large-head** KayKit proportions when modeling for gameplay; avoid mascot stereotypes (balloon mustache, creepy smirk)

### `refs/inspiration/art/character-clerk.webp`
- **Role:** Squat 3D character benchmark — scholar / village clerk / non-frontline NPC tone (materials + proportions)
- **Keep:** Large-head / short-body ratios; soft rounded volumes; no ink outlines; tactile wool/weave; burgundy + earth palette; warm skin SSS; readable expressive face
- **Ignore:** Pure black studio void as game BG; Celtic trim as mandatory in-world motif; scrolls as required props for every mystic; do not use as the combat **Kharakternyk** kit without separate mystic-warrior ref

### `refs/inspiration/art/forest-golden-hour.jpg`
- **Role:** Lighting / atmosphere / depth only (secondary until regenerated)
- **Keep:** Strong backlight + rim light; volumetric fog; warm amber key; dark organic foreground frames; readable silhouettes against glow; cinematic grain
- **Ignore:** Crusader/medieval costume; photoreal detail density; photographic motion blur; realistic adult proportions as character standard

### `refs/inspiration/art/character-kozak-warrior.webp`
- **Role:** Legacy folk-accent reference (secondary until replaced with dignified 3D Kozak)
- **Keep:** Earth base + bright cloth accents; face-forward personality read
- **Ignore:** Flat 2D-only pipeline; stereotype mascot props (beads/blunderbuss focus); exact ethnographic kit — prefer `getman.jpeg` tone for heroes

---

## Unified Visual System

### Color Palette & Lighting

| Role | Rule |
| --- | --- |
| Primary | Warm amber, burnt orange, golden yellow (key light + translucent foliage) |
| Secondary | Earth brown, muted forest green, charcoal in shadow |
| Accent | Bright folk cloth (crimson / emerald / orange); warm **orange glow** on key items |
| Contrast | High silhouette contrast; midtones softened by haze |
| Shadows | Warm-dark (never default cold blue); soft edges |
| Light direction | Prefer backlight / rim + one warm key; haze as the main depth tool |

### Shapes, Proportions & Silhouettes

- Characters: **squat, large-head, thick limbs**, strong readability at game distance
- Environment: soft rolling hills, organic tree masses, big readable shapes over fine twig noise. Ground reads as tactile autumn earth and grass ([ground-and-vegetation.md](./ground-and-vegetation.md)), not a bald fill.
- Scale: player can feel small in the world; close-ups still use squat heroic proportions
- Silhouette first: cloak/fur shoulder, sash, oseledets or hat, saber line — readable against fog or backlight; warm **orange** on horn, campfire, or key prop (not required as backpack)

### Linework, Shading & Surface Texture

- **No hard black outlines** — form from value and color
- Medium: **stylized 3D** with soft volumes and tactile materials (wool, leather, parchment, wood)
- Grain / atmospheric haze allowed; avoid glossy chrome PBR and photoreal pore maps. Ground grain is stylized paint + one detail tile, not a photoreal splat.
- Detail hierarchy: face / key props densest; distant environment simplified by fog

### Composition & Camera

- Exploration framing: third-person / over-shoulder with atmospheric depth (inspired by `world.jpeg`)
- Depth cues: dark foreground frames → lit midground → faded amber distance
- Visual hierarchy: glow / face / accent cloth → character silhouette → environment masses

### Title / start still

- **Brand:** Volya — Monomakh wordmark on the overworld landing HUD; Arsenal for body copy
- **Role:** Retired. The old title key art (`ui/title/campfire-hetman.webp`, `og-volya.webp`) was removed with the title shell; the overworld landing is the 3D map (`apps/game/src/overworld/`)
- **Keep:** Solitary Hetman by fire; warm amber night (never cold blue default); squat heroic silhouette; authentic sash / cloak / shablya read; orange fire accent
- **Ignore:** Photoreal pores; cartoon propaganda mascot kit; logos/text in the plate; third-party game names in prompts or UI copy
- **Motion (DOM):** Still is source of truth — CSS only. ~80s drift toward campfire/Hetman (`transform-origin` ~50% 55%); embers rise from hearth hotspot (crimson/gold palette, not stock orange). Respect `prefers-reduced-motion` (no drift, no sparks).

---

## Typography

| Role | Font | Source | Use |
| --- | --- | --- | --- |
| **Primary UI** | **Arsenal SC** (Regular; Bold for emphasis) | `refs/fonts/Arsenal_SC/` (OFL) | HUD labels, menus, orders, most gameplay UI copy (English for now) |
| **Accent / flavor** | **Monomakh** (Regular) | `refs/fonts/Monomakh/` (OFL) | Titles, hetman/ceremonial lines, capture-point flavor, toasts (“Horn on cooldown”), numeric HP emphasis if desired |

**Rules**

- Default every new UI string to Arsenal SC.
- Reserve Monomakh for short accent text — not long paragraphs.
- Stage fonts under `apps/game/public/fonts/`; record both in `docs/art/asset-manifest.json`.

---

## Runtime lighting (engine)

Implemented stack (tunables, tuning): [lighting-and-atmosphere.md](./lighting-and-atmosphere.md).

## Runtime motion (engine)

Quality lock (playback, timing, cheap-vs-directed): [animation-principles.md](../animation/animation-principles.md) — mapped from local play ref `animation principles.mp4`. Clip bindings stay in the KayKit matrices. Motion starts with ease, anticipation, and follow-through; light and sound stage the pose after the gait reads.

- Silhouettes must stay readable from the high follow cam: strong coils, clear apex, settle after the stop.
- Squash & stretch live on `visualRoot` from rest scale ([ADR-003](../decisions/ADR-003-visual-scale-juice.md)).
- Hostiles telegraph longer than the main hero; allies keep legs live under upper-body combat.

## Technical Frame

- **2D / 3D:** Stylized 3D
- **Target Resolution / Aspect:** Browser desktop-first (exact res TBD at scaffold)
- **Camera / View:** Third-person exploration baseline (high follow — see `docs/design/game-design.md` §1.5)
- **Filtering / Scale:** Soft stylized (not pixel-art nearest-neighbor)
- **Engine / Import Notes:** Vite + TypeScript + three.js r187 + Rapier — `docs/decisions/ADR-001-tech-stack.md`

## Production Notes

- Every shipped visual/audio asset must be listed in `docs/art/asset-manifest.json` (source, license, AI disclosure).
- Inspiration files stay in `refs/` or `docs/references/`; never import them into `apps/game/`.
- Lore / world description arrives next — use this brief to fill visual gaps only; do not invent conflicting lore here.
