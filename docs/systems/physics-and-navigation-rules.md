# Physics & Navigation Rules

Binding engineering contract for Peak Game collision, rigid bodies, layers, movement polish, and AI navigation. Future gameplay code must follow **LAW** rows; **TARGET** rows are deferred migrations — do not drive-by rewrite to satisfy them.

**Stack:** three.js **0.187.0** + `@dimforge/rapier3d-compat` **0.21.0** ([ADR-001](../decisions/ADR-001-tech-stack.md)). Tunables live in `@peak/game-config` (`CONFIG.physics`, `CONFIG.party`). Layer bits: [`packages/game-config/src/layers.ts`](../../packages/game-config/src/layers.ts). Rapier packing: [`apps/game/src/physics/layers.ts`](../../apps/game/src/physics/layers.ts).

## Status legend

| Tag | Meaning |
| --- | --- |
| **LAW** | Ship as this. Agents must not contradict without an explicit migration epic. |
| **TARGET** | Desired end state. Document gaps; do not rewrite live systems solely to match. |

---

## 1. Core Architecture & Source of Truth

- **LAW:** Strict separation between **visual meshes** (Three.js) and **physics colliders** (Rapier). Collision proxies are primitive cuboids sized from the seated visible bounds, or a terrain **heightfield** — never detailed KayKit / Quaternius render meshes as default collision. Destructible HP stays on the scale-table; the live box does not.
- **LAW:** Gameplay must not move units by mutating `mesh.position` alone. Physics / `KinematicCharacterController` compute the authoritative transform; visuals sync afterward via `syncMesh()` (or equivalent) after the fixed step.
- **LAW:** Preserve the **fixed-timestep accumulator** in [`apps/game/src/main.ts`](../../apps/game/src/main.ts):
  - `FIXED_DT = CONFIG.physics.timestep` (currently `1 / 60`)
  - Frame delta clamped to ≤ `0.1` s (spiral-of-death guard)
  - Gameplay + `world.step()` run inside `while (accumulator >= FIXED_DT)`; render path runs once per frame
- **LAW:** Revenge hero motion is KCC-only. Mixamo clips carry no horizontal root motion (stripped at load). Impulse moves add their velocity to the KCC desired movement (`CombatPhysics.stepImpulse`), never to `mesh.position`. The decoupled visual root is a mesh offset that the capsule and KCC never read.
- **TARGET:** Visual pose interpolation for kinematic agents between fixed states (`alpha = accumulator / FIXED_DT`). Polish only — not required for correctness when render ≈ 60 Hz.

---

## 2. Entity Body Classification & Collider Rules

| Class | Status | Rule |
| --- | --- | --- |
| Static world (ground, walls, gate, buildings, solid props) | **LAW** | `RigidBodyDesc.fixed()` + primitive colliders (`cuboid`, `capsule`, `cylinder`). Terrain = Rapier **heightfield** matching the visual landform. Trimesh only when heightfield cannot represent the solid. Units must never push static props. |
| Hetman & allies | **LAW** | `RigidBodyType.KinematicPositionBased` + `Capsule` + Rapier `KinematicCharacterController`. Never raw Dynamic for walking party characters. |
| Hostiles / training dummies | **LAW (now)** | Remain **Dynamic** for impulse shove / knockback until a knock-velocity migration epic. The live strip spawns no practice capsules (`encounter.dummies` is empty); hostiles are the skirmish targets. |
| Hostiles as KCC walkers | **TARGET** | Migrate to kinematic + velocity overlays (Hetman-style `knockVx`); reserve Dynamic for debris / short ragdoll. |
| Sensors & triggers (hitboxes, pickups, aggro) | **TARGET** | `ColliderDesc` with `setSensor(true)`; overlap via `EventQueue`; no physical depenetration. |
| Combat / interact queries today | **LAW** | Melee cones, distance / AABB checks ([`apps/game/src/combat/melee.ts`](../../apps/game/src/combat/melee.ts), loot / hire hubs). Legal until sensors land. |
| Temporary dynamic props (debris) | **LAW** | Damping, sleep, pooling / cleanup. Membership `DEBRIS` must **not** block KCC. |
| Play-ring solids (fences, trees, rocks, crates, buildings, wells, chests, banners) | **LAW** | `mountSolid` / `solidify`: scale with `placeProp`, then seat by mode — **`upright`** (default): support band (~12 cm of lowest verts) on one height sample + ~4 cm; **`conform`**: long walls, wagons, and path-verge rails pitch so both ends meet the ground; **`embed`**: rocks pitch when the footprint is long, then plant on a **small centroid neighborhood average** (~0.45 m, + ~1 cm clearance) — never max-lift over the full support AABB (wide Kenney pancakes hover when one uphill corner wins). Far-corner burial on slopes is OK. Keep rock `targetHeight` near `CONFIG.world.rockHeight` so XZ span stays compact. Collider bounds (KayKit-aware): **`visible`** = full mesh AABB; **`trunk`** = tree support capsule (`trunkRadiusMin`/`Max` ~0.5–0.85 m — canopy stays walkable); **`footprint`** = thin ground slab (~0.44 m) for stalls / farm plots; **`building`** = **per-mesh cuboids** for materials `Stone` / `White` / `Metal` only (izba walls + foundation — drops Beige sand apron and Brown roof eaves); **`workshop`** = per-mesh cuboids for all materials except `Beige` (market / lumbermill + hay/cargo); **`rail`** = thin fence wall (`railHalfThickness` ~0.25 m) **plus** a flat top cap (`railCapHalfHeight`) so jump can land; **`shell`** = hollow wagon (floor footprint + four wall plates at `shellWallHalfThickness`). Scale-table halfExtents/capsules size debris and store HP — they do **not** drive live Rapier blockers. Hub crops use **`visible`** PROP blockers **and** soft-foliage saber candy. Hub yard fences stay on croft rings only (no maidan stubs hugging izbas). Palisade and gate stay `GROUND`; other solids stay `PROP`. A hidden door mesh is cut out of the frame box so the open gate stays a throat. Grass, bushes, and distance cards stay non-solid (soft-cut candy on saber/dash). Destructible smash queries use mesh AABB center / closest XZ point, not feet-only body translation. |
| Projectiles (future) | **TARGET** | Own reserved layer bit; damp / sleep / pool; CCD or short substeps when fast. Never alias onto `DEBRIS`. |

