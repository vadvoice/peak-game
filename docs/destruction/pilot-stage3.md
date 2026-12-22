# Destruction pilot — Stage 3 prompt (collapse)

> **Status:** Ready after Gate 2 (oak fell + barrel shatter wired in `/lab.html`).
> **Use:** paste everything under "Prompt" into a new agent chat (orchestrator).
> **Parent:** [destruction-pilot-prompt.md](./pilot.md) locked decisions 1–12.
> **Do not** start Stage 4 (measure/batch) or strip work. **Do not** commit unless the user asks.

## Prompt

You are the orchestrator finishing **Stage 3 (collapse)** of the Peak Game destruction pilot.
Workspace: `/Users/vashevchenko/Projects/lab/peak-game`

### Read first

- `docs/destruction/pilot.md` (locked decisions; Stage 3; Gate 3; checks at every gate)
- `.agents/skills/prototype-fast/SKILL.md`
- `.agents/skills/verify-and-stop/SKILL.md`
- `packages/game-config/src/types.ts` — `SupportGraphJson`, `BreakPiece`, `DestructionPilotConfig`
- `packages/game-config/src/config.ts` — `CONFIG.destructionPilot` (`collapseReleasesPerFrame` 6, stagger **0.3–0.8 s**)
- `apps/game/public/data/destruction/wall.support.json` (10 pieces + adjacency; already loaded in lab)
- `apps/game/public/data/destruction/support-graph.schema.json`
- `apps/game/src/lab/destruction/placePilotProps.ts` (wall is **static** visual + `addSeatedCollider` today)
- `apps/game/src/lab/destruction/boot.ts`
- `apps/game/src/world/debrisPool.ts` (`spawnAuthoredChunks`, GROUND|DEBRIS, settle→sleep)
- `apps/game/src/world/shatterProp.ts` / `fellTree.ts` (patterns only — do not rewrite unless one-line bug)
- Scale-table `prop-destruction-wall-*` rows (HP already set for wall piece kinds)

### Context — Gate 2 shipped

| Piece | Status |
| --- | --- |
| Oak | `createFellTree` @ (−7, 3); hinge fall; stump; combat + reset |
| Barrel | lab `ShatterBarrel` + `createShatterProp` → 5 cuboid chunks |
| Wall | Quaternius section at `(0, 0, 12)`; meshes + solid colliders; **not hittable**; graph JSON fetched but unused for collapse |
| Debris | pool 48; authored chunks + plank burst |
| Strip | untouched |

Host playtest note: walls not destructible yet — that is this stage.

### Locked decisions that bind Stage 3

4. *(Superseded 2026-12-23 by the load rule: [pilot.md](./pilot.md) rule 4. The adjacency and helper names below are history.)* Support rule v1 = **reachability**. Piece stands iff BFS from any **still-intact grounded** piece reaches it. No material attenuation. Adjacency from authored JSON only (no spatial hash).
5. Collapse **staggered by graph distance from the break** over ~0.3–0.8 s (`collapseStaggerSecMin/Max`), with **per-frame release cap** (`collapseReleasesPerFrame` = 6).
2 / 6 / 7 / 8. Debris = cuboids (convex only if cuboid wrong); one pool; GROUND (+ DEBRIS) only — never characters; settle timer → sleep/disable.
10. Plain meshes; hide with `visible=false`, not zero-scale. No BatchedMesh yet (Stage 4).
11. Break state uses `BreakPiece`-shaped fields (`id`, `hp`, `state`, `fallDir`, `seed`).
12. Tunables in `config.ts`; HP in `scale-table.json`; new shipped paths → `asset-manifest.json`.

### GOAL

Lab-playable **structural collapse** on the pilot wall. Chop a piece → unsupported islands release as debris (staggered). Prove support-graph feel.
No Stage 4 stress layout. No strip. No commit unless asked.

### Orchestration

1. **Agent 3A (graph + tests)** — pure `supportGraph.ts` + smoke checks. Owns graph only.
2. **Orchestrator (or Agent 3B)** — wire wall into lab using the graph + debris pool. Shared files: `placePilotProps.ts`, `boot.ts`, scale-table only if HP/mapping blocks.
3. Fresh **read-only reviewer** on the Stage 3 diff.
4. Gate 3 checks → **STOP** and ask user to playtest. Do not start Stage 4.

At most 3 subagents. Parallel only when file ownership does not overlap.

---

### Agent 3A brief — `supportGraph` (pure TS)

**YOU OWN**

- `apps/game/src/world/supportGraph.ts` (new)
- Optional: `apps/game/src/world/supportGraph.test.ts` (or a tiny node/vitest smoke if the repo already has a pattern — prefer one assert-based self-check or vitest next to existing tests)

