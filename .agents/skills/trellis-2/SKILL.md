---
name: trellis-2
description: >
  Image-to-3D draft meshes via Microsoft TRELLIS.2 (4B, PBR GLB). Use on a Linux CUDA host for
  hero props or creatures, then mandatory Peak Blender cleanup and manifest — never ship raw output.
  Not for in-browser inference (macOS dev machine is usually wrong host).
---

# TRELLIS.2 (Peak handoff)

Microsoft **image-to-3D** model: [microsoft/trellis.2](https://github.com/microsoft/trellis.2) · weights [TRELLIS.2-4B](https://huggingface.co/microsoft/TRELLIS.2-4B) · MIT.

## What it is

- **4B** DiT; **O-Voxel** sparse structure; open surfaces and PBR (base color, roughness, metallic, opacity).
- **Input:** one reference image (concept, ortho sheet cell, or turntable frame).
- **Output:** textured mesh → export **GLB** (high poly; 512³–1536³ depending on settings).
- **Requires:** Linux (tested upstream), NVIDIA **≥24 GB** VRAM, conda env from repo `setup.sh`.

Peak dev is often **macOS + browser three.js** — treat TRELLIS as an **offline draft generator** on a Linux GPU box (or cloud), not part of `turbo run dev`.

## When to use (Peak)

- Custom prop, creature, or kit gap where CC0 packs and KayKit do not fit ([model-creation-pipeline.md](../../../docs/art/model-creation-pipeline.md)).
- You already have an approved **multi-view or hero sheet** (Nano Banana / user refs) — same front door as Meshy.
- You need **PBR-ish** draft geometry to sculpt down, not a final stylized flat-palette character.

**Skip TRELLIS** when KayKit/Quaternius/Kenney covers the role, or when the user has no GPU host (use Meshy MCP / manual blockout instead).

## Peak pipeline (always)

```
sheet / ref image
  → TRELLIS.2 run (Linux) → draft.glb
  → Blender: blender-peak-mesh-cleanup.py order (weld → tri budget → flat palette → mirror → topo)
  → optional Rig_Medium only if humanoid fits KayKit path (see kozak-model-process.md)
  → manifest row (source.kind = ai_generated + tool id)
  → apps/game/public/… + threejs-gltf-loading import check
  → host playtest at scale-table height
```

Raw TRELLIS GLB in `public/` is **forbidden** — same rule as Meshy.

## Stylization conflict

TRELLIS favors **rich PBR**. Peak strip uses **warm autumn, flat/atlas language** ([art-direction-brief.md](../../../docs/art/art-direction-brief.md), [lighting-and-atmosphere.md](../../../docs/art/lighting-and-atmosphere.md)). Expect a **recolor / decimate / bake-down** pass in Blender, not direct runtime materials.

Default character tri budget ≈ **≤7k** (KayKit band). TRELLIS exports are orders of magnitude higher until cleanup.

## Operator minimal example (off-repo)

On the GPU machine, after upstream install:

```python
# From microsoft/trellis.2 example.py — run only on approved GPU host
from PIL import Image
from trellis2.pipelines import Trellis2ImageTo3DPipeline
pipeline = Trellis2ImageTo3DPipeline.from_pretrained("microsoft/TRELLIS.2-4B")
pipeline.cuda()
mesh = pipeline.run(Image.open("refs/work/hero-sheet-front.png"))[0]
# Export GLB via o_voxel.postprocess.to_glb per upstream README
```

Copy resulting GLB into repo `refs/work/` (gitignored payloads OK); do not commit multi‑MB drafts unless user asks.

## Agent rules

1. Confirm user has **Linux + 24GB GPU** (or approved remote) before suggesting install.
2. Bill GPU time; one image → one draft unless user approves batch.
3. Pair with **`mcp-for-blender`** or **`blender-cli.sh`** for cleanup — never skip.
4. Record provenance: `microsoft/TRELLIS.2-4B`, input image path, cleanup scripts version.

## References

- [model-creation-pipeline.md](../../../docs/art/model-creation-pipeline.md)
- [three-d-pipeline.md](../create-game-assets/references/three-d-pipeline.md)