---

### Stairs are ramps for physics

- A visible stair keeps its steps; its physics is a sloped hull per tread (`hull` in the support graph, `addHullCollider`). Neighbouring treads form one continuous ramp, so a controller or a body walks up it without stepping each riser.
- Each tread keeps its own collider, so breaking one leaves a gap, and the reset path rebuilds the same hull (`makeCollider` in `collapseWall.ts`).
- Enemies are dynamic bodies, so they follow a ramp by a downward probe ahead of the body (`RAMP_PROBE_*` in `units/enemy.ts`): when the surface normal is walkable, vertical speed follows the slope. Hero, allies and villagers need no change.

## 3. Collision Layers & Bitmask Matrix

- **LAW:** Pack membership and filter with `groups(membership, filter)` → `(membership << 16) | filter`.
- **LAW:** Live bits are the only vocabulary in code and config. Do **not** merge `GROUND` with `PROP`, or `DEBRIS` with a future projectile bit.

| Membership | Collides with (filter) | Notes |
| --- | --- | --- |
| `GROUND` (`0x0001`) | `PLAYER \| DUMMY \| PROP \| ALLY` | Heightfield, gate, palisade — long-lived |
| `PROP` (`0x0008`) | `PLAYER \| DUMMY \| PROP \| ALLY` | Solid dressing; removable on break |
| `PLAYER` (`0x0002`) | `GROUND \| DUMMY \| PROP` | Not `ALLY` |
| `ALLY` (`0x0010`) | `GROUND \| DUMMY \| PROP` | Not `PLAYER` / other `ALLY` |
| `DUMMY` (`0x0004`) | `GROUND \| PLAYER \| DUMMY \| PROP \| ALLY` | Hostiles / training bodies |
| `DEBRIS` (`0x0020`) | `GROUND \| DEBRIS` | Shards settle; no KCC block |

- **LAW:** Party ↔ party and hero ↔ ally remain **non-colliding**. Soft separation is applied to desired velocity **before** `characterController.computeColliderMovement()`.
- **LAW:** Forest fauna use `ALLY` membership with the same filter as villagers (`GROUND | PROP | DUMMY`) so they steer around solids but **do not block the player** — atmosphere walk-through. Behaviour canon: [fauna-behaviour-rules.md](./fauna-behaviour-rules.md).
- **TARGET:** Reserve new bits `SENSOR` and `PROJECTILE` when those systems land — never reuse `DEBRIS`.

### Glossary (external briefs only — not alternate law)

| External name | Maps to |
| --- | --- |
| `HERO` | `PLAYER` |
| `ALLY_UNIT` | `ALLY` |
| `ENEMY_UNIT` | `DUMMY` |
| `WORLD_STATIC` | Query filter `GROUND \| PROP` (two bits, never one) |

---

## 4. Anti-Clipping & Movement Polish Rules

