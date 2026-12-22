# Kozak model process (experimental sandbox)

> **Status:** Experiment only (2026-12-20 → 21). Not in `AGENTS.md`, asset manifest, or main strip.  
> **Not shipped:** Main hero remains KayKit `Barbarian.glb`.  
> **Related grammar (optional):** [model-creation-pipeline.md](./model-creation-pipeline.md) · [art-direction-brief.md](./art-direction-brief.md).

This file records **what we actually did** for the Kozak body — decisions, paths, and pitfalls — so the next mesh does not relearn the same steps from chat.

## Goal and scope

| Locked | Choice |
| --- | --- |
| Subject | Stout Kozak **body only** (papakha, vyshyvanka, baggy sharovary, sash+belt, boots, huge handlebar mustache) |
| Gear in mesh | **None** — weapons / pouches / beads later as socket props |
| Kit gap | Costume authenticity only; KayKit + recolor would have been enough for gameplay |
| Why generate | User **force generate** as a mesh exercise, not a Hetman replace |
| Runtime | Do **not** replace `Barbarian.glb` until an explicit ship ask |

## Timeline (what happened)

### 0. Kit gap check

- Shipped hero = `Barbarian.glb` + warm-earth identity tint.
- Sourcing already preferred recolor / prop swaps over a new humanoid.
- Verdict: generation was optional; proceeded only after force-generate + subject lock (Cossack only; drop Viking horn ref).

### 1. Reference sheet

- Host refs: `refs/inspiration/play/hero refs/` (Gemini ortho + 3/4 paste; Viking paste skipped for Meshy).
- Sheet prompt via `claude -p --model sonnet --bare` → saved as `…/pipeline/sheet-prompt.txt` and handoff copy.
- Multi-view sheet + ≤6 hex roles drawn (Nano Banana / Gemini image path).
- Palette locked:

| Role | Hex |
| --- | --- |
| Skin | `#E8B89A` |
| Linen | `#E5DED1` |
| Fur / boot | `#5D4037` |
| Crimson | `#8B1E1E` |
| Sash green | `#2E4D32` |
| Mustache / ink | `#1A1615` |

Handoff pack for the host Meshy run: `refs/inspiration/play/hero refs/pipeline/meshy-handoff/` (`MESHY-README.md`, sheet crops, palette, paste prompt).

### 2. Image-to-3D draft

- Host ran Meshy from the approved sheet (user mesh key; credits confirmed in session).
- Raw draft landed as Blender file:  
  `refs/inspiration/play/hero refs/pipeline/meshy-draft/kozak.blend` (mesh object `model`).
- Rule held: **no raw generator file in `apps/game/public/`**.

### 3. Blender cleanup (fixed order)

Batch via `apps/game/scripts/blender-cli.sh` + `blender-peak-mesh-cleanup.py`:

1. Merge by Distance  
2. Decimate toward **7000** tris  
3. Recolorize to ≤6 flat Peak materials  
4. Cut in half + mirror  
5. Degenerate Dissolve + Delete Loose  
6. Shade Smooth by Angle  

Observed on the successful run (later re-run into `refs/work/`):

| Metric | Value |
| --- | --- |
| Pre-decimate | ~31k tris |
| After decimate | 6999 tris |
| After mirror | ~7847 tris |
| Height | scaled to **1.6 m** |
| Output | `refs/work/kozak-clean.glb` |

### 4. Rig (no cross-skeleton retarget)

Peak clips already ship on KayKit **`Rig_Medium`**. Bone names, lengths and rest pose stay KayKit; the **mesh** is fitted to the armature, never the reverse.

**Not used:** Blender “Retarget” / Mixamo-style skeleton A→B. That would fight the shared Rig_Medium clip graph.

#### First bind failed (2026-12-21) — root cause

The first lab Kozak had frozen legs and arms glued to the wrong chains. The exported skin showed most verts on **`neutral_bone`** (~657) + `root`, sparse legs, no arm/hand weights. `neutral_bone` is not a KayKit bone — the glTF exporter adds it for verts with **zero deform weight**. Three stacked causes:

