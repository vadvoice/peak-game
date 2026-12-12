# Game Design Document (GDD)

> Status: **Stage 2b in progress** — Stage 2 squad + saber/dummy HP + impact-core juice + KayKit locomotion on greybox. Stack locked in `docs/decisions/ADR-001-tech-stack.md`.

## Core Summary

- **Title:** Peak Game (working title)
- **Platform:** Browser
- **Engine:** Vite + TypeScript + **three.js r187** + **Rapier3D** (`docs/decisions/ADR-001-tech-stack.md`)
- **Core Loop:** Commander-in-the-fray — fight while barking Follow / Hold / Charge; tight host packs behind Hetman (see `docs/game-design-and-tech.md` §1 + §4.5–4.6)

## Feature Index

| Feature | Status | Doc |
| --- | --- | --- |
| Hetman move / follow cam / shove | done (Stage 1) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.1–4.2 |
| Squad Follow / Hold / Charge + barks | playable (Stage 2) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.5 |
| Saber hitbox + dummy HP + impact-core juice + KayKit loco | playable (Stage 2b) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.6 + §1.6 |
| Full combat / ability juice (trails, reward reveal, ranged) | later | [`game-design-and-tech.md`](./game-design-and-tech.md) §1.6 |
| Open-world regions / chunk streaming / minimap key | idea | [`architecture/OPEN-WORLD-REGIONS.md`](./architecture/OPEN-WORLD-REGIONS.md) |
