# Volya — Project Instructions

Short entry point for agents. Doc map and where each kind of fact lives: [docs/README.md](docs/README.md). Dated history: [docs/log/phase-log.md](docs/log/phase-log.md).

## Start here

- **Dev pads:** `/` = overworld map (landing; walk Greater Ukraine, answer signals) · `/strip.html` = the strip battle (`?mission=<id>` from a signal) · `/lab.html` = the one test pad: hero combat, hostiles, dummies, cannon, destruction and the house (`?scene=stress` for the 100-oak test; `?coop=new` = co-op room; `pnpm dev` also starts the server; `pnpm check-lab` is the smoke check). `?body=kozak` swaps the hero model on any entry. Ports: [ports](docs/architecture/ports.md).
- **Feature status:** [docs/GDD.md](docs/GDD.md). **Stage scope and acceptance:** [docs/stages.md](docs/stages.md).
- **Glossary** (Hetman vs Kozak, orders, archetypes): [docs/GLOSSARY.md](docs/GLOSSARY.md).

## Current state

One line per system. The rule or tuning lives in the linked doc; the dated detail lives in the phase log. "Playtest pending" = built, not yet confirmed on a host machine.

| System | State | Read |
| --- | --- | --- |
| Stages 1, 2b closed; 2 and 2c playable | Stage 2 acceptance pending playtest | [stages](docs/stages.md) |
| Hetman locomotion, dash, jump, gestures | Shipped; tuning from host playtest | [game-design](docs/design/game-design.md), [feel](docs/design/feel.md) §1.7, §1.10–1.11 |
| Lab sit on chairs and stools (hold E beside a seat; any move or action stands) | Built: `seats/seatHold.ts`, `seats/seats.ts`, `CONFIG.seat`; `check-sit` green; sit pose and height untuned, host playtest pending | [interact](docs/systems/interact-prompt-rules.md) §8 |
| Hero stamina (sprint pool, EXHAUSTED, second wind) | Built: `player/stamina.ts`, `CONFIG.player.stamina*`; `check-stamina` green; host playtest pending | [phase log](docs/log/phase-log.md) |
| Hero F / LMB strings (kick and sword) | One move machine on `COMBO_MOVES`; old 1H combo graph removed; host playtest pending | [main-hero matrix](docs/animation/main-hero-animation-matrix.md), [feel](docs/design/feel.md) §1.6 |
| Combat Hopak kicks and sword strings, juice, combat text | Chunks 1–3 shipped; F rolls kick or sword string; both on the Hopak machine; playtest pending | [combat tuning](packages/game-config/src/CombatConfig.ts), [feel](docs/design/feel.md) §1.6 |
| Squad orders, roles, allies, animation | Rebuilt as brain commands (follow, hold, charge); host playtest pending | [ally matrix](docs/animation/ally-animation-matrix.md), [stages](docs/stages.md) §4.5, [phase log](docs/log/phase-log.md) |
| Unit brains (hostile, squad, villager, militia) | Built on the `@peak/sim` brain runner; militia placeholder posts in hub; co-op server not migrated; host playtest pending | [phase log](docs/log/phase-log.md), `packages/sim/src/brain` |
| Spirit of Revenge (summon, plant saber, giant spirit swings, slam wind burst) | Built in the lab; Timed, no meter: a cooldown after the return; chosen on the skill wheel; host playtest pending | [spirit of revenge](docs/design/spirit-of-revenge.md), [phase log](docs/log/phase-log.md) |
| Awareness rings, threat tips (alarm `!`, windup flash) | Built; type check green; host playtest pending | [duty](docs/systems/hostile-duty-rules.md), [phase log](docs/log/phase-log.md) |
| Hostiles: archetypes, fort duty, fort yard | Shipped | [archetypes](docs/systems/hostile-archetype-matrix.md), [duty](docs/systems/hostile-duty-rules.md) |
| Hostile pack: flanking, combos, hero knockdown and get-up | Built; `check-pack-tactics` and headless `check-pack-lab` green; host playtest pending | [archetypes](docs/systems/hostile-archetype-matrix.md) §Pack tactics |
| World: strip, hub, khutir, solids, breakables | Shipped | [stages](docs/stages.md) §4.4–4.8, [physics](docs/systems/physics-and-navigation-rules.md) |
| Fauna (forest band, hub livestock) | Shipped | [fauna](docs/systems/fauna-behaviour-rules.md) |
| Destruction lab: stress scene, house, kegs, rubble, chips, watchtower (solid wall blocks), lab-town lumbermill | Lab only; cannon and house playtest passed; lumbermill host playtest pending | [destruction pilot](docs/destruction/pilot.md) |
| Object levels: atom, molecule, organism on every library entry; Shift+Backquote label shows the level | Built (ADR-007); `check-objects` green; shatter, collapse and fell bodies unnamed; host playtest pending | [ADR-007](docs/decisions/ADR-007-object-levels.md), [placeable objects](docs/architecture/placeable-objects.md) |
| Loot chests, interact prompt | Shipped | [interact](docs/systems/interact-prompt-rules.md), [design](docs/design/game-design.md) §1.8–1.9 |
| Coin economy (strip) | Built: run wallet, chest payout, hire cost, coin counter and pips; coin sounds reuse existing clips; castle wiring not done; headless check pending; host playtest pending | [design](docs/design/game-design.md) §1.8, [phase log](docs/log/phase-log.md) |
| Overworld landing (3D Greater Ukraine map, distress signals) | Built: walk, aurora border, dark matter, E tooltip over the nearest signal, E opens a mission dialog, E starts, Esc closes; ten signals: nine enter the strip with `?mission=`, `wild-field` opens `world.html?mission=wild-field` (seed kept in localStorage, win clears it); a won gate fight records the signal (`volya.liberated`); headless walk check passes; host playtest pending | [design](docs/design/game-design.md) §Engage, `apps/game/src/overworld/` |
| Castle village life (six job loops on lanes, comic panic) | Built in the lab: routed loops, panic acts and carried sacks and buckets pass headless checks; hand grip not yet playtested | [world-gen](docs/architecture/world-gen-contract.md) §10f, [phase log](docs/log/phase-log.md) |
| Lighting, grade, day/night | Shipped; look-core playtest pending | [lighting](docs/art/lighting-and-atmosphere.md) |
| Quality locks: animation, ground, settlements | Locks; runtime uplift pending where noted | [animation](docs/animation/animation-principles.md), [ground](docs/art/ground-and-vegetation.md), [settlements](docs/architecture/settlement-build-rules.md) |
| Open-world regions, world-gen contract | Designed; generator later | [regions](docs/architecture/open-world-regions.md), [world-gen](docs/architecture/world-gen-contract.md) |
| Multiplayer | Invite co-op lab spike (move/jump only, `lab.html?coop=new`); LAN playtest pending | [future-multiplayer](docs/architecture/future-multiplayer.md) |
| Agent art / visual skills | Out-of-band tools; runtime is the browser tab only | [model pipeline](docs/art/model-creation-pipeline.md) |
| Command wheel (Tab ring: squad orders + skills, digits 1-7, liquid cooldown) and ritual dance (WASD / arrow steps) | Built: orders fire at once, skills dance (a wrong step ends the dance); liquid fill is an experiment (matte-rule exception); orders run in lab too through the shared `ai/heroCommands.ts`; revenge slice greys when it cannot plant; `check-hero-commands` and `check-lab-orders` green; browser checks pass; host playtest pending | [skill wheel](docs/systems/skill-wheel.md) |
| Birds and Diving Eagle (sky flock; fourth skill slice: approach, circle, climb, trident fold, comet dive, blast) | Built: flock in strip and lab, eagle cast lands in a headless lab run; trident and comet trail not seen close up; host playtest pending | [eagle spell](docs/systems/eagle-spell.md) |
| Developer tools panel | Gear top left on all pages; dialog with tunables, spawns, lights; playtest pending | [dev tools](docs/systems/dev-tools.md) |
| UI kit adoption | Partial: tokens and HUD action slots, order toast, title button, interact prompt restyled; help, devtools, co-op panel, revenge meter, HP, objective not yet | [ui-kit adoption](docs/art/ui-kit-adoption.md) |

