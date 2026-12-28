# VFX archetypes: what we have and where it lives

Purpose: one catalogue of the core effect shapes the game uses, so a new effect reuses an existing shape before anyone writes a new one. Each row names the module that owns the look. Rules for pools, draw calls and bloom live in the linked code headers; this doc does not repeat tunables (name the `CONFIG` or `COMBAT_TUNING` key in code instead).

Status column: **Used** = in play in combat, world or overworld. **Lab** = built and shown in `lab.html` only. **Gap** = no module yet; a new one would follow the closest archetype here.

## Shared conventions

- **Pooled, fixed size.** Every effect pool is a preallocated set of instances (usually one `InstancedMesh` per pool, so a whole burst is one draw). No allocation per frame. Examples: `feel/rangedFx.ts`, `feel/revengeStrike.ts`, `feel/supportFx.ts`.
- **Additive for light, normal for dirt.** Glows, sparks and shells use additive blending so they go through bloom. Dust, blood and smoke use normal blending.
- **Procedural textures.** Soft blobs, flipbooks and arcs are painted once from canvas: `feel/softSprites.ts` (soft puffs, billboards), `feel/slashArc.ts` (crescent flipbooks), `feel/revengeGlow.ts` (light column, halo).
- **Presentation only.** Effects never decide gameplay. The caller decides when an event happens and whether it hits; the effect module only draws it (most headers say so).
- **Reduced motion.** Spiralling and shell effects have a reduced-motion path (`feel/revengeWind.ts` skips the burst and keeps a static charge sphere). New big effects follow that pattern.
- **Screen-space feedback** goes through the post chain, not the scene: `rendering/hitScreen.ts` (heavy-hit kick, one ShaderPass after bloom), `rendering/createComposer.ts` (bloom and grade).

## Archetypes

### 1. Arcane sigils and runic circles
- **Status:** Used (ritual), Lab.
- **Look:** Glowing rings and marks that lock in around the caster during a charge.
- **Where:** `feel/revengeRitual.ts` (embers spiral in, core grows, light column rises; shared look with the G kindling ritual in `help/helpVisuals.ts`). `ui/skillDanceVisuals.ts` (constellation of steps above the hero, lit step by step, fire ring). `feel/revengeGlow.ts` (rising light column).
- **Use for:** any cast telegraph, a spell charging, an area being marked.

### 2. Fireballs and plasma orbs
- **Status:** Lab (cannon), Used (mage bolt).
- **Look:** A bright core with a warm shell and smoke, bursting outward on impact.
- **Where:** `lab/destruction/impactFx.ts` (fireball, shockwave ring, dirt plume, smoke column, scorch decal). `lab/destruction/cannonFx.ts` (muzzle flash that lifts bloom). The mage bolt tracer is `feel/rangedFx.ts` (`bolt` tracer kind) with `feel/combatFeedback.ts` for its hit.
- **Use for:** a projectile that detonates, a heavy shot.

### 3. Chain lightning and electric arcs
- **Status:** Gap.
- **Look:** Jagged bolts that flicker and fork, with a white-blue core flash and sparks.
- **Nearest:** `feel/rangedFx.ts` tracer streaks (flicker in place of forking), `feel/slashArc.ts` hit sparks (short-lived spark pool). A fork would reuse the tracer pool with a jagged path.
- **Use for:** a multi-target zap. No such ability exists yet.

### 4. Energy beams and laser streams
- **Status:** Gap.
- **Look:** A continuous column of light from caster to target, with a solid inner core and spiralling outer ribbons.
- **Nearest:** `feel/revengeWind.ts` ribbons (spiral in and out, additive) and the long `feel/rangedFx.ts` streak. A channelled beam would be one stretched additive quad with a core and a ribbon pool.
- **Use for:** channelled attacks. No such attack exists yet.

