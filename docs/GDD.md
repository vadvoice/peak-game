# Game Design Document (GDD) — index

> One-page index. Design detail: [design/game-design.md](design/game-design.md) and [design/feel.md](design/feel.md). Stage scope: [stages.md](stages.md). Dated status: [log/phase-log.md](log/phase-log.md).

## Core Summary

- **Title:** Volya. Pitch and pillars: [vision](vision.md).
- **Platform:** Browser
- **Engine:** Vite + TypeScript + **three.js r187** + **Rapier3D** ([ADR-001](decisions/ADR-001-tech-stack.md))
- **Core loop:** Pick a liberation signal, fight the robbers and attackers in the fray while barking Form Up / Hold / Charge, free the captives, grow the brotherhood ([game-design](design/game-design.md) §1, [stages](stages.md) §4.5–4.7). Humor, animation and sound carry every fight; co-op with up to 3 friends is the target mode.

## Feature index

Status words: **done** (shipped, stable) · **playable** (works, tuning or acceptance pending) · **designed** (rules written, not built) · **idea** (not scheduled).

| Feature | Status | Detail |
| --- | --- | --- |
| Hetman move / follow cam / shove | done (Stage 1) | [feel](design/feel.md) §1.10–1.11 · [stages](stages.md) §4.1–4.2 |
| Hetman double-tap Shift dash | playable | [feel](design/feel.md) §1.7 · [stages](stages.md) §4.9 |
| Hetman KayKit jump suite (plant, hop, air, land; coyote, buffer, cut, double jump) | playable | [feel](design/feel.md) §1.10–1.11 · [main-hero matrix](animation/main-hero-animation-matrix.md) |
| Hero melee (1H combo graph, damage beat + edge link, 2H axe pool) | playable | [feel](design/feel.md) §1.6 · [main-hero matrix](animation/main-hero-animation-matrix.md) |
| Combat Hopak kicks (ground string, launcher, air combo, slam, vault; damage, hit-stop, hostile tells, floating numbers) | playable (Chunk 3) | [feel](design/feel.md) §1.6 · [main-hero matrix](animation/main-hero-animation-matrix.md) |
| Saber hitbox + dummy HP + impact-core juice | playable (Stage 2b) | [stages](stages.md) §4.6 · [feel](design/feel.md) §1.6 |
| Squad Form Up / Hold / Charge + barks | playable (Stage 2) | [stages](stages.md) §4.5 |
| Starting squad fighter / archer / mage | playable | [ally matrix](animation/ally-animation-matrix.md) · [stages](stages.md) §4.5 |
| Two-sided skirmish + gate objective | playable (Stage 2c) | [stages](stages.md) §4.7 · [hostile duty](systems/hostile-duty-rules.md) |
| Hostile archetypes and fort duty | playable | [archetypes](systems/hostile-archetype-matrix.md) · [duty](systems/hostile-duty-rules.md) |
| Scale contract (1 unit = 1 m) | done (P0) | [stages](stages.md) §4.4b |
| Dressed approach strip | done (P1) | [stages](stages.md) §4.4c |
| Solid props / map collision | playable | [stages](stages.md) §4.8b · [physics](systems/physics-and-navigation-rules.md) |
| Breakable wood clutter | playable | [stages](stages.md) §4.8c |
| Obstacle micro-steer | playable | [stages](stages.md) §4.8d |
| Hetman identity (warm earth, punchy SFX) | done (P3) | [stages](stages.md) §4.4d |
| Village hire hub + path to fort | playable (P4 / 3a) | [stages](stages.md) §4.4e |
| Forest and hub fauna | playable | [fauna](systems/fauna-behaviour-rules.md) |
| Iron loot chests (gold / light / heavy) | playable | [game-design](design/game-design.md) §1.8 · [stages](stages.md) §4.10 |
| Interact prompt (`E`) | playable | [interact](systems/interact-prompt-rules.md) |
| Title shell + critical-path preload | playable | [game-design](design/game-design.md) §1.9 |
| Destruction pilot (lab): fell, shatter, collapse, rubble, chips, kegs | lab only; playtest pending | [destruction pilot](destruction/pilot.md) · [pilot stage 3](destruction/pilot-stage3.md) |
| Animation principles (ease, anticipation, overlap, staging, weight SFX) | designed; partly shipped | [animation principles](animation/animation-principles.md) · [feel](design/feel.md) §1.10 |
| Ground paint + vegetation LOD | designed; partly shipped | [ground and vegetation](art/ground-and-vegetation.md) |
| World-gen land / AP / path / ecology contract | designed (generator later) | [world-gen](architecture/world-gen-contract.md) |
| Settlement build rules (road → entry → khutir lots) | designed (generator later) | [settlements](architecture/settlement-build-rules.md) |
| Open-world regions / chunk streaming / minimap | idea (after 3a) | [regions](architecture/open-world-regions.md) |
| Co-op multiplayer (Colyseus, `apps/api`) | lab spike: heroes see each other; no shared combat | [future-multiplayer](architecture/future-multiplayer.md) |
