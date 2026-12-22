# Model creation pipeline (browser)

> **Status:** Designed (2026-12-20). Quality lock for AI-assisted mesh production. Runtime still ships KayKit / Quaternius / Kenney first; this file owns the **ordered cleanup + ship gate** when a new mesh is generated.  
> **Art lock:** [art-direction-brief.md](./art-direction-brief.md) — squat heroic silhouettes, warm autumn, no ink outlines.  
> **Sourcing / ship:** [asset-sourcing.md](./asset-sourcing.md) · [asset-manifest.json](./asset-manifest.json) · [`scale-table.json`](../../packages/game-config/src/scale-table.json).  
> **Runtime load:** [ADR-001](../decisions/ADR-001-tech-stack.md) three.js r187 · `threejs-gltf-loading` · ADR-003 rest scale.  
> **Motion after mesh:** [animation-principles.md](../animation/animation-principles.md) · KayKit Rig_Medium matrices.  
> **Play ref (local):** `refs/inspiration/play/model creation.mp4` — ~47 s vertical reel. Map the **process**, not the kitsune, Roblox studs, or third-party CTA.  
> **Host tools (straight path):** prompt via terminal `claude -p --model sonnet` (Sonnet medium); draw sheet via **Nano Banana** (`NANO_BANANA_API_KEY`); mesh draft + optional reference API keys stay **user-supplied**.

## Host tool map (Peak)

Do not invent ChatGPT / OpenAI for the sheet. The reel’s “Claude writes → image model draws” becomes:

| Step | Who / what | How |
| --- | --- | --- |
| Refs | User (images) + optional **reference** API key when set | User owns the key; agent uses env when present |
| Sheet **prompt** | Claude Sonnet medium | Terminal: `claude -p --model sonnet` (print mode). Host Claude auth — no key in repo |
| Sheet **draw** | Nano Banana | `NANO_BANANA_API_KEY` (already on host). Fallback `GEMINI_API_KEY` → model `gemini-2.5-flash-image` unless `GEMINI_IMAGE_MODEL` overrides. Prefer Nano Banana MCP/REST over Cursor GenerateImage when the key works |
| Mesh draft | Meshy (or equiv.) · optional **TRELLIS.2** on Linux CUDA ≥24GB | User **mesh** key (`MESHY_API_KEY` when exported); TRELLIS = offline GPU host — skill `trellis-2` |
| Blender ask text | Same Claude CLI | Ordered cleanup prompt from this doc |
| Ship | Agent + host playtest | GLB → manifest → scale-table |

Never print key values. Personal store names: `peak-game-env-api-keys.md`.

### Agent skills (`.agents/skills/`)

| Skill | Role in this pipeline |
| --- | --- |
| `trellis-2` | Optional **image→3D** draft on a Linux CUDA host (alternative to Meshy) |
| `mcp-for-blender` | Interactive Blender edits via MCP when the addon is connected |
| `blender-peak-*.py` | **Repeatable** cleanup / Rig_Medium — prefer over ad-hoc MCP for ship gates |
| `create-game-assets` | Manifest, brief, provenance |
| `dream-loop` | Visual polish loop (screenshot vs target) — not a mesh shortcut; see `references/peak-volya.md` |

Runtime stays **browser-only** (`apps/game`); nothing in this table runs inside the Vite bundle.

## What you see in play

| Layer | Where | Owner |
| --- | --- | --- |
| Shipped mesh | `apps/game/public/…` GLB | Manifest + copy-in |
| World scale | `fitHeight*` / `placeProp` / `CONFIG.world` | scale-table |
| Juice scale | `captureRestScale` → squash from rest | ADR-003 |
| Humanoid clips | KayKit Rig_Medium mixer | Verb matrices |
| Materials / light | Stylized atlas + golden-hour sun | Lighting doc |
| Provenance | `asset-manifest.json` row | Every shipped file |

This pipeline does **not** replace KayKit Adventurers for the Hetman / squad. Use it for **gaps**: unique props, fauna variants, one-off creatures, or a kit piece that does not exist in CC0 packs.

## Why generated meshes look cheap in a browser

