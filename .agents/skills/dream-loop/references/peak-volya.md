# dream-loop × Volya (Peak Game)

Upstream: [achimala/dream-loop](https://github.com/achimala/dream-loop). Read **one** of `plus-mode/workflow.md` or `pro-mode/workflow.md` first, then apply this overlay for `@peak/game`.

## Subscription default

Cursor has no ChatGPT Plus/Pro signal. Unless the user says **Pro workflow**, use **`references/plus-mode/workflow.md`**.

## Working folder

- Use repo-root `.dream-loop/` (gitignored). `target.png`, critic notes, before/after captures.
- Do not commit loop artifacts.

## Capture live frame

1. `turbo run dev` → game on **http://localhost:3500** ([PORTS.md](../../../../docs/architecture/ports.md)).
2. Screenshot via **agent-browser** or Computer Use — same resolution/aspect each round.
3. Store as `.dream-loop/live-NNN.png`. Critic compares to `target.png` (vision subagent / `Task` explore).

Teardown: follow `.cursor/rules/dev-teardown.mdc` (vite + agent-browser Chrome).

## Locks (do not “fix” away for fidelity)

- **Scale:** `CONFIG.world` — 1 unit = 1 m; ADR-003 rest scale for juice.
- **Look:** [lighting-and-atmosphere.md](../../../../docs/art/lighting-and-atmosphere.md), [ground-and-vegetation.md](../../../../docs/art/ground-and-vegetation.md) — golden-hour sun, autumn palette, fog grade already tuned.
- **Performance:** party-of-10, ~60 FPS — no heavy post stacks, no unbounded particles for a screenshot win.
- **Scope:** dream-loop polishes **lighting, materials, layout, atmosphere** — not new combat systems unless user asked.

## Target image prompts (Peak)

Prompt image model for **in-engine WebGL screenshot**, not concept art:

- Mention: three.js, KayKit-style proportions, warm earth, soft fog, Ukrainian steppe hub strip, high follow camera framing if relevant.
- If improving existing build: feed latest `live-NNN.png` as edit reference so the target is an **upgrade**, not a genre swap.

Sheet step for **new meshes** still follows [model-creation-pipeline.md](../../../../docs/art/model-creation-pipeline.md) (Claude sheet prompt → Nano Banana).

## 3D assets inside the loop

- **Blockout / fix mesh:** `mcp-for-blender` when MCP connected; else `blender-cli.sh`.
- **New creature/prop draft:** Meshy or **`trellis-2`** on GPU host → mandatory cleanup scripts.
- **Ship:** manifest + copy to `apps/game/public/` — dream-loop does not bypass gates.

## Exit criteria

- Critic: layout, value, palette, and read at **game scale** match `target.png` within agreed tolerance.
- No new linter/type errors; dev server still runs.
- User playtest spot-check if the loop touched player-facing materials or LOD.