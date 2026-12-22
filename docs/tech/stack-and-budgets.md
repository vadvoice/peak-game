# Volya — Tech Stack & Budgets

> **Scope:** stack evaluation, performance budget, open-world presentation, and sources. Pinned versions live in [../decisions/ADR-001-tech-stack.md](../decisions/ADR-001-tech-stack.md).

## 3. Tech Stack & Tool Evaluation (Context7-backed)

### 3.1 Engine options vs this repo

| Option | Fit for browser + stylized 3D + 30–80 units | Verdict |
| --- | --- | --- |
| **Three.js + Vite + TS** | Native browser 3D; skills already installed (`threejs-scene-setup`, `gltf`, `materials`); full control of loop | **Recommended** |
| React Three Fiber + Rapier | Great for UI/tooling; React reconciliation can fight a dense game loop unless carefully isolated | Optional later for HUD/tools; not required for Stage 1 |
| Phaser / Pixi | Excellent 2D; wrong medium for locked stylized 3D | Reject |
| Godot 4 (web export) | Strong character/AI/physics story; heavier web payload; skills not the current focus | Backup if browser perf fails |
| Unity / Unreal | Best offline AAA tooling; **conflicts with browser-first repo architecture** | Reject unless platform decision changes |

### 3.2 Recommended stack (Stage 1 → 2)

| Layer | Choice | Why |
| --- | --- | --- |
| Language / bundler | **TypeScript + Vite** | Matches ADR-001; fast HMR |
| Renderer | **three.js** (pin to skill baseline **r187** when scaffolding) | WebGL; `InstancedMesh` for crowd; official addons |
| Physics | **`@dimforge/rapier3d-compat`** (Rapier.js WASM) | Character controller + capsules + impulses |
| Squad AI (Stage 2) | **Yuka** | NavMesh + steering (FollowPath, flocking) without Unity NavMesh |
| Input | Custom action map (keyboard + gamepad) | Keep engine-agnostic names: Move, Sprint, Jump, Orbit |
| Hosting | Deferred (Alchemy/Cloudflare candidate) | After vertical slice is fun |

**Pin rule:** write exact versions into `docs/decisions/ADR-001-tech-stack.md` before `npm create`; Context7 queries must use those pins.

### 3.3 Context7 findings (APIs to build against)

> **Binding physics / collision / nav contract:** [physics-and-navigation-rules.md](../systems/physics-and-navigation-rules.md) (LAW vs TARGET; live `Layers` bits).

#### A) 3D character controller & third-person camera (three.js)

Verified against Context7 `/mrdoob/three.js`:

- Use `WebGLRenderer` + `renderer.setAnimationLoop(animate)` for ownership of the game loop; on resize update `camera.aspect`, `camera.updateProjectionMatrix()`, `renderer.setSize`.
- `OrbitControls` (`three/addons/controls/OrbitControls.js`) is ideal for **debug orbit**, damping via `controls.update()` each frame — **not** a complete third-person combat camera.
- Production Stage 1 camera should be **custom follow/orbit**:
  - Spring/lerp follow behind Hetman yaw.
  - Mouse/stick orbit yaw/pitch with clamps.
  - Zoom min/max.
  - **Collision:** ray/sphere cast from Hetman head to desired camera position; pull camera forward on hit (same idea as three’s capsule/ray patterns in game examples).
- Capsule-based player motion patterns exist in three examples (`capsuleIntersect` / gravity / floor normal); for Peak, prefer **Rapier** as source of truth so knockback dummies share one world.

#### B) Arcade physics (Rapier.js)

Verified against Context7 `/dimforge/rapier.js`:

- Player: `RigidBodyDesc.kinematicPositionBased()` + collider (`ColliderDesc.capsule(halfHeight, radius)`).
- Controller: `world.createCharacterController(offset)` → `enableAutostep` / `enableSnapToGround` → each tick bake gravity into desired delta → `computeColliderMovement(collider, desiredTranslationDelta)` → `setNextKinematicTranslation`.
- Push dummies: `setApplyImpulsesToDynamicBodies(true)` on the character controller; dynamic bodies use `applyImpulse(impulse, wakeUp)`.
- Stage 1 dummies: dynamic capsules/boxes on a fixed ground collider; Hetman shove applies impulse along facing.

#### C) Squad AI & group movement (Yuka — Stage 2+)

Verified against Context7 `/mugen87/yuka`:

- `NavMeshLoader` + `navMesh.findPath(from, to)` for ground pathing.
- `Vehicle` + `FollowPathBehavior` / `OnPathBehavior` for slot approach.
- Flocking: `AlignmentBehavior` + `CohesionBehavior` + `SeparationBehavior` (weight-tuned) for loose Sich “cloud” when not in strict formation.
- Sync pattern: `vehicle.setRenderComponent(mesh, sync)` copying `entity.worldMatrix` → three.js mesh (`matrixAutoUpdate = false`).

**Stage 1:** do **not** integrate Yuka yet — leave hooks (`units/`, empty `ai/`).

### 3.4 Performance budget (revised for party-of-10 + open map)