## Repository Layout

- Root — pnpm workspace + Turborepo orchestration only (`package.json`, `pnpm-workspace.yaml`, `turbo.json`). No runtime source here.
- `apps/game/` — Runnable browser game (`@peak/game`). Entries: `index.html` (overworld landing, `src/overworld/`), `strip.html` (strip), `lab.html` (combat, destruction, cannon, dev pad). `apps/api/` — Colyseus co-op server (`@peak/api`).
- `packages/` — Shared libraries: `@peak/game-config` (tunables / types / layers), `@peak/contracts` (Zod wire/API schemas), `@peak/typescript-config` (tooling).
- `docs/` — Documentation. Start at [docs/README.md](docs/README.md).
- `.agents/skills/` — Game router + `threejs-*`, `create-game-assets`, `dream-loop`, `mcp-for-blender`, `trellis-2` (canonical). `.claude/skills/*` = symlinks into `.agents/skills/` for Claude/Cursor.
- `refs/assets/` — Third-party kits by role (`characters/`, `animations/`, `environment/`, `nature/`, `props/`); payloads gitignored — restore via `refs/assets/README.md`; copy into `apps/game/` selectively.
- `refs/inspiration/` — Mood art + local play captures (not runtime; see [ADR-002](docs/decisions/ADR-002-play-feel-reference.md)).