- **LAW:** Character controller parameters live only in `CONFIG.physics` (no magic literals in unit code):
  - `controllerOffset` (skin / offset) — live `0.05` (M2 throat pass); raise toward `0.08` only if mesh clips solids; do not go below `0.03` without a clip playtest
  - `enableAutostep(autostepMaxHeight, autostepMinWidth, …)` — live `autostepMaxHeight` / `snapToGround` **~0.85 m** so benches/low crates are walk-on for every KCC
  - `enableSnapToGround(snapToGround)`
  - Max climb / min slide angles set on the controller at spawn
  - `characterMass`, gravity, timestep
- **LAW:** Humanoid NPCs (allies, ambient, hostiles) may **short-hop** onto PROP tops via `CONFIG.party.npcHop*` when desired XZ is blocked; fauna do not hop. Hetman keeps full jump.
- **LAW:** Dash and walk use the **same KCC path** — no teleport through props (`docs/design/feel.md` §1.7 / §4.9).
- **LAW:** Melee hit resolution = cone / range queries, not contact manifolds. Destructibles take damage only from saber / ally melee / Charge body-contact via the same `takeHit` HP path (§4.8c) — walk/dash contact does not drain HP.
- **LAW:** Impulse moves are velocity, not displacement: the KCC still resolves walls and ground for each tick's step. Other combat moves keep their curve lunge.
- **TARGET:** When `PROJECTILE` Dynamics exist, use CCD or short substeps so fast bodies do not tunnel thin obstacles.
- **LAW:** Pooled ally projectiles (arrows, bolts) are kinematic and do not use Rapier CCD. Each frame's travel segment is a `castRay` (`sweepProjectile`): the first living hostile takes the hit, ground or a prop stops it, and dummies, corpses and allies are passed through.

---

## 5. Navigation & Multi-Unit Crowd Rules

### Macro-navigation (NavMesh)

- **LAW (now):** Macro-nav is **deferred**. There is no in-repo NavMesh bake pipeline. Do not invent runtime Recast / `@recast-navigation` bake in the critical path. Do not add `yuka` until a named milestone needs pathfinding (choke jams / open-map AI). ADR-001 still names **Yuka** as the future squad-AI library — Recast is rejected unless ADR-001 is revised.
- **TARGET:** Load a preauthored / simple strip NavMesh; carve walkable from static `GROUND` / `PROP` placement; AI follows waypoints → desired velocity → KCC. Yuka `SeparationBehavior` may **augment** (not replace) squad soft separation.

### Micro-steering & separation

- **LAW:** Soft ally–ally separation ([`apps/game/src/units/squad.ts`](../../apps/game/src/units/squad.ts), `CONFIG.party.separationRadius` / `separationStrength`) applied before `computeColliderMovement`.
- **LAW:** Follow / Hold / Charge + hostile chase use shared capsule whisker micro-steer ([`apps/game/src/ai/obstacleSteer.ts`](../../apps/game/src/ai/obstacleSteer.ts)) filtering `GROUND \| PROP`. Primary ±angle, then secondary ±75°/±110° when blocked; fully boxed → seek-blend 0 (side-slide / reverse). Desired velocity is deflected before ally KCC / enemy `setLinvel`. Tunables: `CONFIG.party.chargeWhisker*`, `CONFIG.enemy.steerWhisker*`. Allies snap to a deeper trail sample after ~0.85 s stuck; hostiles side-slide then abandon chase to home — no NavMesh this milestone.
- **LAW:** Agent budget — `CONFIG.party.maxIncludingHetman` ≤ **10** (Hetman + hireable allies); animated hostiles stay in the **tens** (see design doc §3.4). Design for Peak caps, not 30–80 skinned KCCs.

---

## 6. Debugging & Verification Standard

- **LAW:** Toggleable Rapier debug wireframe — `apps/game/src/physics/debugRenderer.ts` via `world.debugRender()` → `THREE.LineSegments`; off by default; **Shift+Backquote**. The same toggle shows the hero KayKit clip chip (`apps/game/src/ui/heroAnimDebug.ts`) and a name tag per body (`apps/game/src/physics/debugLabels.ts`). Names come from `body.userData = { name }`; a body with no name reads `unnamed`, so set one when you add a body.
- **TARGET (after NavMesh exists):** NavMesh debug overlay so walkable polygons can be checked against solids.
- **LAW:** Verify collider intent with the wireframe toggle plus playtest (Hetman blocked by PROP/GROUND; grass non-solid; debris does not stop KCC; izba stop at stone not sand/roof).

---

## Related

- [docs/tech/stack-and-budgets.md](../tech/stack-and-budgets.md) §3.3 — stack APIs; §3.4 — performance budget
- [ADR-001-tech-stack.md](../decisions/ADR-001-tech-stack.md) — version pins
- [ADR-003-visual-scale-juice.md](../decisions/ADR-003-visual-scale-juice.md) — visual scale vs physics capsule
- [world-gen-contract.md](../architecture/world-gen-contract.md) — heightfield as physics sink