The reel’s thesis: **image-to-3D is a draft**, not a shippable asset. The directed version uses the **same generator**. The difference is a **fixed cleanup order** and a **runtime budget** decided before Blender opens.

Cheap tells on a WebGL strip:

1. Raw Meshy/Tripo/etc. mesh lands in `public/` — 50k–200k+ tris, duplicate verts, torn UV islands.
2. Smooth PBR gradients fight Peak’s flat / atlas language and blow texture memory.
3. Asymmetry left in: decimate then paint → one side drifts from the other.
4. Bones land on non-manifold faces → tails / ears explode on bend.
5. Export targets Roblox / Unity FBX with studs or unit mismatch; browser gets wrong scale and no `AnimationMixer` clips.
6. No manifest / scale-table / rest-scale capture → floater, wrong height, juice resets to `(1,1,1)`.

## What the reference teaches

The reel is a **character-production lecture** that happens to use a nine-tailed kitsune and Roblox. Peak maps the **steps**, not the studs, the CTA, or the creature.

| Beat (~s) | On-screen rule | Principle |
| --- | --- | --- |
| 0–3 | “Regular” low-poly creature showcase | Target look = **faceted, readable silhouette**, not photoreal |
| 4–10 | **Step 1:** send Claude **reference images** → Claude writes the prompt → image model draws a **multi-view sheet** | Peak: `claude -p --model sonnet` → **Nano Banana** sheet (not ChatGPT) |
| 10–13 | Sheet includes orthos + head/tail/paw callouts + **hex palette** | Palette is a first-class lock (reel: 6 flat colors) |
| 13–16 | **Step 2:** make it 3D (Meshy or similar). **Raw file too heavy** for the target platform | Generator output is always over-budget |
| 16–21 | **Step 3:** connect Claude → Blender; run ops **in this order** | Order is the product |
| 21–23 | Merge duplicate points so nothing tears | Weld before reduce |
| 23–27 | Reduce to **7,000** tris; repaint in **six flat colors** | Hard tri + color caps |
| 27–29 | Mirror one half for symmetry | Symmetry after color |
| 29–32 | Fix bad faces so it bends cleanly | Topology before rig |
| 32–36 | **Step 4:** ~20 bones; animate all appendages (nine tails) | Rig only after cleanup; secondary motion on soft parts |
| 36–39 | **Step 5:** port to target platform (reel: Roblox + studs) | Export for **the real runtime** |
| 39–44 | Save the whole path as project notes | Repeatable notes under `docs/art/` (experimental runs stay out of AGENTS until promoted) |

Exact Blender ask from the reel (keep order):

1. **Merge by Distance**
2. **Decimate to 7,000 triangles**
3. **Recolorize with 6 flat colors**
4. **Cut in half and mirror**
5. **Degenerate Dissolve + Delete Loose**, then **Shade Smooth by Angle** (spoken: fix bad faces)

## Game adaptation (do not paste Roblox)

Peak is **browser three.js r187** on a compact stylized strip, party-of-10, high follow cam. Drop platform chrome; keep the grammar.

| Keep from the reel | Drop / replace for Peak |
| --- | --- |
| Multi-view sheet + locked hex palette before 3D | Kitsune identity, Roblox studs, social CTA |
| Image-to-3D as **draft only** | Shipping the raw generator GLB |
| Fixed Blender order: weld → budget → flat color → mirror → cleanup → rig | Random “optimize” buttons out of order |
| ~7k tri character budget (matches KayKit ~4–7k) | Roblox import / stud material pass |
| Bones after manifold cleanup; animate soft appendages | Inventing a second humanoid rig when KayKit Rig_Medium fits |
| Package as reusable process notes | Committing API keys or third-party brand names into player-facing copy |

### Browser-specific nuances

