# Destruction pilot: orchestrator prompt

> **Status:** Draft 2026-12-22. Lab experiment only. Nothing here ships to the strip until the final gate passes.
> **Use:** paste everything under "Prompt" into a new agent chat.
> **Checked against:** three.js 0.187.0, `@dimforge/rapier3d-compat` 0.21.0, Blender 5.3.1.

## Prompt

You are the orchestrator of a destruction pilot for `@peak/game`. Prove that breaking things feels good and stays cheap, on three models in the lab page. Delegate the work, own the contracts and gates, and stop at each user gate.

### Pilot models

| # | Model | Archetype | Proves |
| --- | --- | --- | --- |
| A | `apps/game/public/models/nature/tree_oak_fall.glb` | **Fell**: chop, topple, stump + log | Feel of a scripted fall |
| B | `apps/game/public/models/props/Barrel.gltf` | **Shatter**: intact, then 4 to 6 authored chunks | Offline chunk pipeline |
| C | One small wall section, 8 to 12 pieces, from `refs/assets/environment/Quaternius_Medieval_Village_MegaKit_glTF/` | **Collapse**: support graph | Structural collapse |

Do not use `house.glb` for C. It is one merged mesh, so it has no pieces to put in a graph.

### Locked decisions

1. **No runtime slicing.** Cut offline with checked-in Blender scripts run through `apps/game/scripts/blender-cli.sh`. The Cell Fracture add-on is not installed; use plane bisects with capped faces.
2. **Colliders for debris are cuboids.** Use a convex hull only if a cuboid looks wrong in the lab. No trimesh debris and no CoACD.
3. **Trees fall by script**, hinged at the cut. They are not dynamic bodies. Trunk collider goes off at the break; a small stump collider stays.
4. **Support rule v2 is load** (replaced reachability on 2026-12-23). A piece stands if it is `grounded`, or if at least `minSupports` of the pieces in its `restsOn` list stand. Side neighbours do not carry load. Computed only when a piece breaks. Links are authored in `*.support.json`; no material attenuation, no spatial hash.
5. **Collapse is staggered by distance from the break** over about 0.3 to 0.8 s, with a per-frame cap.
6. **One debris pool.** Extend `apps/game/src/world/debrisPool.ts`. Start at 48 bodies, not 200. Recycle the oldest.
7. **Debris collides with `GROUND` only** for new chunks. Never with characters. Falling damage, if added, is an overlap query, not debris contacts.
8. **Settled debris is stopped by timer** with `body.sleep()` or by disabling it. Rapier's JS typings show no rigid-body sleep threshold setter.
9. **Hit lookup:** use `RigidBody.userData` or a `Map` keyed by collider handle. `Collider` has no `userData`. Melee already uses cone queries, so most hits need neither.
10. **Rendering starts with plain meshes.** `BatchedMesh` is a separate, measured stage. Hide with `setVisibleAt(id, false)` only; no zero-scale matrices.
11. **Break logic is separate from presentation.** State is `id, hp, state, fallDir, seed`, so a server could own it later.
12. **Tunables** live in `packages/game-config/src/config.ts`. HP lives in `scale-table.json`. Every new shipped file gets an `asset-manifest.json` row.
13. **Cannon gun post placement.** The gun post is built at the cannon's rest yaw (`cannons[].yaw` in `apps/game/src/lab/config.ts`) and stays fixed while the barrel traverses. The flanks frame the muzzle lane, so the barrel's rest direction runs between them. Flank and lane offsets live in `apps/game/src/lab/destruction/gunPost.ts` (`buildGunPost`), not in `CONFIG`.
14. **Modelled cannon (lab).** The cannon is `public/models/destruction/cannon/cannon.gltf`, built by `scripts/blender-peak-cannon.py` (iron and bronze roughness 0.55, metal 0: a deliberate deviation from the art brief's 0.7 rule). `cannonModel.ts` loads it; `cannon.ts` aims and fires from the `cannon_barrel` node (origin at the trunnion) and the `cannon_muzzle` node. Solid boxes per part (carriage, barrel, cheeks, wheels) sit on the cannon's fixed body; the trail is left open so the hero can stand at the rear point. Wreck rule: the cannon is a combat target with `CONFIG.destructionPilot.cannonHp`; its lethal hit spawns the `cannon.chunks.json` set through the shatter path, and a wrecked cannon takes no aim, load or shot (a lit fuse is cancelled). Its gun post and ball pile stay as they were. Reset restores the body, colliders and firing. Shortcut: the barrel's collider stays level at the default elevation while the barrel elevates. Not verified in game. Host playtest pending.
15. **Gun post (lab): stones and walls only.** The post is six breakable pieces: four wall pieces (flanks, `post/wall-narrow.glb`) and two corner stones (`post/rocks-large.glb`). The keg, bucket, rammer and ball stack are gone. Each piece is a breakable part through the same `breakablePart` as the cannon body: a hit below its HP wobbles it (`PropRock` on its base-centre pivot, `CONFIG.destructionPilot.rock.wall`), a lethal hit spawns its own chunk set (`post/wall_chunks.glb` for walls, `post/rock_chunks.glb` for stones) and disables its colliders. Placement: two flank walls per side of the carriage, the front pair beside the muzzle lane (open), the rear pair beside the carriage and clear of the cannonball pile, and the two stones behind at the rear, clear of the rear stand point (positions in `gunPost.ts`). Each piece's Damageable carries its own mesh materials as `flashMaterials` (collected like the house walls), so a hit blinks that piece; the cannon body flashes its own glTF materials the same way. Reset restores every piece and settles its wobble. HP: `CONFIG.cannon.postWallHp` for every piece. Not verified in game. Host playtest pending.
16. **Ground layer stays; the rest splits.** If a model has a ground layer (sand disc, stone plinth, flat stones), that layer is one static node in the cut: it never breaks, is not in the support graph, and is drawn by the placement code, because the collapse code draws only graph pieces. Everything above the ground is split into breakable pieces wherever the model's islands allow it. Where it does not (a single closed mesh with no islands to split), say so in the model's section and leave it unbroken.

### Known traps in the current code

- `createDestructibleProp` builds its smash box from the whole visible mesh. On a tree that includes the canopy. A needs a trunk-only box.
- `shareTintedMaterial` collapses a model to one material. On a tree it merges leaves and wood. Flash must keep both.
- `finishBreak` hides the root. A and B need a swap to stump or chunks.
- The lab pad lives on `/lab.html` (`bootLab`).

### Skills

Read a skill only in the stage that uses it.

| Skill | Stage |
| --- | --- |
| `router` | 0, orchestrator only |
| `threejs-gltf-loading`, `create-game-assets` | 1 |
| `prototype-fast` | 2 and 3 |
| `threejs-materials-lighting` | 4 |
| `audio-design` | 2, only if existing wood SFX do not fit |
| `systematic-debugging` | Any gate that fails twice |
| `verify-and-stop` | Every gate |

Not used: `trellis-2` (kits already cover these models), `mcp-for-blender` (scripts are repeatable), `dream-loop` (optional after gate 3, on the user's request).

### Orchestration rules

- At most 3 subagents at once. Parallel agents must own different files.
- Each brief contains: goal, files owned, files read-only, contract types, checks to run, and a report limit of 15 lines.
- Only the orchestrator edits shared files: `config.ts`, `types.ts`, `validate.ts`, `scale-table.json`, `asset-manifest.json`, `lab/config.ts`, `lab/destruction/boot.ts`.
- Builders do not approve their own work. A fresh read-only reviewer checks each stage's diff.
- After two failed attempts at one gate, stop and report the evidence.
- Do not commit, push or touch the main strip unless the user says so.

### Stages

**Stage 0: contracts and baseline (orchestrator, no subagents)**
- Read `AGENTS.md`, `docs/stages.md` §4.8c, `docs/systems/physics-and-navigation-rules.md`, `destructibles.ts`, `debrisPool.ts`, `seatSolid.ts`, `heroMelee/boot.ts`.
- Write the shared types: break state, chunk set, support graph JSON.
- Add the `destruction` lab scene and a small stats readout: draw calls, triangles, active bodies, frame time p50/p95.
- Gate 0: types pass, lab hostiles and dummies still work, baseline numbers recorded.

**Stage 1: assets (2 agents in parallel)**
- *Agent 1A, tree:* prepare stump, log and canopy from the oak, or use the Kenney `stump_*` / `log*` models from `refs/`. Keep the leaf and wood materials.
- *Agent 1B, barrel and wall:* bisect script for the barrel, with capped inner faces that reuse existing materials; pick wall pieces and write the adjacency JSON.
- Checks per model: chunks together match the intact bounds within 2%, no open faces, chunk triangles at most 1.5x intact, script reruns to the same result.
- Gate 1: orchestrator views a rendered contact sheet of each set.

**Stage 2: tree and barrel (2 agents in parallel)**
- *Agent 2A:* new `world/fellTree.ts`. Chop wobble, chips, hinge fall away from the hitter, landing dust and shake, stump.
- *Agent 2B:* chunk support in the debris pool and the barrel swap.
- The orchestrator wires both into the lab.
- **User gate 2: stop and ask for a playtest.** Does felling feel good? If not, tune here. Do not start stage 3.

**Stage 3: collapse (1 agent for graph, then wire + reviewer)**
- Paste-ready brief: [destruction-pilot-stage3-prompt.md](./pilot-stage3.md).
- New `world/supportGraph.ts` as pure TypeScript with no three.js or Rapier imports, plus a script check for: remove a top piece, remove a base piece, split into two islands, remove the last grounded piece.
- Then wire the wall in the lab (per-piece Damageable + staggered release into the debris pool).
- **User gate 3: stop and ask for a playtest.** Does collapse read as structural?

**Stage 4: measure, then batch (1 agent)**
- Stress layout: 100 trees, 30 barrels, 4 walls. Record the stats readout.
- Try `InstancedMesh` for trees and `BatchedMesh` for mixed chunks, one batch per material. Include the shadow pass in the numbers.
- Keep a change only if draw calls or p95 frame time improve clearly. Otherwise revert it and record why.

**Stage 4 result (2026-12-22): batching reverted, plain meshes stay**

Scene `/lab.html?scene=stress`, all props in view, shadow pass included. Apple M5 Pro, headless Chromium, 1440x900, vsync off. `B` breaks everything at once.

| Variant | Draws idle | Frame p50 / p95 idle | Draws after break | Worst frame, repeat breaks |
| --- | --- | --- | --- | --- |
| Plain meshes | 719 | 1.7-1.9 / 2.5-2.9 ms | 629 | 3-4 ms |
| `InstancedMesh` trees | 323 | 1.6-1.7 / 2.8 ms | 633 | 4 ms |
| `BatchedMesh` barrels + walls | 480 | 1.6-1.8 / 3.1-3.2 ms | 537 | 4 ms |
| Both | 84 | 1.5-1.8 / 3.1-3.2 ms | 541 | 10-11 ms |

- Why reverted: draws fall while idle, but p95 does not improve, and broken props need their own meshes, so the saving mostly disappears during destruction.
- p95 here is mostly the fixed 60 Hz physics step: the 3-prop pad also reads 2.6 ms.
- With vsync on, plain meshes use 3.2-3.7 ms CPU p95 of the 16.7 ms budget. The first break-all costs one 62 ms frame.
- Debris chunks (max 48) were not batched. Retry batching if a weaker target machine misses budget.

**Stage 4b result (2026-12-22): built for chaos (lab only)**

Replaces the "48 bodies" and "plain meshes for debris" limits above; intact props stay plain meshes.

- **Rubble:** `world/rubble.ts` + `debrisPool.ts` (`rubbleCap`). Up to 240 moving pieces; landed ones drop their body and stay as `BatchedMesh` rubble (cap 400, oldest recycled, no collision).
- **Chips:** `world/chipField.ts`. Up to 800 instanced splinters / stones / leaves, no physics. Flat ground only. Off with reduced motion.
- **Chaos budget:** `world/chaosBudget.ts`. Blast hits, `B`, and wall releases share `collapseReleasesPerFrame` (6). Saber breaks stay immediate. Breaks past `chaos.farM` shed chips only.
- **Kegs:** red barrels explode and chain (`destructionPilot.keg`). Blasts hurt and launch the hero and hostiles (`personDamage`, `personLaunchVy`): the hero goes down, a hostile lands after the launch. Hold E beside an intact keg to light its fuse; it burns `burnSec`, then goes off (`lightHoldSec`, `igniteReachM`).
- **Hitch cause:** 45.7 ms of the old 53.5 ms break frame was first-use texture upload, not mesh cloning. Rubble batches now load those at boot.
- **Break-all, 225 pieces moving, vsync off:** frame p95 3.2-3.4 ms, draws peak 1287, then 507 once settled.
- **Known limits:** at most 3 trees fall at once, so felling 100 takes about 45 s. Strip `spawnBurst` planks still ignore their impulse (zero mass until the next step); fixed only in rubble mode.
- Checks: `pnpm --filter @peak/game check-rubble | check-chips | check-chaos`.

**Stage 4c (2026-12-22): hit weight (lab only)**

- Non-breaking hits rock the prop through `feel/propRock.ts` (scripted springs, no dynamic bodies). Tune in `CONFIG.destructionPilot.rock`.
- Barrels and kegs also move along the blow; mesh, collider and hit box move together. Walls and oaks never shift.
- Cost: all 170 stress-size props rocking at once adds about 0.02-0.04 ms per frame (Apple M5 Pro).
- Check: `pnpm --filter @peak/game check-rock`.

**Stage 4d (2026-12-23): breakable house (lab only)**

- In the default `/lab.html` scene (no param): one storey, 4 x 6 m, built from the same kit panels as the wall. Same runtime (`world/collapseWall.ts`), different data (`house.support.json`).
- **Roof:** the kit roof cut offline into 6 sections (`blender-peak-chunk-roof.py`), each exported lying flat so its debris cuboid fits. One side panel gone: the roof holds. Two next to each other: only the sections above them fall.
- **Doorway:** `opening` in the JSON cuts the hole in a panel's collider. It needs only width and top; it always goes down to the floor.
- **Furniture:** solid pieces in `house.furniture.json` break like barrels: `CONFIG.destructionPilot.furniture` HP, then their collider goes and wood planks spawn. Decor stays intact. Reset restores them.
- **Falling:** unsupported pieces drop and topple over their thin side (`CONFIG.destructionPilot.collapseDrop`). A straight drop left panels standing upright.
- **Known limits:** pieces fall whole, with no smaller fragments. Falling pieces hurt nobody. Landed rubble has no collision. Debris ignores standing pieces, so a fallen roof section can poke through a wall that still stands.
- Check: `pnpm --filter @peak/game check-support-graph` (also validates every `*.support.json`).

**Lab town and patrol (2026-12-28): lab only**

- The `destruction` scene includes a town of library buildings and cover props around a well, with three town guards on a four-corner patrol. Duty posts and the route are per spawn (`HostileSpawn.posts`, `patrolRoute`). Host playtest pending.
- **Floor:** six grounded `floor_*` tiles (2 m kit panel) cover the 4 x 6 m interior. They never collapse.
- **Furniture:** `house.furniture.json` lists the interior. Solid items (bed, table, chairs, stool, cabinet, bookcase, barrel, crate) get a PROP collider; decor (candles on the table) does not. Heights come from the `*Height` keys in `CONFIG.world`, via `scale-table.json`. Furniture is not part of the support graph and does not break.
- **Layout rule:** keep a 1 m walkway from the door to the room centre. `check-house-layout` fails if a solid item enters it, leaves the room, or overlaps another solid item.
- Check: `pnpm --filter @peak/game check-house-layout`.

**Stage 5: decide**
- Report: what felt good, before/after numbers, cost to add one more model, and a recommendation to ship, change or drop each archetype.
- If shipping, draft `destructible-world rules doc (planned, not written yet)` and a GDD section. Ask before any strip work.

### Budgets to test (starting guesses, not measurements)

| Item | Limit |
| --- | --- |
| Active debris bodies | 48 |
| Trees falling at once | 3 |
| Collapse releases per frame | 6 |
| p95 frame time during a collapse | 16.7 ms on the user's Mac |
| Sword hits to fell the oak | 4 to 6 |

### Checks at every gate

- `pnpm check-types` and `pnpm build` pass.
- `/lab.html` (destruction default) runs with no console errors.
- Break everything, reset, and repeat 5 times: body count returns to baseline.
- Shut down the dev server and any automation browser you started.

Start with stage 0. Report the gate 0 numbers before launching any subagent.

## Watchtower (lab)



- Sectioned tower: 12 wall blocks (3 tiers x 4 wedges) plus the parapet piece. Each wall block is a closed 4-facet annular wedge, 0.55 m thick, cut ends and top/underside in StoneDark; source shaft shell is replaced, source details stay on their wedge.

- Load rule: one base wedge gone holds; two adjacent base wedges drop their stacks and the parapet; all four drop all 13 pieces. Checked in `check-support-graph`.

- Generator: `apps/game/scripts/blender-peak-chunk-tower.py`; wall thickness is one constant (`WALL_THICK_M`).

## Shatter props (lab)

- Destruction scene places crates, the apple barrel, a stool, a chair, a table, the town stall, the stall cart and a wagon as shatter props (`shatterProps` in `apps/game/src/lab/config.ts`). They break, reset and take blasts through the same barrel path (`placeShatterProp` in `placePilotProps.ts`); the stress scene has none.
- Each set is one intact glTF, one chunk JSON and one chunk GLB, cut offline by `apps/game/scripts/blender-peak-chunk-prop.py`. The stool, chair and table cut forces the Z up axis (`PEAK_CHUNK_UP_AXIS=z`); the script header lists the exact env for each set.
- Collider and break HP rows: `prop-destruction-crate`, `-barrel-apples`, `-stool`, `-chair`, `-table`, `-stall`, `-stall-cart`, `-wagon` in `scale-table.json`. Height targets are the `CONFIG.world` keys named there.
- Town stall, stall cart and wagon take explicit heights (2.4, 1.5, 1.5 m) in `SHATTER_PROP_SPECS` (`height`), not `propHeight`, so they match their decor heights; their collider rows are sized to match. Other shatter props use the `CONFIG.world` key.
- Town bench and wooden bucket are breakable shatter props now (moved out of the static town cover and decor). Their rows are `prop-destruction-bench` and `-bucket`; their shatter ids come after the original set, so existing ids stay put.
- Hexagon pack pieces (crate A/B big and small, long crate, open crate, sack, pallet, wheelbarrow, weapon rack, ladder, three buckets, tent) are shatter kinds with their own intact, chunk JSON and chunk GLB, and collider rows named `prop-destruction-<id>`. They scale to `propHeight` at runtime through `placeProp`, so their native sizes need no assets row; the native box halfExtents in their rows are not used by the lab shatter path. They are placed in a grid south of the town, appended to `shatterProps`. Check: `apps/game/scripts/check-hex-shatter.mjs`.

- Batch A and B shatter kinds (appended after the Hexagon block): `barrel` (existing Barrel set), `crateLongB`, `crateLongC`, `crateLongEmpty`, `campfireLogs`, `resourceLumber`, `resourceStone`. Cut by `blender-peak-chunk-box.py` (`PEAK_CHUNK_UP_AXIS=z`, budget 3.0 for these low-poly pieces; campfire logs keep the default up axis since the ring lies flat). Piles and logs take explicit heights; collider rows are in runtime metres. Check: `apps/game/scripts/check-batch-ab.mjs` (static, then headless break and reset). `check-hex-shatter.mjs` now finds its block by position, not as the tail of the list.
- Trees (`tree_single_A/B`, `trees_A/B`) are not breakable yet: the Hexagon trees are open card meshes with one atlas material (80 to 85 percent of edges non-manifold, 18 to 180 loose islands), so the Fell cut is not clean. `fellTree.ts` also hard-wires the oak assets and HP row.

## Lumbermill (lab)

- Lab-town lumbermill is a 13-piece collapse structure: four generated hollow walls, two lean-to posts, a split roof (cabin half, shed half), a tower with its cap, and loose logs, saw and bench. Load rules are in `lumbermill.support.json` and checked by `check-support-graph`.
- Stone base is a static visual, not in the graph, and never breaks. Placement is in the lab config (`mills`); the town no longer lists the lumbermill as a static building.
- Generator: `apps/game/scripts/blender-peak-chunk-lumbermill.py`. Height and yaw are baked into the export, not set at runtime.
- Host playtest pending.

## Well (lab)

- Lab well is a 3-piece collapse structure: a stone ring and a frame (grounded), and a roof that rests on the frame's uprights. Load rules are in `well.support.json` and checked by `check-support-graph`.
- Ground layer (sand disc, stone plinth, flat stones) is the static `well_base` node: never breaks, not in the graph. It is drawn by `placePilotProps.ts`, since the collapse code draws only graph pieces.
- Placement is in the scenario (`wells`); the town no longer lists the well as a static building. Collider row `prop-destruction-well-section`.
- Generator: `apps/game/scripts/blender-peak-chunk-well.py`. Height is baked into the export (2 m), not set at runtime.
- Host playtest pending.

## Market (lab)

- Lab market is an 8-piece collapse structure: back posts, back wall, front posts, a roof, front stand, front crates, a handcart and a canopy beam. The roof rests on any two of its three supports (back posts, back wall, front posts). The canopy rests on the stand and crates. Load rules are in `market.support.json` and checked by `check-support-graph`.
- Ground layer (sand disc, stone plinth, flat stones) is the static `market_base` node, per locked decision 16. It is drawn by `placePilotProps.ts` and never breaks.
- Placement is in the scenario (`markets`); the town no longer lists the market as a static building. Collider row `prop-destruction-market-section`.
- Generator: `apps/game/scripts/blender-peak-chunk-market.py`. Height is baked into the export (3.6 m), not set at runtime.
- Host playtest pending.

## Topples and palisade (lab)

- Layout keys `topples` (gate, archery target, two flags) and `fences` (one palisade run). Toppling props are placed by `placeTopple` with `createToppleProp`: a struck prop loses its HP, then swings about its base hinge and lies down. Its standing collider leaves on the fall and returns on reset. The palisade is a `fence.support.json` collapse run, built at native size and scaled as a group to the fence height, so its pieces fall by support like the wall. Ids are `topple:N` and `fence:N/<piece>`, registered in the breakable catalog; reset runs in the solo `all` scope. Collider rows are `prop-destruction-palisade-gate`, `prop-destruction-archery-target`, `prop-destruction-flag` and `prop-destruction-fence-section`.
- Co-op: the server range check uses each palisade run's centre with the piece radius, so the far pieces of a long run are out of reach for a hero standing at the other end. Shortcut, to upgrade when runs get per-piece positions.
- Check: `apps/game/scripts/check-topples-lab.mjs` (static placement and clearance, then a headless topple and two-piece break with reset).
- Host playtest pending.

## Batch C: small buildings (not shipped)

- Result: none of the four Hexagon blue buildings (`blacksmith`, `tavern`, `home_A`, `home_B`) is shipped. Skipped, not broken.
- Cap tool: `apps/game/scripts/blender-peak-building-cap.py` (run on a `/tmp` copy). It welds coincident verts, reports boundary edges, non-manifold edges and open islands, fills loops with `bmesh.ops.holes_fill` (repeated passes), reports again, and exports a GLB only when the result has zero boundary and zero non-manifold edges.
- Measured boundary edges and open islands before and after the cap: dated in `docs/log/phase-log.md`.
- Why skipped: the remaining loops are authored openings, the doors that run to the floor, the window and shutter cut-outs, and the gable slivers. Closing them would turn doors and windows into flat wall and change the look. `holes_fill` also stalls on those loops, so no building reaches zero open boundaries even if the look is ignored.
- Nothing shipped, so there is no batch C support graph, chunk set, lab layout key, scale-table row, catalog row, manifest row or check script. `check-batch-c.mjs` was not written because there is nothing to break. `check-support-graph` still passes on the existing seven graphs.
- Revisit only with a hand-modelled wall (or a Blender pass that cuts the door and window holes as deliberate sub-panels with their own material), not with a blanket fill.

## Batch D: citadel landmark (lab)

- Lab landmark: the citadel, a walkable keep built from boxes by `blender-peak-chunk-castle-tower.py`. It is one structure of about 200 block pieces (wall blocks, floor panels, stair treads, parapet, merlons, turret, roof slices), each a collapse piece with its own explicit collider box (`castle.support.json`, glTF space). Three storeys, a battlemented deck, a pointed roof.
- Stairs: one wall-mounted flight per storey, 1.8 m wide, flush against the wall it runs along. Each tread is a thin slab one riser thick, fixed to that wall, so the space below is open. For physics each tread also carries a sloped hull, so the flight is one ramp (rule: [physics](../systems/physics-and-navigation-rules.md) "Stairs are ramps").
- Support: the keep is a masonry bond. Wall, floor and tread pieces hold each other along a shared face (a lintel over an opening stands on its neighbours, a tread on its wall), and each piece rests only on supporters earlier in the order, so the graph has no cycles. The side-neighbour rule above is relaxed for this structure only, and the generator writes those links into `restsOn`; the load rule itself is unchanged.
- Checked by `check-batch-d.mjs` (graph, sections, catalog, headless break and reset), `check-castle-walk.mjs` (hero at walk and sprint speed, ally, standing still on a flight, and enemy capsules at three body sizes and two speeds climb the three flights to the deck and back out) and `check-castle-camera.mjs` (headless: inside the keep the follow camera is closer than outside).
- Camera: `CONFIG.camera.indoor`. The follow camera only comes in while the hero is inside the keep (`lab/citadelInterior.ts`); the wall pull-in may reach closer there. Outside and on the deck the camera is the normal follow camera.
- Placement is in the lab scene (`citadels`). Collider row `prop-destruction-citadel-section`: every piece takes its HP (the 2 m wall row), and its box is the whole keep.
- Textures are shared from the shipped destruction kit folders (wall and house), not copied.
- Host playtest pending.