**Do NOT edit:** lab/*, debrisPool, fellTree, shatterProp, config/types/validate unless orchestrator asks (prefer no type churn — `SupportGraphJson` already exists).

**REQUIREMENTS**

1. Pure TypeScript: **no** `three` / Rapier imports.
2. Load/accept `SupportGraphJson` (pieces + undirected adjacency).
3. API (names flexible, keep small):
   - Build adjacency index from JSON.
   - `removePiece(id)` / mark broken → recompute which pieces are still supported.
   - `unsupportedAfterRemove(id)` or `takeUnsupported()` returning piece ids that lost reachability from any intact grounded piece.
   - Stagger helper: given break origin + unsupported set, assign release delay by **BFS distance from the break** clamped into `collapseStaggerSecMin..Max` (orchestrator may pass CONFIG values).
4. Script / unit checks (must pass):
   - Remove a **top** (ungrounded) piece → only that piece falls; base stays.
   - Remove a **base** grounded piece that others rest on → upper island(s) fall.
   - Split into **two islands** when a linking piece breaks.
   - Remove the **last grounded** piece → everything unsupported falls.
5. Report API + test evidence ≤15 lines.

**CHECKS:** types for your file; run the four scenarios; no lab wire yet.

---

### Orchestrator / Agent 3B brief — wall wire

**YOU OWN (wire)**

- `apps/game/src/lab/destruction/placePilotProps.ts`
- `apps/game/src/lab/destruction/boot.ts` (only if needed for combat/reset/SFX)
- `apps/game/src/world/collapseWall.ts` (new — recommended adapter: piece Damageables + release queue; keeps lab thin)
- `packages/game-config/src/scale-table.json` only if a piece lacks HP / wrong `breakProfile`
- `docs/art/asset-manifest.json` only if a new path appears (unlikely)

**Do NOT rewrite** `supportGraph.ts` unless a one-line bug blocks. Prefer calling its API.
**Do NOT** touch strip / oak / barrel behavior beyond registering wall targets + shared reset/debris clear.

**WIRE STEPS**

1. Replace static wall loop with a **collapse wall** controller:
   - Same pose `(0, 0, 12)`; same `wall.support.json`.
   - Each piece = mesh + seated/box collider from matching `prop-destruction-wall-*` scale-table row (map asset → collider id).
   - Each intact piece is a `Damageable` (per-piece smash bounds — not whole-wall AABB). HP from scale-table.
2. On piece kill:
   - Hide mesh (`visible=false`); remove its collider.
   - Ask `supportGraph` which pieces are now unsupported.
   - Queue releases: stagger by distance from break (`collapseStaggerSec*`); release ≤ `collapseReleasesPerFrame` per update.
3. On release of a piece:
   - Hide intact piece; spawn **cuboid debris** via `DebrisPool.spawnAuthoredChunks` **or** a minimal one-chunk authored spawn (halfExtents from scale-table box) with impulse along hit / fall-away dir.
   - Wall pieces are whole Quaternius props (not barrel-style multi-chunk GLB). Cuboid from `halfExtents` + clone of the piece mesh (or a box proxy) is fine for the pilot — do not invent a new fracture GLB.
4. `update(dt)` advances the release queue; keep oak `updateFellTrees` as today.
5. `pushCombatTargets`: oak + barrel + all **intact** wall pieces.
6. Backspace reset: debris.clear → oak.reset → barrel.reset → **wall.reset** (restore all pieces, colliders, graph state).
7. `propBreak` / wood smash SFX: reuse strip path already used for oak/barrel.
8. Stats HUD stays. Judge 16.7 ms on **frame** (rAF), not CPU.

**Known traps**

- Do not smash-box the whole wall group — per piece only.
- Do not `shareTintedMaterial` across brick + wood + plaster into one mat if flash looks wrong; flash per piece mats.
- Grounded skirts/door leaf: killing them must correctly orphan uppers via adjacency (trust JSON; fix JSON only if a playtest proves a bad edge).
- Debris never hits characters.

**CHECKS (Gate 3)**

- `pnpm check-types` and `pnpm --filter @peak/game build` pass.
- `/lab.html`: chop a top piece → only that falls; chop a key base → upper island collapses staggered; no console errors.
- Break wall (+ oak/barrel optional), Backspace, repeat 5×: debris/rb counts return to baseline.
- `/arena.html` still boots unchanged.
- Fresh reviewer PASS or list blockers.
- Teardown vite/agent-browser per `.cursor/rules/dev-teardown.mdc` if you started them. Leave Cursor alone.

**STOP**

Do not start Stage 4. Ask the user:

> Gate 3 playtest: Does the wall collapse read as structural (base chop drops the upper island; top chop is local)? Stagger feel OK? Any piece that floats or falls when it should not?

### RETURN (≤20 lines)

- Files changed
- supportGraph API (3–5 bullets)
- How wall pieces become Damageable + release queue
- Debris approach for wall pieces (cuboid + mesh clone vs authored set)
- Check results (types/build/lab/arena/reset)
- Reviewer verdict
- Exact playtest ask
- Confirm Stage 4 **NOT** started

---

## Paste-ready one-shot (orchestrator owns both 3A + wire)

If running as a **single** agent (no subagents), do Agent 3A first (graph + four scenarios green), then wire, then Gate 3, then STOP for playtest. Same ownership and stop rules as above.