### 5. Magical shields and force fields
- **Status:** Gap for barriers. Used for the spirit shell.
- **Look:** A translucent dome that brightens at its rim (Fresnel), with ripples and flares on contact.
- **Nearest:** `feel/revengeAura.ts` is an additive Fresnel shell over the hero (rim only, interior near-transparent, shares the hero's skeleton). `feel/revengeWind.ts` expanding HDR shells. Contact ripples would reuse `feel/hitRecoil.ts`-style hit flashes plus `rendering/hitScreen.ts`.
- **Use for:** a shield or barrier. Build it as a copy of the aura shell with a contact ripple.

### 6. Weapon trails and slash ribbons
- **Status:** Used.
- **Look:** A tapered arc that follows the blade, with sparks on hit.
- **Where:** `feel/bladeSmear.ts` (hero tip ribbon from recent samples, strike window only). `feel/revengeStrike.ts` (spirit swing arc, instanced, brightness per instance). `feel/slashArc.ts` (crescent textures: slash, spin, chop; hit sparks for hero blows). `feel/hordeFx.ts` (enemy blade sweeps).
- **Use for:** any melee swing. Pick the arc shape by the swing type.

### 7. Healing auras and buff pillars
- **Status:** Used (buff), Gap (healing pillar).
- **Look:** A warm light column with softly rising motes and a ground ring.
- **Where:** `feel/supportFx.ts` (horn blast, buff aura ring at the feet for the buff's length, fixed sparkle pool). `feel/revengeGlow.ts` (light column). `overworld/beacons.ts` (a light column for signal states).
- **Use for:** a heal or a stat buff. A heal would be the buff aura with the warm palette and a rising mote pool.

### 8. Portal rifts and wormholes
- **Status:** Gap.
- **Look:** A tear framed by an inward-pulling vortex of particles, a glowing rim and some refraction.
- **Nearest:** `feel/revengeWind.ts` (inward spiral while charging, streaks pulled into a sphere). `feel/revengeGlow.ts` light column. Refraction would need a new post pass, so none is planned yet.
- **Use for:** a summon or dimensional entrance. Build the vortex from the wind charge; skip refraction unless a scene needs it.

### 9. Shockwaves and ground slams
- **Status:** Used.
- **Look:** Expanding rings of dust and debris, a screen kick, and chunks thrown up.
- **Where:** `feel/revengeWind.ts` (two counter-rotating HDR shells that expand to the burst radius, ribbons and sparks, clipped at the feet). `lab/destruction/impactFx.ts` (flat ground ring, dust, chunks that bounce). `feel/dustPool.ts` (ground-aware dust bursts, reads the ground under the burst). `rendering/hitScreen.ts` (heavy-hit screen kick). `feel/moveFx.ts` (landing dust scaled by fall speed).
- **Use for:** any area knockback or heavy landing. Scale the dust by impact force.

### 10. Ethereal smoke and shadow wisps
- **Status:** Used (smoke), Gap (curse wisps).
- **Look:** Curling dark or spectral tendrils that cling, then dissolve into embers.
- **Where:** `feel/revengeBlood.ts` (mist at the feet, drips, spray). `lab/destruction/impactFx.ts` and `feel/rangedFx.ts` (smoke flipbook pool, `smokeFlipbookTexture`). `world/chimneySmoke.ts` (world smoke). `feel/vaultGhosts.ts` (translucent afterimages that fade, a related shadow look).
- **Use for:** smoke and mist. A curse or spectral wisp would reuse the smoke flipbook with a darker tint and a dissolve over its life. No curse exists yet.

## Blood and ground marks (game-specific, not in the source list)

- `feel/revengeBlood.ts`: spray, drip and ground splats for the summon.
- `feel/groundDecals.ts`: blood pools left where hostiles die, a fixed pool recycled oldest-first.
- `feel/hordeFx.ts`: hostile death dust ring and blood flecks.

## How to add an effect

1. Find the archetype above and reuse its module. Add a mode or a tint before adding a file.
2. If a new pool is needed, make it one `InstancedMesh` with a fixed size.
3. Put its look constants in the header or the matching config; keep tunables out of this doc.
4. Add a row here if the look is new, and a line to the phase log when it ships.