## Core Rules

1. **Context7:** Read pinned versions from [ADR-001](docs/decisions/ADR-001-tech-stack.md) before querying library docs.
2. **Asset provenance:** Every shipped visual/audio/font in `apps/game/` needs a row in [`docs/art/asset-manifest.json`](docs/art/asset-manifest.json).
3. **Minimal scope:** Stage 1 = Hetman move/jump + follow camera + foggy greybox + knockback + HP UI (**Arsenal SC** primary, **Monomakh** accents). No squad AI yet.
4. **Skills:** Load `router` first; then `threejs-*` + `prototype-fast` for runtime work. Art factory: `create-game-assets`, `mcp-for-blender`, `trellis-2`, `dream-loop` per [model-creation-pipeline](docs/art/model-creation-pipeline.md).
5. **Party / camera:** Max 10 including Hetman (`CONFIG.party` in `@peak/game-config`); camera-relative WASD; high follow cam per [game-design](docs/design/game-design.md) §1.5 and [ADR-002](docs/decisions/ADR-002-play-feel-reference.md).
6. **Packages vs apps:** Reusable types/constants/config → `packages/*`; Zod boundary schemas → `@peak/contracts`; engine glue → `apps/*`. Edit gameplay tunables only in `packages/game-config/src/config.ts` (see `.claude/rules/packages.md`).
7. **Visual scale juice:** After `fitHeight*` / `placeProp`, capture `rest = captureRestScale(root)`; squash/stretch = multiply from `rest`, restore with `copy(rest)` — never hard-code `(1,1,1)` ([ADR-003](docs/decisions/ADR-003-visual-scale-juice.md)).
8. **Prop seating:** Solids use `mountSolid` / `solidify` on the strip `HeightSampler`. Rock `embed` = pitch when long + centroid neighborhood plant (not full-AABB max-lift); keep rock scale near `world.rockHeight` — see `.cursor/rules/prop-seating.mdc` and [physics](docs/systems/physics-and-navigation-rules.md) §2.
9. **One art style:** Set pieces come from one kit family per area, matte and never smooth plastic. Rule: [art-direction-brief](docs/art/art-direction-brief.md) "One Art Style".
10. **Docs upkeep:** Change rules in the system doc, status in the phase log, and the row above when a system's state changes. Never copy a tunable number into a doc; name the `CONFIG` / `COMBAT_TUNING` key instead. See `.claude/rules/docs-and-design.md`.
11. **Layering:** `packages/sim` and `packages/game-config` stay pure (no three, Rapier, DOM or `apps/*`); `ui/` never imports `physics/`. Run `pnpm --filter @peak/game check-layers` and `check-gate` before a commit. Rule: [ADR-006](docs/decisions/ADR-006-module-boundaries.md).
12. **Castle siting:** A castle always sits on an elevated hill with a moat and bridge, and a small village beyond. Rule and `CONFIG.castleSite` keys: [settlement-build-rules](docs/architecture/settlement-build-rules.md#castle-siting).
