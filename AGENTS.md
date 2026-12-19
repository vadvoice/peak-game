# Volya — Project Instructions

## Current Phase

- **Stage 1 closed (2026-12-12):** Vite + three.js r187 + Rapier in `apps/game` — main character move/jump, follow cam, greybox, shove, HP UI; §4.2 accepted.
- **Main character + rank (2026-12-16):** Runtime type `MainCharacter` (`mainCharacterController.ts`); brotherhood rank in `@peak/contracts` (`CossackRank`, default **Kozak** → Hetman); **Hetman** is a rank title, not the player type name.
- **Stage 2 playable (2026-12-12):** Squad orders + EN barks/horn toast; §4.5 acceptance pending host playtest. Yuka deferred until NavMesh (physics-and-navigation-rules §5).
- **Directional loco (2026-12-16):** Main-hero body faces camera; W/S/A/D → walk/run / walkBack / strafe.
- **Cossack host orders (2026-12-16):** Default `none` (loose `looseLeash`); `1` Form Up = living flock (`formWalk` / `formMinKeepSpeed`); `2` Hold = fighters front + brace/riposte, ranged rear shoot; `3` Charge = hear→ack→`Dodge_Forward`→`chargeJog` (fighters close, ranged stop at fire range); toggle / Esc clears; empty Charge → `none`. Ally verbs: [ally-animation-matrix.md](docs/art/ally-animation-matrix.md).
- **Stage 2b closed (2026-12-12):** Saber damage + dummy HP, §1.6 impact-core juice, KayKit idle/walk/run on Hetman + Knight allies.
- **Main-hero anim Phase A (2026-12-16):** Verb map [main-hero-animation-matrix.md](docs/art/main-hero-animation-matrix.md) — defaults `Walking_B` / `Running_B` / `PickUp` / `Lie_Idle` / `Hit_A|B`; MovementAdvanced shipped for dash `Dodge_*`; CombatRanged shipped for squad archer/mage; hero Phase B later.
- **Melee pool (2026-12-20):** F/LMB random by weapon class (`combat.meleeCycle`), no immediate repeat. 1H (default sword / bronze saber): kick / punch plus `Melee_1H_Attack_Chop`, `Slice_Horizontal`, `Slice_Diagonal`, `Stab`, `Jump_Chop`. 2H (bronze axe): stab / spinning plus `Melee_2H_Attack_Chop`, `Slice`, `Spin`. Hired Rogues keep the 1H pool. Starting fighters use sword swings only. `Jump_Chop` plays in-place on the grounded plant — mesh hops, capsule stays down; strike is the landing chop. Brute tell is `stab2h`.
- **Squad fight roles (2026-12-20):** `CONFIG.party.startRoles` = fighter, fighter, archer, mage (`allyCount` 4). Fighters = Knight + sword + `shield_round` (chop/sliceH/sliceD/stab1h; Hold brace). Archer = Ranger + `bow_withString` (Bow_Draw→Release / Draw_Up→Release_Up; `Running_HoldingBow`; point-blank punch; range ~8). Mage = Mage + staff (Raise/Spellcasting/Spellcasting_Long → Magic_Shoot; point-blank punch; range ~7). Hired Rogues stay sword + full 1H pool; no hire class picker. Combat only on Follow / Hold / Charge. CombatRanged shipped for squad; Hetman stays melee. No muskets, no `Ranged_Magic_Summon`, no hero Phase B.
- **Hero melee plant (2026-12-19):** Swing is a committed verb — plant `80 ms`, `playFull` from `t=0` through `clipRecoverAt`, ease-out `stepDistanceM`, active cone sweep. Shared clock in `combat/strikeClock.ts`. Allies/hostiles still `playUpper` until the later body-commit pass, except ally `jumpChop` which uses `playFull` so the leap reads.
- **Hero slash mesh removed (2026-12-19):** Fight swings draw no yellow/tan slash ribbon or gold ground sector. Hit juice and whoosh/impact SFX stay. §1.6.
- **Hero strafe swap (2026-12-19):** A/D play the opposite KayKit `Running_Strafe_*` clip so mesh-left (`+X`) matches travel. Side dash uses the same `Dodge_Left` / `Dodge_Right` swap.
- **P0 scale contract (2026-12-12):** 1 unit = 1 m via `CONFIG.world` + `scale-table.json`.
- **P1 dress approach (2026-12-12):** Continuous Hexagon palisade + open gate, KayKit Builder house/tower, Quaternius verge props, Kenney grass/tree masses.
- **V0 strip rebuild (2026-12-15):** Single authored hub→fort chunk via `composeStrip`; heightfield sole ground truth (no ramp/bank/gate-floor boxes); `buildStripChunk` midground; APs in `CONFIG.landform.aps`.
- **P1 solid props (2026-12-15):** Play-ring solids seat on the heightfield and block with a mesh-matched fixed collider (palisade, verge, fort, hub, trees, rocks, chests). Grass and distance proxies stay non-solid. Practice dummy capsules are not spawned. §4.8b.
- **Verge placement (2026-12-15):** Path fences run along the road (`conform`), only near hub/fort (`distPOI` / `vergeSettlementRadiusM`); rocks use `embed` seating; foliage density follows man→wild.
- **Rock embed fix (2026-12-16):** `embed` pitches long footprints then plants on a ~0.45 m centroid neighborhood (not full-AABB max-lift) so wide Kenney rocks no longer hover; keep rock `targetHeight` near `world.rockHeight`.
- **Collision / smash / stuck (2026-12-15):** Trees use trunk capsules; destructible smash uses AABB closest-point; whisker secondary angles + ally/enemy stuck recovery (no NavMesh).
- **Stage 2c playable (2026-12-12):** Two-sided skirmish — hostile guards, ally role fight, saber swing, gate clear objective; §4.7 host playtest soft.
- **P3 identity (2026-12-12):** Hetman crimson sash/plume + warm-earth recolor; KayKit sword kept; CC0 punchy SFX one-shots.
- **Hetman identity (2026-12-19):** Procedural sash/plume removed (rigid clip on the skinned root); warm-earth recolor stays.
- **P4 Stage 3a hub (2026-12-12):** ~80×160 strip — south hire hub; path → fort; streaming deferred (W1 later).
- **Khutir hub dress (2026-12-16):** Hire clearing = well + ~5 izbas + market/lumbermill + farm plots + Kenney crops + Quaternius clutter; wider stamp/clear; ambient life POIs kept. Basement west-croft plank rings live in `CONFIG.hub.fences`.
- **Hub farm densify (2026-12-16):** West crofts (east dropped: river bank at hub z failed the channel test); Kenney wheat A, corn, turnip, melon, leafs shipped. Crops use `visible` PROP + soft candy (`dirtRow` dress-only). West-croft plank rings ship in `CONFIG.hub.fences`.
- **Forest fauna (2026-12-16):** Full Quaternius UAA — forest band (deer/stag/fox/wolf/husky/shiba) + hub livestock (cow/horse/alpaca/donkey); alert/return + temperament AI; atmosphere only — [fauna-behaviour-rules](docs/fauna-behaviour-rules.md).
- **Village NPC hire (2026-12-16):** Well-volume hire removed; Rogue / Rogue_Hooded wander NPCs at hub; `E` nearest villager promotes into squad (keeps mesh + sword).
- **Hub ambient life (2026-12-16):** Separate ambient-only NPCs cycle walk / blacksmith / horseCare (wagon) / bench relax with KayKit activity clips; hire wanderers unchanged.
- **M1 choke Follow (2026-12-13):** Superseded for formation shape by keep-up flock (2026-12-16); trail retained as blocked-path / stuck fallback only; player↔ally still non-colliding.
- **M2 obstacle steer (2026-12-15):** Shared capsule whisker micro-steer (`obstacleSteer`) on Follow/Hold/Charge + hostile chase; thinner Hetman capsule/KCC skin + gate throat inflate; §4.8d. No NavMesh/Yuka; hostiles stay Dynamic.
- **D1–D3 breakable world (2026-12-17):** Wood clutter (verge barrel/crate/fence + hub fences/stalls/crates/benches) — scale-table HP + `breakProfile`, plank shards, squash, Charge contact; soft crop/grass part; freer traverse (`autostep` ~0.85, `footprint` colliders, NPC hop); houses/wagon/palisade/rocks/chests/fauna stay solid; §4.8c.
- **KayKit collider decompose (2026-12-17):** Izbas = `building` (Stone/White/Metal meshes only — no Beige apron / Brown roof); market/lumbermill = `workshop`; fences = `rail`+top cap; wagon = hollow `shell`; hub crops = `visible` + soft candy. Shift+` toggles Rapier wireframe and the hero anim clip chip.
- **Hetman dash (2026-12-19):** Double-tap Shift while moving (camera-relative). Verb is clip-timed `Dodge_*` — plant `windupMs` **70** → ease-out burst `burstMs` **240** (~**4.5 m**) → plant `recoverMs` **90**; total **0.40 s**. FSM in `apps/game/src/player/dash.ts`. Juice per `docs/game-design-and-tech.md` §1.7 / §4.9; host playtest for tuning.
- **Hetman jump suite (2026-12-19):** Space plants `plantMs` **100**, then `Jump_Start` hop (`jumpVelocity` **7.6**, `airGravity` **−18**, apex ~**1.60 m**), `Jump_Idle` in air, `Jump_Land` + `landRecoverMs` **180**. Walk-off skips plant. FSM in `apps/game/src/player/jump.ts`. World `physics.gravity` stays **−22**. Host playtest for tuning.
- **Stage 3 command feel (2026-12-13):** Follow/Hold/Charge bark squash + pooled ground pulse + staggered ally hops + stance offsets; Horn gold pulse/sparks + trauma.
- **Charge rewrite (2026-12-16):** Staggered hear→ack→dodge → `chargeJog` seek (Hetman-leashed, whisker detour) → engage at role range (fighters melee; ranged stop at fire range); Horn = damage mult + small jog nudge (not rocket); auto-`none` on empty aggro.
- **Loot chests sandbox (2026-12-13):** Three iron chests in a row (gold / light / heavy); full reveal → floor eject; `E` pick + primary drop-swap; world E interact prompt (§1.8 / §4.10).
- **Interact UX (2026-12-16):** Nearest-target `E` chip + action bar — canon [interact-prompt-rules.md](docs/interact-prompt-rules.md) (no outline, no prop float, no proximity toast).
- **Hostile fight read (2026-12-17):** Three archetypes (`shieldGuard` / `twoHandBrute` / `lightRaider`) — [hostile-archetype-matrix.md](docs/art/hostile-archetype-matrix.md); single ground **life ring** = HP; windup **telegraph** separate; shield brace + KayKit `shield_round`.
- **Ally anim + HP (2026-12-16):** Shared KayKit pack + `allyCombatFeel` — fight `playUpper` through `clipRecoverAt` (`jumpChop` uses `playFull`); starting fighters sword swings, hired Rogues full 1H pool, archer/mage CombatRanged then point-blank punch; `Hit_B`, `Death_A|B`; per-role `squadRoles.*.maxHp` / guard scale / corpse despawn; reform revives survivors.
- **Golden-hour lighting (2026-12-17):** Sole `DirectionalLight` (world-fixed sun) + Sky PMREM bounce; soft Sky disc/HDR clamp + corona sprite; god light = player-anchored shaft quads (no screen-space radial pass — banding/smeat); sun azimuth 125°; day tune `CONFIG.lights` / `CONFIG.atmosphere` — [lighting-and-atmosphere.md](docs/art/lighting-and-atmosphere.md).
- **Day/night TOD + river Fresnel (2026-12-17):** Dev `N` cycles `CONFIG.lights.tod.day|night` (re-bake PMREM, fog, grade, shafts); river uses `MeshPhysicalMaterial` clearcoat/env Fresnel — [lighting-and-atmosphere.md](docs/art/lighting-and-atmosphere.md).
- **Title shell + critical preload (2026-12-18):** DOM title (`gameShell`) + campfire key art; Play gated on Rapier/hub strip/actors; nature/edge/fauna/ambient after enter; shared `loadGltf` cache — §1.9.
- **Animation principles (2026-12-19):** Quality lock [animation-principles.md](docs/art/animation-principles.md) from local `animation principles.mp4` — ease, anticipation, follow-through, staging, weight SFX; KayKit verbs unchanged; runtime uplift pending — §1.10.
- **Khutir basement (2026-12-19):** Start khutir is a basement live instance — `composeStrip` hub (`createHireHub` + rewritten `CONFIG.hub` west crofts / plank rings), heightfield `groundPaint` mask + 256 grain, `nearCover` LOD, south-meadow camp start (Kenney `campfire_stones` / `campfire_logs`; party Sit_Floor until first move/order). WORLD-GEN L4 mask buffers and the settlement generator stay future.
- **Settlement build rules (2026-12-19):** Quality lock [SETTLEMENT-BUILD-RULES.md](docs/architecture/SETTLEMENT-BUILD-RULES.md) from local `village:cities build rules.mp4` — nature builds land, then road → entry → lanes → irregular khutir lots; shipped bricks first. Live hub is the basement compose (`composeStrip` + `createHireHub` from `CONFIG.hub`); seed lots stay future.
- **Ground and vegetation (2026-12-19):** Quality lock [ground-and-vegetation.md](docs/art/ground-and-vegetation.md) — heightfield mask paint first, then near cover LOD, then clumps/trees; 60 FPS party-of-10. Live strip ships `groundPaint` mask + grain and `nearCover`; L4 buffers stay future.

## Repository Layout

- Root — pnpm workspace + Turborepo orchestration only (`package.json`, `pnpm-workspace.yaml`, `turbo.json`). No runtime source here.
- `apps/game/` — Runnable browser game (`@peak/game`). Future: `apps/api`.
- `packages/` — Shared libraries: `@peak/game-config` (tunables / types / layers), `@peak/contracts` (Zod wire/API schemas), `@peak/typescript-config` (tooling).
- `docs/vision.md` — North star.
- `docs/GDD.md` — One-page GDD (expand with `game-docs` when core loop exists).
- `docs/game-design-and-tech.md` — Full design + tech + Stage 1 acceptance.
- `docs/decisions/` — ADRs (`ADR-000` layout, `ADR-001` stack, `ADR-002` internal play-feel reference).
- `docs/art/` — Art brief, sourcing, `asset-manifest.json`; KayKit clip catalog: [kaykit-character-animations.md](docs/art/kaykit-character-animations.md); main-hero verb map: [main-hero-animation-matrix.md](docs/art/main-hero-animation-matrix.md); ally verb map: [ally-animation-matrix.md](docs/art/ally-animation-matrix.md); animation quality: [animation-principles.md](docs/art/animation-principles.md); ground paint / plants: [ground-and-vegetation.md](docs/art/ground-and-vegetation.md).
- `docs/architecture/` — Implementation readiness checklists; `PORTS.md` (local dev **3500–3505**, game **3500**); world land [WORLD-GEN-CONTRACT.md](docs/architecture/WORLD-GEN-CONTRACT.md); settlement lots [SETTLEMENT-BUILD-RULES.md](docs/architecture/SETTLEMENT-BUILD-RULES.md).
- `refs/assets/` — Third-party kits by role (`characters/`, `animations/`, `environment/`, `nature/`, `props/`); payloads gitignored — restore via `refs/assets/README.md`; copy into `apps/game/` selectively.
- `refs/inspiration/` — Mood art + local play captures (not runtime; see ADR-002).

## Core Rules

1. **Context7:** Read pinned versions from `docs/decisions/ADR-001-tech-stack.md` before querying library docs.
2. **Asset provenance:** Every shipped visual/audio/font in `apps/game/` needs a `docs/art/asset-manifest.json` row.
3. **Minimal scope:** Stage 1 = Hetman move/jump + follow camera + foggy greybox + knockback + HP UI (**Arsenal SC** primary, **Monomakh** accents). No squad AI yet.
4. **Skills:** Use `awesome-gamedev-agent-skills` via router; prefer `threejs-*` + `prototype-fast`.
5. **Party / camera:** Max 10 including Hetman (`CONFIG.party` in `@peak/game-config`); camera-relative WASD; high follow cam per `docs/game-design-and-tech.md` §1.5 and ADR-002.
6. **Packages vs apps:** Reusable types/constants/config → `packages/*`; Zod boundary schemas → `@peak/contracts`; engine glue → `apps/*`. Edit gameplay tunables only in `packages/game-config/src/config.ts` (see `.claude/rules/packages.md`).
7. **Visual scale juice:** After `fitHeight*` / `placeProp`, capture `rest = captureRestScale(root)`; squash/stretch = multiply from `rest`, restore with `copy(rest)` — never hard-code `(1,1,1)` ([ADR-003](docs/decisions/ADR-003-visual-scale-juice.md)).
8. **Prop seating:** Solids use `mountSolid` / `solidify` on the strip `HeightSampler`. Rock `embed` = pitch when long + centroid neighborhood plant (not full-AABB max-lift); keep rock scale near `world.rockHeight` — see `.cursor/rules/prop-seating.mdc` and [physics-and-navigation-rules](docs/physics-and-navigation-rules.md) §2.
