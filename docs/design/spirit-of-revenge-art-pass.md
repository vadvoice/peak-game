# Spirit of Revenge art pass (Susanoo-style spirit)

- **Status:** Plan. Not built. Depends on the v1 slice in [spirit-of-revenge](spirit-of-revenge.md), which is built and awaiting host playtest.
- **Reference:** `refs/inspiration/art/bercerker.png` (mood art only; not shipped; see [ADR-002](../decisions/ADR-002-play-feel-reference.md)).
- **Supersedes:** the v1 non-goal "Susanoo-scale giant spirit" in [spirit-of-revenge](spirit-of-revenge.md) §3. The reference asks for it, so the v1 rule no longer holds.

Tunable values go in `COMBAT_TUNING.revenge` (and a new `COMBAT_TUNING.revengeSpirit` block for the spirit). This doc names keys, not values.

## 1. What the reference asks for

Read from the image, in priority order:

1. **A giant spirit standing behind the hero.** Armored, helmeted, semi-transparent red-crimson energy. It is clearly larger than the hero and sits behind him, not around him.
2. **The spirit mirrors the hero's pose with its own gesture.** In the reference the spirit raises a saber overhead while the hero holds his own.
3. **Flowing translucent cloth.** Sleeves and a cape ribbon off the hero's body in red and white, with a soft trailing edge.
4. **Flame and smoke.** Red fire wisps curl off the spirit's silhouette and the blade. Embers drift up through a dark smoky background.
5. **Glowing eyes and rim light.** The spirit's eyes glow. Edges carry a bright crimson rim, and the interior is see-through.
6. **Ornament.** Fine patterned bands on the armor and cloth, read as glow lines, not painted detail.

What we skip: the pistol and the hero's own costume are not part of the effect. The reference's dark backdrop is a lab/lighting choice, not a revenge effect.

## 2. Decisions

| Decision | Choice | Why | Flip if |
| --- | --- | --- | --- |
| Spirit body | **Blender-built armored body bound to the hero's own skeleton.** A repeatable Blender script generates the armor (helmet, plates, cuirass, bands), transfers weights from the Barbarian body so it deforms with the same bones, and exports one GLB. The runtime plays the hero's own clips on it. | Exact pose match with no bone-copy code. One asset through the existing pipeline. Looks like an armored spirit, not a glowing copy of the hero. | The armor pinches badly at the shoulders or arms in the Stage C screenshot. Then fix the weights in Blender, not in runtime code. |
| Spirit scale | Export at hero scale in meters. The giant size is a runtime root scale set in `COMBAT_TUNING.revengeSpirit`. | Keeps the mesh honest and the scale tunable without re-exporting. | The scaled spirit clips the camera at the normal follow distance. |
| Lag | **Copy the hero's final pose through a short delay buffer** (no second mixer). Heavy pose, spring rig, combo animator and procedural motion change bones and `visualRoot` after the mixer; a second mixer would miss them. | Mirrors the pose as actually shown. Implemented in `feel/revengeSpirit.ts`. | The lag reads as a bug rather than as spirit weight. |
| Generated draft (Meshy) | **Used as the draft input to Blender.** Run by the user with their own `MESHY_API_KEY`. The Blender cleanup (C0) is mandatory and follows the pipeline's fixed order. Raw Meshy output is never shipped. | The pipeline's Step 2. The draft supplies the armor shape; Blender supplies the weights, budget, and rig. | The draft's shape is unusable (not the cleanup). Then model the helmet by hand in Blender. |
| Cloth | Ribbon meshes from the shoulders and back, driven by a simple spring per point, pooled like `BladeSmear`. | Matches the reference's sleeves and cape without cloth simulation. | Ribbons cost too much in the stress scene. |
| Flame and embers | Pooled sprites and particles that rise and drift, reusing the existing dust/impact pool style. | No new system. | Frame budget breaks. |
| Plant | Ground shockwave ring, dust, a crimson flash, and a short camera shake. The spirit rises from behind during the plant. | Makes the plant a visible event, which v1 lacked. | Too busy next to the existing hit feedback. |
| Scale | Spirit is a clear multiple of hero height, placed behind the hero along his facing. Exact value in config. | Reference-led. | Playtest says it blocks the camera. |

## 3. Budget and performance