| Topic | Nuance |
| --- | --- |
| **Units** | 1 unit = 1 m (`CONFIG.world`). After import, `fitHeight*` / scale-table — never “looks right in Blender” alone. |
| **Format** | Ship **GLB** (glTF 2.0). Prefer no Draco unless the loader path is already wired and verified. |
| **Materials** | Prefer tiny palette / vertex color / small atlas over 2k PBR sets. Match warm-earth brief; avoid cold neon and ink outlines. |
| **Flat vs smooth** | Reel’s faceted read is intentional. `Shade Smooth by Angle` keeps large planes flat and softens only gentle bends — do not auto-smooth everything. |
| **Draw cost** | One character ≈ KayKit band (**≤ ~7k tris** default). Props/fauna: lower unless the silhouette needs teeth. Party + hostiles + foliage share the frame. |
| **Textures** | Downsample toward **256 / 128** when many instances; power-of-two; sRGB only for color maps. |
| **Clones** | Skinned clones need `SkeletonUtils.clone` — shared skeleton = frozen clones (`threejs-gltf-loading`). |
| **Motion** | Root motion off; Rapier owns translation. Appendage chains sell follow-through ([animation-principles.md](../animation/animation-principles.md)). |
| **Humanoids** | Default path remains **KayKit Adventurers + Rig_Medium**, not Meshy. Retarget or recolor before generating a new body. |
| **AI provenance** | Manifest `source.kind` must record generation tool + that the mesh was cleaned in Blender (Steam / disclosure later). |

### Peak tri / color budgets (starting locks)

| Asset class | Tris (target) | Color / texture |
| --- | --- | --- |
| Hero / ally / hostile humanoid | Prefer **KayKit** (~4–7k); generated body only if kit gap is real → **≤ 7k** | Existing atlas + warm recolor; do not force 6-color paint over KayKit UVs |
| Unique creature / fauna hero mesh | **≤ 7k** (reel default); simple fauna can sit **2–5k** | **≤ 6** flat role colors unless atlas justified |
| Interactable prop | **≤ 1.5k** typical; smashables cheaper | Flat or small atlas |
| Distant proxy | Instance / billboard / very low | Non-solid when appropriate |

Tune numbers in this doc when host playtest shows a real FPS cliff — do not raise the ceiling “just in case.”

## Pipeline (ordered)

```text
user refs (+ optional reference API)
  → claude -p --model sonnet  →  sheet image prompt (+ hex palette)
  → Nano Banana (NANO_BANANA_API_KEY)  →  multi-view sheet PNG
  → Meshy via user MESHY_API_KEY  →  heavy draft (not public/)
  → claude -p --model sonnet  →  Blender cleanup ask (fixed order)
  → rig + clips (or Rig_Medium)
  → GLB → apps/game + manifest + scale-table + rest scale
  → follow-cam check
```

### Step 1 — Reference sheet

1. Gather 3–6 refs that lock **silhouette, markings, and material feel** (not six unrelated styles). Optional reference API: only if the user has exported that key.
2. Write the sheet prompt with terminal Claude (Sonnet medium), not an in-chat guess when a clean prompt file is needed:

   ```bash
   claude -p --model sonnet --bare "$(cat <<'EOF'
   Write one image prompt for a low-poly game model reference sheet.
   Include: 3/4, front, back, L/R, head close-ups, modular part callouts, ≤6 flat hex colors.
   Subject: <describe>. Art locks: warm autumn stylized 3D, squat readable silhouette, no ink outlines, no neon.
   Output: prompt text only.
   EOF
   )"
   ```

3. Draw the sheet with **Nano Banana** (`NANO_BANANA_API_KEY`). On 429 / quota: stop — do not hop models or burn retries unless the user asks. Fallback: `GEMINI_API_KEY` + `gemini-2.5-flash-image`.
4. Lock a **hex palette** (reel: six roles). Respect art-brief negatives.
5. Approve the sheet at **game-scale read** (high follow cam) before paying for 3D.

### Step 2 — Image-to-3D draft

1. Run Meshy (or equivalent) from the sheet / hero view when the user’s **mesh** key is available (`MESHY_API_KEY`). If unset, stop and ask — do not invent a key.
2. Treat output as **disposable**. Expect: duplicate verts, non-manifold edges, over-smooth normals, huge tris, messy UVs.
3. Do **not** copy the raw file into `apps/game/public/`.

### Step 3 — Blender cleanup (Claude CLI ask or manual)

