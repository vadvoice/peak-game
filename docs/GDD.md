# Game Design Document (GDD)

> Status: **Stage 3a hub** — hire clearing + elongated strip; P3 identity shipped. Stage 2c skirmish playable. Stack locked in `docs/decisions/ADR-001-tech-stack.md`.

## Core Summary

- **Title:** Volya
- **Platform:** Browser
- **Engine:** Vite + TypeScript + **three.js r187** + **Rapier3D** (`docs/decisions/ADR-001-tech-stack.md`)
- **Core Loop:** Muster a brotherhood, investigate the reason, deliver justice — fight in the fray while barking Form Up / Hold / Charge (see `docs/game-design-and-tech.md` §1 + §4.5–4.7)

## Feature Index

| Feature | Status | Doc |
| --- | --- | --- |
| Hetman move / follow cam / shove | done (Stage 1) | [`game-design-and-tech.md`](./game-design-and-tech.md) §1.10–1.11 + §4.1–4.2 |
| Squad Form Up / Hold / Charge + barks | playable (Stage 2) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.5 |
| Saber hitbox + dummy HP + impact-core juice + KayKit loco | playable (Stage 2b) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.6 + §1.6 |
| Scale contract (1 unit = 1 m) | done (P0) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.4b |
| Dressed approach strip | done (P1) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.4c |
| Solid props / map collision (seated base + mesh collider; no practice capsules) | playable | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.8b |
| Two-sided skirmish + gate objective | playable (Stage 2c) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.7 |
| Hetman identity (warm earth / punchy SFX; sash/plume removed) | done (P3) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.4d |
| Village hire hub + path to fort | playable (P4 / 3a) | [`game-design-and-tech.md`](./game-design-and-tech.md) §4.4e |
| Hetman double-tap Shift dash (0.40 s `Dodge_*` plant → burst → recover) | playable | [`game-design-and-tech.md`](./game-design-and-tech.md) §1.7 + §4.9 |
| Hetman KayKit jump suite (plant → `Jump_Start` / `Jump_Idle` / `Jump_Land`; coyote, buffer, cut, double jump) | playable | [`game-design-and-tech.md`](./game-design-and-tech.md) §1.10–1.11 · [`art/main-hero-animation-matrix.md`](./art/main-hero-animation-matrix.md) |
| Hero melee (1H spine-first combo graph: damage beat + edge link, stick flavors travel, rare sliceD/kick inserts, stab settle; 2H axe pool; hero strike smear, no ground sector) | playable | [`game-design-and-tech.md`](./game-design-and-tech.md) §1.6 |
| Combat Hopak kicks (ground string, launcher, air combo + slam, vault cancel; damage, knockback, juggles, hostile tells, target HP bar; weighted hit-stop, shake, stars, dust rings, limb trails; floating damage / heal numbers) | playable (Chunk 3) | [`art/main-hero-animation-matrix.md`](./art/main-hero-animation-matrix.md) |
| Starting squad fighter / archer / mage (bow idle + draw/release, mage cast glow/bolt, role SFX; Hetman melee) | playable | [`art/ally-animation-matrix.md`](./art/ally-animation-matrix.md) · [`game-design-and-tech.md`](./game-design-and-tech.md) §1.6 + §4.5 |
| Full combat / ability juice (reward reveal, shot juice) | later | [`game-design-and-tech.md`](./game-design-and-tech.md) §1.6 |
| Iron loot chests (gold / light / heavy; floor pick + outline) | implemented | [`game-design-and-tech.md`](./game-design-and-tech.md) §1.8 + §4.10 |
| Title shell + critical-path preload | playable | [`game-design-and-tech.md`](./game-design-and-tech.md) §1.9 |
| Animation principles (ease, anticipation, overlap, staging, weight SFX) | designed — jump suite + hero melee plant/strike + hero ground ease shipped | [`art/animation-principles.md`](./art/animation-principles.md) · [`game-design-and-tech.md`](./game-design-and-tech.md) §1.10 |
| World-gen land / AP / path / ecology contract | designed (generator later) | [`architecture/WORLD-GEN-CONTRACT.md`](./architecture/WORLD-GEN-CONTRACT.md) |
| Settlement build rules (road → entry → khutir lots) | designed (generator later) | [`architecture/SETTLEMENT-BUILD-RULES.md`](./architecture/SETTLEMENT-BUILD-RULES.md) |
| Ground paint + vegetation LOD (nature picture, 60 FPS) | designed (paint later) | [`art/ground-and-vegetation.md`](./art/ground-and-vegetation.md) |
| Open-world regions / chunk streaming / minimap key | idea (after 3a) | [`architecture/OPEN-WORLD-REGIONS.md`](./architecture/OPEN-WORLD-REGIONS.md) |