- The spirit adds one skinned draw (one joined Blender mesh, under 7k triangles, three materials), a delay buffer of bone transforms (preallocated), a few ribbon meshes, and one flame/ember pool. Budget is set against the stress scene (`?scene=stress`), per v1 R10.
- No new runtime dependency (ADR-001). No Blender for the spirit unless §2 flips.
- Transparent layers use additive blending with depth writes off and fixed render order, as in v1.

## 4. Stages

Each stage ends with a screenshot that is compared to the reference, then a host playtest. Later stages do not start until the earlier one passes.

### Stage A: look-dev harness

- **Goal:** a repeatable way to see the effect. Without it, the rest is blind.
- **Work:** a dev-only script that opens `/lab.html` in headless Chromium, forces revenge on through the debug path, and saves screenshots at fixed times.
- **Blocker:** the chrome-devtools MCP is down. A Chromium binary is in the Playwright cache, so the script can drive that instead. Verify the binary runs before building on it.
- **Acceptance:** one command produces three frames (armed, planted, revenge with bare hands) into a known folder.

### Stage B: plant impact

- **Work:** shockwave ring, dust burst, crimson flash, camera shake on the plant. Reuses existing juice, dust pool, and camera trauma.
- **Acceptance:** the plant frame shows the ring and flash; the shake respects reduced motion.

### Stage C0: spirit asset (Blender)

- **Work:** a repeatable script `apps/game/scripts/blender-peak-revenge-spirit.py`, run through `blender-cli.sh` in background mode. It builds the armor procedurally, transfers weights from the Barbarian body, and exports `public/models/revenge/spirit.glb` at hero scale.
- **Budget:** under 7k triangles, per the humanoid lock in [model-creation-pipeline](../art/model-creation-pipeline.md).
- **Ship gate:** the pipeline's Step 5 (GLB export, `gltf-transform inspect`, manifest row with source "own procedural Blender work", no generation disclosure needed). Add a `scale-table.json` entry if the spirit is scaled.
- **Acceptance:** the inspect output shows the expected triangle count and the Barbarian bone names. The GLB loads, and the hero's clips play on it in a scratch scene with no pose errors.

### Stage C: spirit body (runtime)

- **Work:** clone the spirit GLB (`public/models/revenge/spirit.glb`) under a wrapper in the scene, not under the hero mesh. Scale and offset come from `COMBAT_TUNING.revengeSpirit`. Each frame the hero's bone pose is copied into a ring buffer, and the spirit plays the sample `delaySec` old. Translucent crimson shader shared with the aura.
- **Acceptance:** in the screenshot the spirit is clearly larger than the hero, sits behind him from the camera's view, and mirrors his pose with visible lag. The hero's body stays readable through the spirit. Shoulder and arm weights do not pinch. If the armor pinches, fix the weights in Stage C0, not in runtime code.

### Stage D: ribbons and cloth

- **Work:** shoulder and back ribbons with per-point spring, crimson with a soft trailing edge.
- **Acceptance:** ribbons trail on movement and settle when idle; no frame-rate drop in the stress scene.

### Stage E: flame and embers

- **Work:** rising flame wisps off the spirit's silhouette and embers in the air around the hero.
- **Acceptance:** embers and flames read as the reference's fire, without filling the screen.

### Stage F: bare-hand strike feedback

- **Work:** crimson smear and sparks on each bare-hand hit, plus a small hit-stop, so bare hands feel distinct from the saber.
- **Acceptance:** a bare hit is visibly different from a saber hit in the screenshot and the playtest.

### Stage G: spirit saber (optional)

- Only if Stage C reads well. The spirit raises its own saber overhead during the plant hold and sweeps with the hero's bare-hand combo, using the spirit's own hand bone.

## 5. Multi-agent flow

The lead owns the plan, the gates, and the merge. Builders run one stage at a time, in the main tree, on disjoint files. Each stage gets one builder, a reviewer, and the screenshot check.