1. **Misaligned bind space.** The old script only shifted feet to the Barbarian floor. The mesh landed at Y ≈ −1…0.6 while bones sat at KayKit heights (hips 0.41, head 1.24).
2. **Pose mismatch.** The Meshy body hangs its arms (A-pose, ~60° below horizontal); Rig_Medium rests in **T-pose** (`upperarm` horizontal at Z 1.107, hands to x ±0.9). Bone heat would weight hanging hands to hips/legs.
3. **Bone heat silently failed for every bone.** `kozak-clean.glb` imports as face soup (905 islands, 4435/4657 duplicated verts — glTF splits at flat-color/normal seams). Even welded or voxel-remeshed, a few **8-vert voxel specks** (stray Meshy fragments) make the heat solve singular → *“failed to find solution for one or more bones”* → **0** weighted verts. Envelope weights still worked, which hid that the heat path was dead.

#### Rebind pipeline (`blender-peak-rig-medium.py`)

1. Import `Barbarian.glb` → keep armature only (`Rig_Medium`); read bone heads for hips / head / upperleg / foot / upperarm.
2. Import `kozak-clean.glb` with **`merge_vertices=True`** → join → `KozakBody`; apply loc/rot/scale.
3. **Proportion fit (uniform):** center XY, feet `min(Z)=0`, then scale so the **neck** (narrowest slice in the 55–75 % height band) lands on the `head` joint. Kozak: neck 1.056 → 1.241, scale **1.176**.
4. **A→T arms:** per side, hand = outermost 15 % of verts; rotate a throwaway armature copy's `upperarm.*` onto the hanging arm, apply as rest, heat-bind, rotate back to KayKit rest, apply the modifier → mesh arms now match the T-pose. The copy is deleted; `Rig_Medium` is untouched.
5. Proportion report + **overlap gate** (mesh AABB must contain `hips` + both `upperleg` heads).
6. **Heat bind via proxy:** voxel remesh (0.015 m) copy → keep largest island → `ARMATURE_AUTO` on the proxy → Data Transfer (`POLYINTERP_NEAREST`) weights onto `KozakBody` → plain `ARMATURE` parent.
7. Normalize all + limit 4 influences.
8. **Weight QA gate** (exit 2, nothing written): unweighted verts ≤ 1 % (these become `neutral_bone`); each chain — leg L/R, arm L/R, spine, head — must dominate ≥ 15 verts.
9. **Smoke pose:** `upperleg.l` / `upperarm.l` rotated → verts must move on the +X side; restore rest.
10. Save `.blend` (optional `PEAK_RIG_BLEND`) → export GLB skins on / anims off.

Result (2026-12-21):

| Check | Value |
| --- | --- |
| Bind bbox (Blender Z-up) | x ±0.977 · y ±0.277 · z **0 … 1.881** (head + papakha; Barbarian without bear hat is 0 … 2.19) |
| Shoulder band @ Z 1.107 | half-width 0.96 (arms horizontal, hand bones to 0.9) |
| Unweighted / `neutral_bone` | **0 / 2879** in Blender; GLB has 23 KayKit joints, no `neutral_bone` |
| Dominant-bone verts (Blender) | head 1096 · spine 475 · chest 118 · hips 35 · hand 194/194 · upperarm 105/104 · lowerarm 73/73 · upperleg 77/77 · lowerleg 33/33 · foot 46/46 · toes 20/20 |
| GLB sanity | weights sum 1.0; no NaN/Inf |
| Smoke | `upperleg.l` moved 451 verts (mean x +0.17); `upperarm.l` 663 (mean x +0.47) |

Crown sits above the plan's 1.45–1.60 guess because Kozak is chibi like KayKit: matching neck, shoulder (~0.94→1.107) and hip (~0.45→0.52) all need ~1.18×. Runtime `fitHeightFeetOnGround` rescales, so bind height does not change in-game size.

### 5. Re-export after GUI paint + experimental lab (2026-12-21)

`blender-peak-kozak-lab-prep.py` no longer re-imports or re-binds. Run it **on the `.blend` from step 4** after a GUI weight-paint pass: normalize (limit 4) → same weight QA + smoke gates → save `.blend` → export GLB. Do not rebuild the `.blend` from the GLB — a glTF round-trip can change bone rest orientations vs KayKit clips.

**Fine weight paint** (sash / sharovary / papakha / mustache under deep bends) remains a **host GUI** pass on that `.blend` when deform looks wrong in the lab.

Lab smoke after rebind: walk alternates legs, arms swing from shoulders with bent elbows, sword sits in the right-hand grip — no lab `weaponSocket` needed.

**Playtest surface — URL body override (any entry):**

