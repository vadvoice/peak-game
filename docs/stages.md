# Volya — Stage Map & Scope

> **Scope:** what each build stage delivers, its acceptance criteria and its playtest status. Stage history and "pending" notes live in [log/phase-log.md](./log/phase-log.md). Design intent: [design/game-design.md](./design/game-design.md) and [design/feel.md](./design/feel.md).

## 4. Stage 1 Prototype Scope (Vertical Slice)

**Goal:** Prove Hetman locomotion + high follow camera + jump + arcade shove in a **warm autumn foggy greybox** that hints at village/nature (lights, fog, instanced plant placeholders).  
**Out of scope:** Squad AI, hiring UI, open-world streaming, combat damage FSM, VO, networking.

### 4.1 Requirements

| ID | Requirement |
| --- | --- |
| S1-01 | Camera-relative WASD / left stick; sprint; **jump** when grounded |
| S1-02 | Character yaw eases toward move direction on XZ |
| S1-03 | High follow camera (behind, look-down); mouse/stick orbit; pitch/zoom clamps (§1.5) |
| S1-04 | Camera collision pull-in (ray/sphere) — no wall clipping |
| S1-05 | Rapier kinematic capsule + autostep/snap + gravity |
| S1-06 | Greybox “approach path”: ground, ≥2 ramps, stakes/blocks, simple fort/gate silhouettes |
| S1-07 | Warm directional light + fog + instanced grass/plant placeholders (swap-ready) |
| S1-08 | ≥5 dynamic dummies; shove/knockback impulses |
| S1-09 | HP readout stub: **Arsenal SC** for `current/max`; optional **Monomakh** accent label — English only; bar OK |
| S1-10 | Runs via `apps/game/` Vite dev server |

### 4.2 Acceptance criteria

1. `pnpm install && pnpm --filter @peak/game dev` → playable.  
2. Sprint, jump, ramp climb without jitter.  
3. Camera matches §1.5 framing (player lower-third, look into path) and does not clip.  
4. Dummy knockback reads clearly.  
5. Scene reads “warm autumn + fog + plants” even with placeholders.  
6. Arsenal SC + Monomakh load for HP UI (fallback system font if load fails).  
7. No squad AI required to pass.

### 4.3 Proposed `apps/game/` folder structure (ready for Stage 2)

```text
apps/game/
  package.json
  strip.html
  vite.config.ts
  tsconfig.json
  public/
    favicon.svg
    apple-touch-icon.png
  src/
    main.ts                 # boot renderer + loop
    config.ts               # speeds, camera clamps, physics constants
    input/
      actions.ts            # Move, Sprint, Jump, Look, Zoom
    rendering/
      createRenderer.ts
      lights.ts             # warm key + soft fill (autumn)
      fog.ts
    camera/
      followCamera.ts       # high follow + orbit + collision
    player/
      hetmanController.ts   # Rapier kinematic + camera-relative move + jump
    physics/
      world.ts
      layers.ts
    world/
      buildStripChunk.ts    # strip midground dress (path / palisade / foliage)
      foliage.ts            # InstancedMesh plant placeholders
      dummies.ts
    units/                  # Stage 2 roster
    ai/                     # Stage 2 Follow slots / Yuka
    villages/               # Stage 3 hire hubs
    audio/                  # Stage 2+ barks/SFX hooks
    ui/
      hpHud.ts              # Arsenal SC current/max; Monomakh accents
      debugHud.ts
    assets/
    styles/
      main.css
```

Fonts at scaffold: `refs/fonts/Arsenal_SC/*.ttf` + `refs/fonts/Monomakh/Monomakh-Regular.ttf` → `apps/game/public/fonts/` + manifest rows.

### 4.4 Stage map