| Step | Agent | Scope | Output |
| --- | --- | --- | --- |
| 0. Reference analysis | Lead | `refs/inspiration/art/bercerker.png` | §1 above |
| A. Harness | **general-purpose** (investigator + builder) | `apps/game/scripts/` only, plus the debug hook it needs | Three screenshots per run |
| B. Plant impact | **builder** | `apps/game/src/feel/` (new files), one call site in the lab boot | Plant frame matches §4 B |
| C0. Spirit asset | **builder** (Blender) | `apps/game/scripts/blender-peak-revenge-spirit.py` (new), `public/models/revenge/`, manifest row, `scale-table.json` entry | GLB passes the ship gate |
| C. Spirit body | **builder** | `apps/game/src/feel/revengeSpirit.ts` (new), one call site, `COMBAT_TUNING.revengeSpirit` | Frame matches §4 C |
| D. Ribbons | **builder** | `apps/game/src/feel/revengeRibbons.ts` (new) | Stress scene holds frame rate |
| E. Flame and embers | **builder** | `apps/game/src/feel/revengeFlame.ts` (new) | Frame matches §4 E |
| F. Strike feedback | **builder** | `apps/game/src/feel/` (new), `combatFeedback.ts` call site | Bare vs saber visibly distinct |
| Each stage | **reviewer** (`code-review`) and the screenshot | Read-only | Findings and before/after frames |
| Each stage | **user playtest** | `/lab.html` | Keep, retune, or stop |

Rules for the flow:
- Stages run in order. Do not start C before A and B pass.
- A stage that misses its screenshot acceptance is retuned, not merged over.
- Any change to the spirit's scale or to the armored-model option is a decision for the user, not a builder's call.

## 6. Risks

- **The procedural armor may read as cheap.** Stage C0's silhouette check and Stage C's screenshot are the tests; §7 question 2 is the fallback.
- **The headless screenshot may not match the real GPU look.** Treat it as a layout and motion check, not a final look check. The host playtest decides the look.
- **The spirit can clip into the hero or the camera.** Check at Stage C with the follow camera at its normal distance.
- **Frame budget.** Stress scene before and after each stage.

## 7. Confirmed inputs and rules

Confirmed by the user:
- **Scale:** the spirit is about double the hero's height. The value lives in the `COMBAT_TUNING.revengeSpirit` config key, not in this doc.
- **Body:** the spirit is the armored Cossack spirit from the reference, spirit only. The hero is not part of the mesh.
- **Transparency:** the hero must stay visible inside the spirit. The spirit is see-through, so the hero's body reads through it.

Rules that follow from the pipeline ([model-creation-pipeline](../art/model-creation-pipeline.md)):
- **Pipeline order:** reference sheet (Nano Banana) → Meshy draft (user's key) → Blender cleanup in the fixed order → rig → GLB ship gate. Nothing raw goes into `apps/game/public/`.
- **Rig:** bind the spirit to the Barbarian's own skeleton (KayKit Rig_Medium path). Do not invent a second bone set. Confirm the Barbarian's bone names match Rig_Medium before Stage C0.
- **Budget:** 7k triangles, the character-class limit. Record the count after the decimate step.
- **Transparency rule (runtime):** the spirit material is front-face only, with depth writes off and additive blending. Only the rim and ornament glow strongly; the interior stays faint, so the hero is readable. Check this in the Stage C screenshot.
- **Pose:** the Meshy prompt asks for a neutral A-pose, so the armor's rest pose matches the Barbarian's bind pose for weight transfer.
- **Provenance:** the manifest row records Meshy as the generator and Blender cleanup as the step that made it shippable.

### Meshy prompt (for the user to run)

Use the spirit-only reference sheet as the image input for image-to-3D. If you run text-to-3D instead, use this prompt (478 characters; check the current Meshy limit in its UI before you submit):

> Armored spectral warrior, full body, symmetric, neutral A-pose with arms slightly away from the body. Solid opaque plate armor, low-poly stylized, faceted planes, squat heroic proportions. Round helmet with a short crest and a nasal guard, layered shoulder plates, ribbed chest cuirass, wide armored belt, plated sleeves and gauntlets, simple flat ornament panels. Clean readable silhouette. No cape, no cloth, no hair, no weapon, no pistol, no flames, no ground, no background.

Send the raw Meshy file back for the Blender step. Do not copy it into the game folder.

## 8. Open questions

1. Is a giant spirit the intent? The reference says yes, and this plan follows it. Confirm before Stage C.
2. Blender route is the default. If the armor pinches or reads as cheap after Stage C, should we revisit AI mesh generation for the helmet only?
3. Should the spirit's saber (Stage G) be in the first art pass, or after the body reads well?
