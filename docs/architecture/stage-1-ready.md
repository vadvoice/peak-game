# Stage 1 readiness checklist

> **Stage 1 accepted 2026-12-12** — §4.2 playtest passed. Scaffold in `apps/game/` (Vite + three.js 0.187.0 + Rapier 0.21.0). Next: Stage 2 squad Follow / orders.

## Locked inputs

| Item | Location |
| --- | --- |
| Vision | `docs/vision.md` |
| Art direction | `docs/art/art-direction-brief.md` |
| Design + tech + Stage 1 spec | `docs/stages.md` §4.2 (design: `docs/design/game-design.md`) |
| Stack ADR | `docs/decisions/ADR-001-tech-stack.md` |
| Layout ADR | `docs/decisions/ADR-000-layout.md` |
| Play-feel ADR | `docs/decisions/ADR-002-play-feel-reference.md` |
| Asset sourcing | `docs/art/asset-sourcing.md` |
| Provenance | `docs/art/asset-manifest.json` |
| Open-world regions (Stage 3+) | `docs/architecture/open-world-regions.md` |

## Vendor kits (`refs/assets/` — role folders; payloads gitignored)

| Role | Kit | Use in Stage 1–3 |
| --- | --- | --- |
| `characters/` | KayKit Adventurers | Characters (later; Stage 1 may stay capsules) |
| `animations/` | KayKit Character Animations | Clips when skinned heroes land |
| `environment/` | KayKit Medieval Builder + Hexagon; Quaternius Village; Kenney Castle | Greybox → village/fort / Sich |
| `nature/` | Kenney Nature | Foliage |
| `props/` | Quaternius Fantasy Props | Tabor wagons, weapons, camp props |

Restore URLs: `refs/assets/README.md`. Inspiration: `refs/inspiration/art/`; play capture local-only under `refs/inspiration/play/` (gitignored).  
Fonts staged: `apps/game/public/fonts/ArsenalSC-*.ttf` (primary), `Monomakh-Regular.ttf` (accents) — OFL

## `apps/game/` module map (Stage 1 wired)

```
apps/game/src/
  main.ts
  input/ camera/ player/ physics/ world/ rendering/
  ui/                  # HP stub + controls hint
  units/ ai/ villages/ audio/  # Stage 2+ (stubs)
  assets/              # only copied runtime glTFs
```

Gameplay tunables: `packages/game-config/src/config.ts` (`@peak/game-config`) — do not fork copies in `apps/game`.

## §4.2 playtest record (2026-12-12)

| # | Criterion | Result |
| --- | --- | --- |
| 1 | `pnpm --filter @peak/game dev` playable (:3500) | Pass |
| 2 | Sprint / jump / ramp climb without jitter | Pass — continuous rotated ramp colliders |
| 3 | Camera §1.5 framing (lower-third, look into path) + no clip | Pass — pitch/distance retune + soft recenter-behind-on-move + ray pull-in |
| 4 | Dummy knockback reads clearly | Pass — shove impulse / dummy damping retuned |
| 5 | Warm autumn + fog + plants | Pass |
| 6 | Arsenal SC + Monomakh on HP UI | Pass (computed font-family verified) |
| 7 | No squad AI required | Pass (out of scope) |

Deferred (not §4.2 blockers): gamepad left-stick (S1-01 text); combat damage / HP binding (explicitly out of Stage 1 scope).

## Do next (Stage 2)

1. Squad Follow / orders when ready (`docs/design/game-design.md` Stage 2).
2. Retune speeds/camera/shove in `packages/game-config/src/config.ts` as feel demands.
3. Copy **only** needed glTFs from role folders under `refs/assets/` into `apps/game/src/assets/` or `apps/game/public/` and append manifest rows when leaving capsules.
4. Do **not** commit kit payloads, `refs/assets/_downloads/`, or nested vendor `.git` dirs.

## Party / camera locks (reminder)

- Camera-relative WASD; high follow cam per `docs/design/game-design.md` §1.5; jump on.
- Party max **10 including Hetman**.
- English UI: Arsenal SC default; Monomakh for short accent lines on HP/toasts.
