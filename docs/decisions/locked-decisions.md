# Locked Decisions

> Decisions that were resolved and should not be re-opened without a new ADR. Source: the former "grill" section of the GDD.

## 5. Locked decisions (grill resolved)

| # | Decision | Lock |
| --- | --- | --- |
| 1 | Stack | Vite + TS + **three.js r187** + **Rapier3D** (+ Yuka Stage 2) |
| 2 | Move | **Camera-relative WASD** |
| 3 | Stage 1 mesh | **Capsules / greybox** first (squat glTF when art ready) |
| 4 | Jump | **Yes** (arcade hop; §1.5) |
| 5 | Camera | High follow, look-down, player lower-third, orbit clamps, collision pull-in |
| 6 | Squad default | Tight Follow blob behind Hetman (elastic seek, ground-clamped, irregular slots) |
| 7 | Party size | **Max 10 including Hetman** |
| 8 | World | Open stylized villages + nature; vibe > historical accuracy |
| 9 | Hire | At villages / hubs (Stage 3) |
| 10 | HP UI | Arsenal SC `current/max` (+ optional regen tick); Monomakh accents; English |
| 11 | Audio | Punchy SFX + shouted order barks (EN placeholders → UK later) |
| 12 | Multiplayer | Invite co-op (host invites up to 3 friends, Helldivers 2 style) on Colyseus. A networking spike may run before single-player acceptance (2026-12-24); co-op gameplay still waits for single-player fun — [future-multiplayer.md](../architecture/future-multiplayer.md) |

**Still soft:** exact Sich death fantasy copy beyond command-transfer; horn buff gameplay; Hetman dash numbers (§4.9, designed). **Locked:** party **10 including Hetman**; test-arena **≤25** active animated units; skirmish win for 2c = clear gate guards (banner flip). Camera-relative WASD remains the move basis; dash is the same basis, double-tap Shift while moving.

---