| Stage | Focus |
| --- | --- |
| 1 | Hetman move/jump + follow camera + foggy greybox + knockback + Arsenal/Monomakh HP stub |
| 2 | Tight Follow squad (≤10) + Hold/Charge + English order barks + SFX |
| **2b** | **Combat readability (still greybox)** — saber hitbox + dummy HP, §1.6 impact-core juice, KayKit idle/walk/run |
| **P0** | **Scale contract (blocking before villages)** — 1 unit = 1 m; `CONFIG.world` + `scale-table.json`; debug ruler |
| **P1** | **Dress approach strip** — continuous palisade + gate, Builder cabin/tower silhouettes, verge props, Kenney grass/tree masses; still one chunk, no hire UI |
| **2c** | **Close the skirmish loop** — hostile damage, ally melee, saber swing read, skinned guards, clear-gate objective |
| **P3** | **Identity pass** — Hetman warm-earth recolor; KayKit sword kept; punchy SFX one-shots. Procedural sash/plume later removed (rigid clip) |
| **P4 / 3a** | **Village hub + hire** — elongated strip, khutir hub (well + izbas + market/crofts), hire to `partyHireableMax()`; path hub→fort; streaming deferred |
| **M1** | **Choke-aware Follow** — Hetman trail + lateral compress + trail/file retarget (§4.8) |
| **M2** | **Obstacle micro-steer** — capsule whiskers for Follow/Hold/Charge + hostiles; throat precision (§4.8d) |
| **P1 solids** | **Solid props** — local scale-table templates → fixed `Layers.PROP` at dressing/foliage; grass none (§4.8b) |
| 3b | Chunk streaming / wider map ([open-world-regions](./architecture/open-world-regions.md) W1+) |
| 4 | Volley / Tabor / Kharakternyk + capture/gold skirmish rules |

### 4.4b P0 — Scale contract (1 unit = 1 m)

**Goal:** One meter language for people, props, and colliders so Stage 3 kits are not authored against dollhouse/giant proportions.