| Item | Value |
| --- | --- |
| Param | `?body=kozak` on `/`, `/arena.html`, or `/lab.html` |
| Public mesh | `apps/game/public/models/lab/Kozak.glb` (not under `characters/`) |
| Resolver | `apps/game/src/player/resolveBodyGlb.ts` |
| Default hero | `Barbarian.glb` when `?body=` omitted |
| Lab pad | `/lab.html` = destruction / env experiments (not Kozak-only) |

`createMainCharacter(..., resolveHeroBodyOptions())` — `skipIdentity` when alias set.

Ship gate (manifest + default hero swap) waits for an explicit promote.

## Artifact map

| Path | Role |
| --- | --- |
| `refs/inspiration/play/hero refs/` | Mood / sheet source images |
| `…/pipeline/sheet-prompt.txt` | Locked sheet prompt |
| `…/pipeline/meshy-handoff/` | What to upload to Meshy |
| `…/pipeline/meshy-draft/kozak.blend` | Raw Meshy → Blender (source only) |
| `refs/work/kozak-clean.glb` | Post-cleanup mesh |
| `refs/work/kozak-rigged.glb` | Rig_Medium bind (gated) |
| `refs/work/kozak-rigged.blend` | Bind work file for GUI weight paint |
| `apps/game/public/models/lab/Kozak.glb` | Lab-only public copy |
| `apps/game/lab.html` | Experimental lab entry |
| `apps/game/scripts/blender-cli.sh` | Batch Blender entry |
| `apps/game/scripts/blender-peak-mesh-cleanup.py` | Ordered cleanup |
| `apps/game/scripts/blender-peak-rig-medium.py` | Fit + A→T + gated bind to Rig_Medium |
| `apps/game/scripts/blender-peak-kozak-lab-prep.py` | Gated re-export of the `.blend` after GUI paint |

## Replay commands (sandbox only)

```bash
# Cleanup
export PEAK_CLEANUP_OUTPUT="$PWD/refs/work/kozak-clean.glb"
export PEAK_CLEANUP_TARGET_TRIS=7000
./apps/game/scripts/blender-cli.sh -b \
  "refs/inspiration/play/hero refs/pipeline/meshy-draft/kozak.blend" \
  --python apps/game/scripts/blender-peak-mesh-cleanup.py

# Rig (exit 2 = a gate failed; nothing written)
export PEAK_RIG_MESH_GLB="$PWD/refs/work/kozak-clean.glb"
export PEAK_RIG_SOURCE="$PWD/apps/game/public/models/characters/Barbarian.glb"
export PEAK_RIG_OUTPUT="$PWD/refs/work/kozak-rigged.glb"
export PEAK_RIG_BLEND="$PWD/refs/work/kozak-rigged.blend"
./apps/game/scripts/blender-cli.sh -b --python apps/game/scripts/blender-peak-rig-medium.py
cp refs/work/kozak-rigged.glb apps/game/public/models/lab/Kozak.glb

# After a GUI weight-paint pass on the .blend (gated re-export)
export PEAK_KOZAK_OUT="$PWD/refs/work/kozak-rigged.glb"
./apps/game/scripts/blender-cli.sh -b refs/work/kozak-rigged.blend \
  --python apps/game/scripts/blender-peak-kozak-lab-prep.py
cp refs/work/kozak-rigged.glb apps/game/public/models/lab/Kozak.glb
```

## Lessons

1. **Force generate ≠ ship.** Keep drafts under `refs/` until promote.
2. **Body-only** avoids baking gear that should be sockets.
3. **Order of Blender ops is load-bearing** — weld before decimate; color before mirror.
4. **Share Rig_Medium** instead of inventing a new skeleton or retargeting Mixamo onto Peak clips.
5. **Mirror after decimate** can push tris slightly over the 7k target — document the real count.
6. **Bone heat is a draft** — expect weight paint on soft costume volumes.
7. Kozak body via **`?body=kozak`** on any entry; env/destruction experiments live on **`/lab.html`**.
8. **`neutral_bone` in a skinned GLB = unweighted verts.** Gate on it before export, not in the lab.
9. **Bone heat fails silently on generator meshes** — weld on import, heat a voxel proxy (largest island only), transfer weights.
10. **Match the rig's rest pose** (T-pose for Rig_Medium) and fit mesh landmarks (neck / shoulder / hip) to joints, not total height.

## If promoting later

1. GUI weight-paint on `kozak-rigged.blend` + lab bend test.  
2. `gltf-transform inspect` → ship path under `characters/` (not `lab/`).  
3. Manifest row + scale-table / height if needed.  
4. Swap default load path only when asked.  
5. Props (shablya, etc.) as separate meshes + hand sockets.
