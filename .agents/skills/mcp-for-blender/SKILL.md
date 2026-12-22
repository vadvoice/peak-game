---
name: mcp-for-blender
description: >
  Control Blender via the mcp-for-blender MCP server (live scene ops, modeling, export). Use for
  interactive DCC work when Blender is open; pair with Peak batch scripts for repeatable mesh
  cleanup. Not a substitute for docs/art/model-creation-pipeline.md ship gates.
---

# MCP for Blender (Peak)

Third-party MCP bridge: [ahujasid/mcp-for-blender](https://github.com/ahujasid/mcp-for-blender) (PyPI `mcp-for-blender`, formerly `blender-mcp`). Not affiliated with Blender Foundation.

## What it is

- **MCP server** (`uvx mcp-for-blender`) talks to a **Blender addon** (socket server while Blender runs).
- LLM can create/edit objects, materials, run operators, export — prompt-assisted modeling.
- **GPL-3.0** (server/addon). Generated meshes still need Peak provenance in `docs/art/asset-manifest.json`.

## When to use (Peak)

| Situation | Tool |
| --- | --- |
| Repeatable cleanup, Rig_Medium bind, Kozak gates | `apps/game/scripts/blender-cli.sh` + `blender-peak-*.py` — [kozak-model-process.md](../../../docs/art/kozak-model-process.md) |
| Exploratory blockout, manual fixes, one-off export tweaks | **This MCP** (if connected) |
| Image-to-3D draft intake | `trellis-2` or Meshy → then **batch cleanup order**, not raw GLB ship |

Load **`create-game-assets`** for brief/manifest; **`threejs-gltf-loading`** after export to `apps/game/public/`.

## Host setup (user-owned)

Do not run installers unless the user asks. Point them here:

1. `curl -LsSf https://www.mcp-for-blender.com/install.sh | sh` (macOS/Linux) or `uvx mcp-for-blender setup`.
2. **Cursor:** Settings → MCP — command `uvx`, args `["mcp-for-blender"]`. [Install deeplink](https://cursor.com/link/mcp%2Finstall?name=blender&config=eyJjb21tYW5kIjoidXZ4IG1jcC1mb3ItYmxlbmRlciJ9). If `spawn uvx ENOENT`, use full path from `which uvx`.
3. Quit Cursor fully, reopen, **open Blender** (addon starts server).
4. Run **only one** MCP client instance for Blender (Cursor *or* Claude Desktop, not both).

Local batch Blender without MCP: `brew install --cask blender` — `apps/game/scripts/blender-cli.sh` resolves the app.

## Agent rules

1. **Cleanup order is load-bearing** — weld → decimate/budget → materials → mirror → topology → rig. See [model-creation-pipeline.md](../../../docs/art/model-creation-pipeline.md). MCP ops must not skip ahead of `blender-peak-mesh-cleanup.py` semantics.
2. **Units:** 1 Blender unit = 1 m for Peak (`CONFIG.world`). Z-up export → glTF Y-up; verify height with `fitHeight*` / scale-table after import.
3. **Ship path:** export **GLB** to `refs/work/` or staging, then copy into `apps/game/public/` after manifest row + QA. No Draco unless loader path is verified.
4. **Prefer MCP for** iterative modeling; **prefer CLI scripts for** the same cleanup on every asset.
5. When both MCP tools and shell are available, use MCP for scene inspection/edits; use `blender-cli.sh` for checked-in automation the repo already owns.

## References

- Upstream README: https://github.com/ahujasid/mcp-for-blender
- Peak mesh pipeline: [model-creation-pipeline.md](../../../docs/art/model-creation-pipeline.md)