| ID | Requirement |
| --- | --- |
| P0-01 | `CONFIG.world` holds `humanHeight` / `allyHeight` / `fenceHeight` / canopy band / `rockHeight` / `doorClearance` (`metersPerUnit = 1`) |
| P0-02 | Kit natives + `runtimeScale` + gate/palisade collider half-extents in `packages/game-config/src/scale-table.json` |
| P0-03 | `fitHeight` / `placeProp` in `loadGltf.ts`; characters use `world.humanHeight` / `allyHeight` |
| P0-04 | Test-chunk fence/trees/rocks + Rapier gate colliders derived from the table (no magic `5.5` / `1.2–1.6`) |
| P0-05 | Debug scale ruler (1 m / 2 m posts + silhouette); toggle with `` ` ``. **Removed in cleanup.** |

**Acceptance:** Standing next to fence/tree/rock, proportions feel intentional; ruler posts match world meters; capsule totals ≈ human/ally heights.

### 4.4c P1 — Dress the approach strip

**Goal:** Same playable chunk as Stage 1 (then **80×80**; live strip is now **~80×160**), but a screenshot that shares DNA with `refs/inspiration/art/world.jpeg` / fort approach — continuous palisade, cabin/tower silhouettes, verge clutter, foliage masses. Still one map; no hire UI / no open-world streaming.

| ID | Requirement |
| --- | --- |
| P1-01 | Hero architecture = KayKit Medieval Builder (`house`, `watchtower`, `well`); keep Hexagon fence/gate for palisade; Quaternius only for missing props (wagon, barrels/crates) |
| P1-02 | Continuous open-gate palisade + rear wall; remove greybox stakes / bare gate-floor box (dirt path through threshold) |
| P1-03 | Path verge: sparse along-road Kenney rails near hub/fort only + Quaternius settlement clutter/wagon |
| P1-04 | Cone placeholders → instanced Kenney grass/bush clumps; 15–30 tree masses + FG rock/tree frames |
| P1-05 | Warmer amber fog/lights/tint; all new ships in `asset-manifest.json` + `scale-table.json`. Raised bank **boxes** were dropped at V0 — heightfield is the sole ground. |

**Acceptance:** “Empty” complaint dies; approach still playable (ramps, gate opening, squad); screenshot reads fort approach / autumn depth.

### 4.4d P3 — Identity pass

**Goal:** Party reads as *your* fantasy host, not a generic KayKit Adventurers demo. Still not authentic Kozak kit.

| ID | Requirement |
| --- | --- |
| P3-01 | Hetman silhouette accent — procedural crimson sash (+ plume on BearHat) shipped, then removed (rigid meshes clipped inside the skinned root) |
| P3-02 | Warm-earth material nudge on Barbarian; muted earth on Knights; keep KayKit squat heights |
| P3-03 | Keep KayKit 1H sword on `handslotr` until a curved-saber props pipeline exists |
| P3-04 | Combat / order / horn use decoded CC0 one-shots under `apps/game/public/audio/sfx/` (oscillator fallback) |

**Acceptance:** Palette is warm earth not stock kit; saber/orders no longer pure beeps. Hetman still reads from Knights via hat/earth tint at follow-cam distance.

### 4.4e P4 — Stage 3 hub (before streaming)

**Goal:** One hire clearing south of the fort on an always-loaded elongated strip; grow the party toward cap. No W1 streaming yet.

| ID | Requirement |
| --- | --- |
| P4-01 | ~80×160 strip; hub clearing = well + market/lumbermill/farm/yard dress (no izbas: legacy houses are retired from villages); N wander hireable Rogue villagers (no hire ring) |
| P4-02 | `E` on nearest villager in `hub.interactRadius` promotes them while `allies.length < partyHireableMax()`; toast Hired / Party full |
| P4-03 | Dirt path continuous hub → fort gate; spawn at the south-meadow camp sit; same scale table |
| P4-04 | Streaming / WorldGraph / minimap **out of scope** (next: open-world-regions W1) |
| P4-05 | Ambient-only life NPCs (`hub.ambientCount`) cycle forever through authored POIs: walk / blacksmith (anvil) / horseCare (wagon stand-in) / relax (bench); KayKit sit/hammer/interact clips; not hireable |
| P4-06 | Hub west crofts denser (east dropped: river bank at hub z); Kenney crops + plank rings; full UAA fauna — forest band + hub livestock; alert/return + temperament AI; atmosphere only — [fauna-behaviour-rules](./systems/fauna-behaviour-rules.md) |

**Acceptance:** Sit at camp, stand on first move/order, walk camp → maidan → mill → bank → fort; hire villagers from 4 toward 9 allies; ambient NPCs keep cycling benches/forge/wagon/walks without stealing hire outlines; scale/gate/squad still playable. Ground reads autumn paint, not ochre fill ([ground-and-vegetation](./art/ground-and-vegetation.md)). L4 buffers and the settlement generator stay future.

### 4.5 Stage 2 — Squad Follow / Orders

**Goal:** Commander-in-the-fray — default **no order** (loose slow catch-up); bark Follow / Hold / Charge; toggle active order or Esc clears back to none.

**Out of scope:** Yuka/NavMesh (optional 2e if ramps break lerp), hiring UI, Volley/Tabor, Ukrainian VO, full §1.6 saber VFX stack.

**Starting roles (2026-12-20):** mix `fighter, fighter, archer, mage` (`allyCount` 4). Follow-cam read: Knight + sword + `shield_round`, Ranger + `bow_withString`, Mage + staff. Archer range ~8; mage ~7. Hired Rogues stay sword fighters (full 1H pool; no hire class picker). Combat only on Follow / Hold / Charge. Hetman stays melee. No muskets, no `Ranged_Magic_Summon`, hero Phase B later.

#### Requirements

| ID | Requirement |
| --- | --- |
| S2-01 | Spawn `CONFIG.party.allyCount` kinematic allies (Stage 2 start = 4) on a soft orbit; ground-ray Y independent of hero jump |
| S2-02 | Default **`none`**: allies idle near hero; only slowly catch up beyond `looseLeash` at `looseMaxSpeed` — no orbit pressure, no combat seek |
| S2-03 | **Form Up** (`1`): living keep-up flock — hear→ack, jittered orbit at `keepUpComfort` ± `keepUpJitter`, `formWalk` / `formCatchUp`, floor `formMinKeepSpeed`; toggle again → `none` |
| S2-04 | **Hold** (`2`): Hetman-anchored front arc (`holdArc*` + `holdAnchorLagSec`) drifts with hero; shuffle at `holdShuffle`; fighters front + brace (`setBrace` / `Melee_Blocking`); ranged sit `holdRangedBackM` behind and shoot (no brace); fight in range only — no chase off the line |
| S2-05 | **Charge** (`3`): staggered hear→ack→`Dodge_Forward`→seek at `chargeJog` (not catch-up sprint); Hetman-leashed aggro; fighters close to melee; ranged stop at fire range; Horn = damage mult + small jog nudge; empty aggro → auto `none` |
| S2-06 | Clear: press active order again or **Esc** → `none` (no bark) |
| S2-07 | English bark toasts (Monomakh): `Form up!` / `Hold the line!` / `Charge!` |
| S2-08 | Horn (`R`): toast + cooldown; timed buff (`hornBuffMs`) grants Charge damage mult + small jog nudge (`hornChargeSpeedMult` ≤ 1.08) |
| S2-09 | Party tunables live in `@peak/game-config` (`CONFIG.party` / `CONFIG.orders`); `Layers.ALLY` |
| S2-10 | Cap growth later toward `partyHireableMax()`; do not exceed `maxIncludingMainCharacter` |
| S2-11 | Ally anim verbs per [ally-animation-matrix.md](./animation/ally-animation-matrix.md) (ack + Charge dodge + fighter Hold brace/riposte + fighter melee + archer bow + mage cast). Loco: speed ramp, honest displacement, relative strafe/back on Hold/Form, sequence lock, `Idle_B` seed. Melee: strike clock + sweep; planted `playFull` |

#### Acceptance criteria

1. `pnpm --filter @peak/game dev` → spawn with no order highlighted; walk far → slow catch-up only.
2. `1` → Form Up living cloud (no idle freeze >0.3 s while ordered); `1` again or Esc → none.
3. Near hostiles, `2` → fighters on the front arc brace when settled; archer/mage sit rear and shoot; wall **drifts** when you move; fight in range without abandoning the line.
4. `3` → rear ranks delay, ack, dodge, then jog (not catch-up sprint); fighters close to melee; ranged stop at fire range; empty aggro → none.
5. Order barks + horn cooldown toast readable (Arsenal/Monomakh hierarchy).
6. Yuka not required to pass — add only if ground-seek fails on ramps/stakes.

### 4.6 Stage 2b — Combat readability (greybox skirmish)

**Goal:** Still inside the test chunk — saber hits that damage dummies, impact-core juice, and locomotion anims so the greybox feels like a skirmish, not a walking simulator.

**Out of scope:** Villages / hire / open map, Yuka, pistol, full §1.6 arc-ribbon melee stack, enemy AI / damage to Hetman, Ukrainian VO, role variety.

#### Requirements

| ID | Requirement |
| --- | --- |
| S2b-01 | F / LMB saber cone (`CONFIG.combat`) damages alive dummies + knockback; returns hit list |
| S2b-02 | Dummies have HP / death / respawn (`CONFIG.dummy`); Charge contact applies `chargeDamage` |
| S2b-03 | On saber connect: §1.6 impact core — hitstop + emissive flash + stylized splat + follow-cam shake (`CONFIG.juice`); `prefers-reduced-motion` skips shake |
| S2b-04 | Impact SFX only when at least one dummy is hit |
| S2b-05 | KayKit `Idle_A` / `Walking_B` / `Running_B` on main hero + 4 Knight allies via `AnimationMixer`; speed-driven crossfade (see `docs/animation/main-hero-animation-matrix.md`, `docs/animation/ally-animation-matrix.md`) |
| S2b-06 | Combat / juice / dummy tunables live in `@peak/game-config`; shipped GLBs listed in `docs/art/asset-manifest.json` |

#### Acceptance criteria

1. `pnpm --filter @peak/game dev` → F/LMB saber reduces dummy HP; knockback still reads; dead dummies grey out and respawn.
2. On hit: brief hitstop + flash + warm splat + short shake (reduced-motion: no shake).
3. Hetman (Barbarian) + 4 Knight allies play idle/walk/run matching horizontal speed on Follow/Charge.
4. Greybox reads as a skirmish loop, not a walking sim.

The live strip no longer spawns the gray practice capsules (`encounter.dummies` is empty). Saber practice on the map is the hostile Knights — see S2c-04. Live start mix is Knight / Ranger / Mage — see §4.5 starting roles.

### 4.7 Stage 2c — Close the skirmish loop (P2)

**Goal:** Fighting with the host feels dangerous and responsive — Follow into fight → Hold → Charge → saber — without the fight feeling one-directional. Still one dressed chunk (Stage 2c **80×80**; live strip **~80×160**).

**Out of scope:** Pistol, Volley, Tabor, Yuka/NavMesh, roles, capture A–F letters, ally HP/downed, horn buff, curved Hetman blade / atlas recolor (P3), §1.6 trail layers 3–5.

#### Requirements

| ID | Requirement |
| --- | --- |
| S2c-00 | Shared `Damageable` + `sweepCone` + combat event queue; saber / Charge / juice no longer hard-typed to `Dummy`; player-involved hitstop only; mixers get `dt = 0` during freeze |
| S2c-01 | Hostile melee strings (each beat windup ≥250 ms, coil + glint tell), attack tokens (≤2 on Hetman), stagger that cancels the string; Hetman HP → `hpHud.setHp`; i-frames + knockback; soft-fail death overlay + Space respawn; out-of-combat regen |
| S2c-02 | Allies fight by role on Follow / Hold (in range only) / Charge (per-ally nearest): fighters melee, archer/mage shoot then point-blank punch; KayKit hit/death parity + `squadRoles.*.maxHp`; corpse despawn frees hire slot |
| S2c-03 | KayKit weapon-class pool clip (`playFull` on the hero) + sword on `handslotr`; attack buffer; whoosh on swing vs impact on connect |
| S2c-04 | Hostile mix: shield guards / 2H brutes / rogue raiders; one ground life ring = HP; wind-up tell is coil + weapon-tip glint. Practice dummy capsules are not spawned |
| S2c-04a | **Fort duty (2026-12-20):** Before aggro, guards run `CONFIG.enemy.duty` travel/act (post, patrol, pace, skirmish, lookout, drill) with per-spawn loadouts; `alert` faces/braces (`alertLingerSec`) before chase; neighbour wake → alert; leash/disengage resumes **home post** not spawn freeze. Duty/alert unchanged; combat is melee strings + tokens — [hostile-duty-rules.md](./systems/hostile-duty-rules.md). |
| S2c-05 | One objective: clear 6 gate guards; banner flips blue→red; objective HUD + win toast; Enter restarts |

#### Acceptance criteria

1. Host can be killed; every hit on the Hetman was telegraphed by a readable coil (≥250 ms) + glint; HP bar, death tip-down camera, and Space rise work.
2. Allies kill hostiles without the player on Follow / Hold / Charge; miss SFX ≠ hit SFX; full scrum does not stutter from global hitstop.
3. Follow into fight → Hold → Charge → saber → gate taken (banner + toast) reads as a two-sided skirmish.

Tunables: `CONFIG.enemy` / `CONFIG.encounter` / extended `CONFIG.combat` / `CONFIG.hp` / `CONFIG.juice` in `@peak/game-config`.

### 4.8 Independent hero + squad orders (was M1 formation)

**Goal:** Main hero moves freely with camera-facing directional loco. Default squad state is **no command** (loose leash). Form Up is an explicit living flock; Hold is a Hetman-anchored drifting saber-wall; Charge is a staggered hear→dodge→jog attack signal.

**Out of scope:** ally directional strafe/back clips, Yuka/NavMesh. Whiskers: §4.8d. Solid props: §4.8b. Full order table: §4.5.

#### Requirements

| ID | Requirement |
| --- | --- |
| M1-01 | Keep player↔ally (and ally↔ally) Rapier non-colliding; soft separation only |
| M1-02 | Main-hero body yaw tracks camera forward; WASD camera-relative; loco uses walk/run / `Walking_Backwards` / `Running_Strafe_*` |
| M1-03 | Default `none`: catch up only beyond `looseLeash` at `looseMaxSpeed`; Form Up = liquid jittered keep-up (`keepUp*` + `formWalk` / `formCatchUp` / `formMinKeepSpeed`) |
| M1-04 | Form Up: if path to target blocked → trail breadcrumb fallback; stuck snap near hero |
| M1-05 | Hold = drifting front arc (`holdAnchorLagSec`); Charge = hear→ack→dodge→`chargeJog`; empty Charge aggro → `none`; trail resets on reform/respawn |

#### Acceptance criteria

1. Hire to `partyHireableMax()` (9); Follow through the open gate without requiring a rear-file snake.
2. W/S/A/D at fixed camera: forward walk/run, back walk, left/right strafe; body stays camera-facing.
3. Main character never stops because of allies (collision filters unchanged).
4. Open-field Follow reads as a liquid cloud; no-command reads as idle until distance grows large.

Tunables: `CONFIG.party.loose*` / `keepUp*` / `form*` / `hold*` / `chargeJog*` / `orderReact*` / `trail*` in `@peak/game-config`.

### 4.8b Solid props — map collision (P1 follow-on)

**Goal:** Every play-ring solid sits on the heightfield at its base and blocks Hetman, allies, and hostiles, without jamming the open-gate throat or z-fighting the ground. Grass stays non-solid.

#### Requirements

| ID | Requirement |
| --- | --- |
| SP-01 | Scale-table keeps destructible HP. Box sizes come from the seated visible bounds in meters (prop scale included), not a second hand-placed layout |
| SP-02 | `mountSolid` / `solidify` at every solid place site. Upright props sit on the height sample under the support band (lowest ~12 cm of the mesh) plus ~4 cm. Long palisade, wagon, and path-verge rails use `conform`; rocks use `embed` (pitch when long, then centroid-neighborhood plant ~0.45 m + ~1 cm — not full-AABB max-lift). Keep rock heights near `world.rockHeight` (flat Kenney meshes explode XZ when over-scaled). Palisade and gate stay `Layers.GROUND`; other solids stay `Layers.PROP` |
| SP-03 | Grass/bushes/distance proxies = no collider. Rocks/crates = visible AABB; **houses** = `building` (Stone/White/Metal meshes); **market/lumbermill** = `workshop`; **hub crops** = visible + soft candy; **fences** = `rail`+cap; **wagon** = `shell`; **trees** = trunk |
| SP-04 | Hetman, allies, and hostiles already filter `GROUND \| PROP`. A hidden door mesh is omitted from the gate box so the throat stays open |
| SP-05 | Hire-hub wells, fort buildings, verge rails, and loot chests use the same helper. A new blocking kit that only calls `placeProp` is a hole. Village houses are retired (legacy-house rule) |

#### Acceptance criteria

1. Palisade and verge rails stop the Hetman; the base sits on the dirt without a texture slash.
2. Rocks, trees, crates, houses, and wells block. Grass does not.
3. Hire a full party; Follow through the open gate still clear.
4. No gray practice capsules on the strip.

**Out of scope (at P1 solids ship):** micro-steer (later §4.8d), trimesh hulls, migrating the gate off `GROUND`. (Verge fence posts and barrels/crates stay destructible in §4.8c; the body is the seated mesh, HP stays on the scale-table row.)

### 4.8c Destructible wood + soft candy (D1–D3)

**Goal:** Saber / Charge / ally melee break tagged **wood** clutter — collider removed, wood-plank shards + squash anticipation, path opens. Hub yard fences/stalls/crates/benches smash the same way. Hub crops use **`visible` PROP** blockers **and** soft-candy part on saber/dash (`dirtRow` dress-only). Verge grass parts with no collider. Fort houses, wagon, palisade, rocks, wells, loot chests, fauna stay solid / non-combat. Walk/dash contact does **not** drain prop HP.

#### Requirements

| ID | Requirement |
| --- | --- |
| DP-01 | Scale-table: `destructible: true` + `hp` + `breakProfile: wood` (`fence-post` ~2, `barrel` ~3, `crate` ~4 sabers; hub fence/stall/crate/bench rows). Helper `hitsToBreakHp` documents saber math |
| DP-02 | `CONFIG.destructibles` — shard pool 24, sink ~2.5 s, despawn ~4 s, `maxBreaksPerSec` 12, `colliderScale` ~1.02, break squash ms |
| DP-03 | Intact = fixed `PROP` (visible AABB or `footprint` slab / trunk capsule); shards = dynamic `DEBRIS` (no KCC block) |
| DP-04 | Hetman + ally melee cones **and** Charge body-contact (`chargeDamage` / `chargeContactRange`) call `takeHit`; walk/dash do not |
| DP-05 | `propBreak` — wood SFX + smoke/dust + shake (no kill hitstop); non-lethal = chip SFX + wobble |
| DP-06 | Swings hit **all** neutrals in cone (nearest-first); break budget still caps shard VFX |
| DP-07 | Soft foliage (hub crops + verge grass instances) part on saber cone / dash radius — no HP, no fauna |

#### Acceptance criteria

1. Smash barrels/crates/fence during a gate fight; walk through broken spots; shards gone by ~4 s.
2. Hub wood smash opens yard gaps; houses / wagon / palisade / chests do not break.
3. Charge body-contact opens clutter; walk/dash into a barrel leaves it intact.
4. Several props in one saber cone can all take damage; FPS holds under pool + breaks/sec.
5. Prop hit: wood flash/splat/wobble + chip SFX; break: squash → plank shards + smoke/dust.
6. Crops/grass part on swing/dash; fauna untouched.
7. Autostep ~0.85 m walks onto benches; Hetman jump / NPC hop mounts taller crates.

### 4.8d M2 — Obstacle micro-steer + precise holes

**Goal:** Allies and hostiles bypass solid props on the way to their goals; Hetman and the party fit open gate throats without jamming. Local whisker steering only — **no** NavMesh / Yuka / hostile KCC migration.

**Out of scope:** Macro pathfinding, ally↔player Rapier collision, Rapier debug wireframe, trimesh world colliders.

#### Requirements

| ID | Requirement |
| --- | --- |
| M2-01 | Shared capsule shape-cast whiskers ([`apps/game/src/ai/obstacleSteer.ts`](../apps/game/src/ai/obstacleSteer.ts)) vs `GROUND \| PROP`; secondary ±75°/±110° + zero seek-blend when fully blocked |
| M2-02 | Follow / Hold / Charge ally seek uses the shared helper before KCC `moveAlly` (Charge kept); ~0.85 s stuck → trail snap recovery |
| M2-03 | Hostile chase / home / ring locomotion steers desired XZ before Dynamic `setLinvel`; stuck → side-slide then home |
| M2-04 | Door cutouts inflate ~6 cm on the opening axis; Hetman capsule + `controllerOffset` stay hole-friendly |
| M2-05 | M1 trail / choke compress unchanged; party↔party still non-colliding |
| M2-06 | Trees block with trunk capsules only; destructible smash uses AABB closest-point |

#### Acceptance criteria

1. Hire to `partyHireableMax()`; Follow through the fort open gate without allies pinning on jambs.
2. Allies walk around verge trees/crates toward slots instead of pressing into them; no permanent freeze in props.
3. Hostiles chase around solids into melee range (still Dynamic bodies); jammed chase recovers or returns home.
4. Hetman walks the visual throat and between trees / under canopy; PROP/GROUND still block dash/walk.
5. Saber/Charge barrels and fence rails (including near an end) break.

Tunables: `CONFIG.party.chargeWhisker*`, `CONFIG.enemy.steerWhisker*`, `CONFIG.physics.controllerOffset`, `CONFIG.player.capsule*`.

### 4.9 Hetman double-tap dash (playable)

**Goal:** Hetman **dashes** on **double-tap Shift** while moving (camera-relative), so the commander can pop through a scrum or out of a shove. Feel follows §1.7 (clip-timed plant → ease-out burst → plant/recover) around the **0.40 s** KayKit `Dodge_*` clips, not a 160 ms blink.

**Out of scope:** Gamepad flick, ally dash, Ghost step (Kharakternyk), dash-strike, new locomotion clips, cooldown toasts, WASD double-tap. Air-dodge is §1.11, not this ground verb.

#### Rules

1. Double-tap **Shift**: press, release, press again within `tapWindowMs`, while a move key is held. First Shift is sprint. Standing still does not dash.
2. Dash direction = camera-relative `getMove()` at commit. Body stays camera-facing.
3. Burst uses the Rapier KCC (PROP/GROUND block and slide). Distance is **attempted** metres, not guaranteed. Walls may cut burst into recover.
4. During wind-up / burst / recover, WASD does not steer. After recover, held keys resume walk/sprint.
5. Ground dash while downed, airborne, or while saber is in anticipation/active, is ignored. Recover may dash. Cooldown starts at commit and covers the full verb. Airborne double-tap Shift uses the short air-dodge (§1.11), once per air.
6. Juice layers per **Dash** recipe in §1.6; ship motion + whoosh/skid first. `Dodge_*` plays at about authored speed for the whole verb.

#### Numbers

All **[ASSUMPTION]** until host playtest. Own them in `CONFIG.player` / `CONFIG.juice` when coded — do not fork copies in `apps/game`.

| Name | Value | Unit | Watch in playtest |
| --- | --- | --- | --- |
| `tapWindowMs` | 250 | ms | Accidental dashes while stutter-sprinting vs missed skilled taps |
| `distance` | 4.5 | m | ~2× capsule stack; enough to leave a melee cone, not skip the gate throat |
| `windupMs` | 70 | ms | Coil / plant must read before travel |
| `burstMs` | 240 | ms | Travel window; ease-out |
| `recoverMs` | 90 | ms | Plant / clip settle |
| `dashEaseK` | 1.8 | — | Higher = more front-loaded |
| `dashCooldown` | 0.70 | s | Must stay ≥ wind-up+burst+recover (0.40 s) |
| `dashIFrames` | wind-up + burst | s | Recover is hittable |
| `dashStretch` | 0.18 | scale | Mesh only |
| `wakeCount` | 4 | — | Readability vs fill rate |
| `dashCameraLead` | 1.1 | m | Hetman must stay in lower third (§1.5) |

Walk 6.8 m/s · sprint 11.5 m/s stay as they are. Verb total **400 ms** matches `Dodge_*`. Dash peak ≫ sprint during burst, then plant.

#### Requirements

| ID | Requirement |
| --- | --- |
| HD-01 | `InputActions` exposes `consumeDash(): { x: number; z: number } \| null` from double-tap Shift while moving; `e.repeat` ignored; blur clears tap memory |
| HD-02 | Dash FSM in `player/dash.ts`: wind-up / burst / recover; KCC + ease-out; no teleport |
| HD-03 | Camera-relative dir; yaw snaps to camera-facing; clip = `Dodge_Forward` / `Back` / `Left` / `Right` |
| HD-04 | Whoosh on burst start, skid on recover/plant (CC0 one-shots; manifest row) |
| HD-05 | Wind-up / burst / recover mesh squash (reduced-motion: skip) |
| HD-06 | Dust puffs at start, along the path and at the stop (`feel/dustPool.ts`); optional camera-space speed lines |
| HD-07 | Follow cam look-at lead along dash dir, then decay; collision pull-in unchanged |
| HD-08 | Follow allies do not dash; trail/catch-up unchanged |
| HD-09 | Controls hint: `double-tap Shift dash` |
| HD-10 | Tunables only in `@peak/game-config` + validate (`windupMs`/`burstMs`/`recoverMs` > 0, distance > 0, tap window in (100, 400] ms, cooldown ≥ full verb) |

#### Acceptance criteria

1. Double-tap Shift + W (camera-forward) pops the Hetman ~4–5 m along the look direction across the ~0.40 s verb; Shift alone still sprints; standing still does not dash.
2. Shift-dash + A/D strafes camera-left/right; S dashes camera-back. Matching `Dodge_*` plays at about real clip speed, with a visible plant before and after travel.
3. Dash into a house/barrel **slides or stops** — no clipping through PROP.
4. First W still walks with **no extra delay** vs today’s locomotion. First Shift still sprints.
5. Burst reads as **not** an ice slide: visible coil, stretch, whoosh, skid (even before dust).
6. Four Follow allies remain a blob/snake; they catch up, they do not teleport.
7. Saber swing cannot be dashed away mid-active; after recover, dash works.
8. `prefers-reduced-motion`: dash still moves; whoosh/skid remain; no speed lines / lead / squash / dust.

Tunables: `CONFIG.player.dash`, `CONFIG.camera.dashLookLeadM` / `dashLeadDecayMs`, `CONFIG.juice.dashWakeIntervalMs` in `@peak/game-config`.

### 4.10 Loot box reveal (sandbox playable)

**Goal:** Three **metal chests in a row** (gold / light / heavy); full RewardReveal open; contents **arc to the floor**; `E` picks gold or weapons with **primary drop-swap**; **world E prompt** on nearest interactable.

**Out of scope:** Inventory UI, gold ledger, networking, smashable loot chests, OutlinePass, `Chest_Legendary` re-export.

#### Requirements

| ID | Requirement |
| --- | --- |
| LB-01 | Straight row, shared yaw, `rowGapM` clearance; verge `Crate_Wooden` smash-only |
| LB-01b | Ship `Chest_Iron` + `Coin_Pile` + bronze sword/axe; `prop-loot-chest-iron` |
| LB-02 | Phased open per §1.8 ms table + `Chest_Open` |
| LB-03 | Outcomes `gold` / `weapon_light` / `weapon_heavy` eject to floor pickups |
| LB-04 | Weapon `E` equips and drops previous primary as floor pickup; gold `E` consumes |
| LB-05 | Screen-projected E chip on nearest of pickup → chest → villager |
| LB-06 | Pooled VFX + trauma; no runtime lights |
| LB-07 | `prefers-reduced-motion` short path |
| LB-08 | Tunables in `CONFIG.loot` + validate |

#### Acceptance criteria

1. Three metal chests in a straight line with a small gap; same facing.
2. Open = anticipation → lid → juice → eject (gold pile or weapon on ground).
3. Weapons on ground; `E` equips and old weapon appears on the floor; can swap back.
4. Gold pile `E` → “Gold!” toast; no hand mesh.
5. Nearest interactable shows a gold E chip above it until you leave range.
6. Wooden verge crates still smash-only.

Tunables: `CONFIG.loot` in `@peak/game-config`.

---

