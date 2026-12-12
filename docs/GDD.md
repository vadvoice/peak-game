# Game Design Document (GDD)

> Status: **Stage 2c in progress** — two-sided skirmish on the dressed approach strip (hostile guards, ally melee, saber swing read, gate objective). Stack locked in `docs/decisions/ADR-001-tech-stack.md`.

## Core Summary

- **Title:** Peak Game (working title)
- **Platform:** Browser
- **Engine:** Vite + TypeScript + **three.js r187** + **Rapier3D** (`docs/decisions/ADR-001-tech-stack.md`)
- **Core Loop:** Commander-in-the-fray — fight while barking Follow / Hold / Charge; clear the gate guard with the host (see `docs/game-design-and-tech.md` §1 + §4.5–4.7)

## Feature Index

| Feature | Status | Doc |
| --- | --- | --- |
| Hetman move / follow cam / shove | done (Stage 1) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.1–4.2 |
| Squad Follow / Hold / Charge + barks | playable (Stage 2) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.5 |
| Saber hitbox + dummy HP + impact-core juice + KayKit loco | playable (Stage 2b) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.6 + §1.6 |
| Scale contract (1 unit = 1 m) | done (P0) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.4b |
| Dressed approach strip | done (P1) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.4c |
| Two-sided skirmish + gate objective | playable (Stage 2c) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.7 |
| Full combat / ability juice (trail layers 3–5, reward reveal, ranged) | later | [`game-design-and-tech.md`](./game-design-and-tech.md) §1.6 |
| Open-world regions / chunk streaming / minimap key | idea | [`architecture/OPEN-WORLD-REGIONS.md`](./architecture/OPEN-WORLD-REGIONS.md) |