Prefer generating the Blender instruction block with the same `claude -p --model sonnet` call, pasting the ordered list below. Run **exactly** in order. Skipping ahead re-breaks earlier work.

| # | Op | Why |
| --- | --- | --- |
| 1 | Merge by Distance | Stops tears after decimate |
| 2 | Decimate to budget | Browser frame budget |
| 3 | Recolorize ≤ 6 flat roles | Style lock + cheap materials |
| 4 | Cut half + Mirror | Symmetry after paint |
| 5 | Degenerate Dissolve + Delete Loose | Remove zero-area / orphan geo |
| 6 | Shade Smooth by Angle | Faceted read with clean bends |
| 7 | (Spoken) Fix bad faces | Manifold + deform-friendly topology before bones |

Agent automation (Blender MCP / script bridge) is fine **only** if it preserves this order and reports tri count after step 2.

### Step 4 — Rig and motion

| Case | Path |
| --- | --- |
| Humanoid fits KayKit proportions | Prefer **Rig_Medium** + existing verb matrices; do not invent a parallel bone set |
| Unique creature / multi-tail / non-human | Custom armature after cleanup; keep bone count modest (reel ~20 for a complex creature) |
| Soft appendages | Chain bones + clips that sell overlap (tails, ears, cloth) — same principle as animation-principles follow-through |

Export clips named for the mixer; document new verbs in the right matrix if they become gameplay.

### Step 5 — Browser ship gate (replaces “port to Roblox”)

1. Export **GLB**, meters, applied transforms, no leftover Mirror/Decimate modifiers.
2. `npx @gltf-transform/cli inspect` — tris, extras, texture sizes, clip list.
3. Copy into `apps/game/` public path used by the feature.
4. Add **`docs/art/asset-manifest.json`** row (source tool, license/generation note, technical checks).
5. Add / update **`scale-table.json`** + `CONFIG` height if it is a scaled prop/actor.
6. Runtime: `fitHeight*` / `mountSolid` as required; `captureRestScale` before juice.
7. Playtest at the follow cam: silhouette, foot plant, bend without exploding geo, memory OK with party on screen.

### Step 6 — Record what worked

When a force-generate run succeeds, capture paths, tri counts, and gotchas in a dedicated doc (experimental only until ship). Keys stay out of the repo (personal env notes only).

## Why villages… (cheap vs directed)

| Cheap | Directed |
| --- | --- |
| One prompt → Meshy → drop in scene | Sheet → draft → ordered cleanup → budget → rig → GLB ship gate |
| “Looks fine in the generator UI” | Looks right at Peak scale under golden-hour light |
| New humanoid rig per character | KayKit Rig_Medium when possible |
| Stud / marketplace material language | Warm autumn stylized materials |

## Acceptance (host)

1. Raw generator file is **not** in `apps/game/public/`.
2. Character-class mesh sits near **≤ 7k tris** unless a documented exception exists.
3. Palette reads as flat roles or approved atlas — not noisy AI gradient soup.
4. Symmetry holds on markings after mirror.
5. Bend test: extremities deform without holes (tails/ears/jaw).
6. In-engine height matches scale-table; squash restores via rest scale.
7. Manifest row exists; AI/generation provenance filled.

## Agent checklist

1. Read this file before generating or cleaning a mesh for Peak.
2. Prefer sourcing an existing CC0 kit ([asset-sourcing.md](./asset-sourcing.md)) over generation.
3. Never reorder Blender cleanup; never ship raw image-to-3D.
4. Humanoids → KayKit path first.
5. Do not import the play-ref video into `apps/game/`.
6. Do not print or commit API keys. Sheet draw = Nano Banana; prompts = Claude CLI Sonnet; mesh + reference keys stay user-supplied.

## Sources

- Local reel: `refs/inspiration/play/model creation.mp4` (gitignored under play refs).
- Peak stack: [ADR-001](../decisions/ADR-001-tech-stack.md), [ADR-003](../decisions/ADR-003-visual-scale-juice.md).
- Related: `create-game-assets`, `threejs-gltf-loading`.