| Risk | Mitigation |
| --- | --- |
| Ally count | Hard cap **10** skinned allies (Hetman + ≤9 Kozaks); hostiles **≤20–25 animated** in test arena (waves beyond that) |
| Draw calls | Shared materials; `InstancedMesh` for grass/trees/props (three.js pattern) |
| Open map | Chunked terrain; stream/activate props by proximity; no full-world physics |
| Foliage | GPU-friendly: painted heightfield first, then instanced near cover + clumps; density LOD by distance — [ground-and-vegetation.md](../art/ground-and-vegetation.md) |
| Lighting | **One** warm directional + Sky PMREM bounce (`environmentIntensity`); Exp2 fog; post split-tone + strict bloom — [lighting-and-atmosphere.md](../art/lighting-and-atmosphere.md) |
| Shadows | Single shadow cascade / map tuned small; blob shadows under units first |
| Physics | Fixed step; sleep bodies; Hetman kinematic; dummies/enemies dynamic only when near |
| AI (Stage 2) | 10–20 Hz squad updates; render 60 |

**Target:** 60 FPS desktop Chrome with 10 stylized allies + busy mid-poly village chunk + fog/plants.

### 3.5 Open-world presentation (browser-safe “autogenerated” look)

Stage 1 uses a **hand-authored greybox strip**. Later world gen should still look “alive” without AAA tooling:

| Layer | Practice |
| --- | --- |
| Terrain | Heightfield / noise chunks + stylized mask paint and one detail tile ([ground-and-vegetation.md](../art/ground-and-vegetation.md)) |
| Biomes | Village clearing, dirt path, grass verge, pine/steppe edge |
| Plants | Ground paint carries the far grass read; instanced near cover + Kenney clumps + tree masses |
| Fog | `Scene.fog` Exp2 or linear in warm amber-grey (art brief) |
| Lights | Fixed golden-hour sun + sky bounce; warm-dark grade; hub pinpricks; forest sunbeams mid-strip |
| Villages | Modular kits (izba, fence, well, market) placed by [settlement rules](../architecture/settlement-build-rules.md), not 1:1 maps |
| Nav | Bake/load per-chunk NavMesh for Yuka when exploration AI exists |

Player-supplied art replaces kits later; keep numeric scales in `packages/game-config/src/scale-table.json` (manifest notes point there).

**Stage 3+ regions / depth-stack / V0 vista / streaming / minimap:** see [architecture/open-world-regions.md](../architecture/open-world-regions.md) (owns depth-stack A–F + V0 plan on the live strip; W1+ streaming). **Procedural height / AP / path / ecology rules** for later location generators: [architecture/world-gen-contract.md](../architecture/world-gen-contract.md). **Village / fort lot grammar:** [architecture/settlement-build-rules.md](../architecture/settlement-build-rules.md). **Ground paint / plant LOD:** [art/ground-and-vegetation.md](../art/ground-and-vegetation.md).

#### DEFERRED (post-sandbox) — structural boundaries only

Do **not** implement in the current test chunk; keep hooks clean so later work is not blocked:

| Feature | Sandbox rule | Later |
| --- | --- | --- |
| Open-world **streaming** | Single elongated strip / one loaded chunk | W1+ per open-world-regions |
| **Procedural** village/map layout | Hand-placed kits + rules in one arena | Chunk generators + region graph; lot grammar = [settlement-build-rules](../architecture/settlement-build-rules.md) |
| **Dynamic Tabor** wagons | Wagons = **static or kinematic** dressing colliders only | Moving cover + squad Tabor order |
| Multiplayer transport | Single-player loop first | [Colyseus](https://github.com/colyseus/colyseus) on future `apps/api`; server-authoritative hits; local hit-stop only — [future-multiplayer.md](../architecture/future-multiplayer.md) |

**Test-arena cover:** barrels, crates, fence posts, houses, palisade = **fixed** `RigidBodyDesc.fixed()` primitives (`Cuboid` / `Capsule`) on `Layers.PROP` / `GROUND` — no trimesh hulls, no dynamic wagon physics in sandbox.

### 3.6 Recommendation summary

**Locked: Vite + TypeScript + three.js r187 + Rapier3D (+ Yuka from Stage 2).**

---

## 6. Sources checked

### Context7

- `/mrdoob/three.js` — `setAnimationLoop`, resize, capsule/camera patterns, `InstancedMesh`
- `/dimforge/rapier.js` — kinematic character controller, capsules, impulses
- `/mugen87/yuka` — NavMesh + steering (Stage 2+)

### Local refs

- `refs/inspiration/play/play-ref-final-battle.mp4` — camera, Follow density, HUD, horn cooldown toast, jump/death, bark cadence (local-only; ADR-002)
- Hetman dash juice layers — §1.7 (wind-up, squash/stretch, whoosh/skid, afterimages, speed lines, camera lead)
- `refs/fonts/Arsenal_SC/`, `refs/fonts/Monomakh/` — OFL UI fonts (primary + accents)
- `docs/art/art-direction-brief.md` — warm autumn stylized 3D
