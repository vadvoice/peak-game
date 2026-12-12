# Stage 1 readiness checklist

> Stage 1 scaffold is in `apps/game/` (Vite + three.js 0.187.0 + Rapier 0.21.0). Playtest against `docs/game-design-and-tech.md` §4.2.

## Locked inputs

| Item | Location |
| --- | --- |
| Vision | `docs/vision.md` |
| Art direction | `docs/art/art-direction-brief.md` |
| Design + tech + Stage 1 spec | `docs/game-design-and-tech.md` |
| Stack ADR | `docs/decisions/ADR-001-tech-stack.md` |
| Layout ADR | `docs/decisions/ADR-000-layout.md` |
| Asset sourcing | `docs/art/asset-sourcing.md` |
| Provenance | `docs/art/asset-manifest.json` |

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
  main.ts config.ts
  input/ camera/ player/ physics/ world/ rendering/
  ui/                  # HP stub + controls hint
  units/ ai/ villages/ audio/  # Stage 2+ (stubs)
  assets/              # only copied runtime glTFs
```

## Do next (playtest)

1. `pnpm install && pnpm --filter @peak/game dev` — exercise §4.2 acceptance.
2. Retune speeds/camera in `apps/game/src/config.ts` as needed.
3. Copy **only** needed glTFs from role folders under `refs/assets/` into `apps/game/src/assets/` or `apps/game/public/` and append manifest rows when leaving capsules.
4. Do **not** commit kit payloads, `refs/assets/_downloads/`, or nested vendor `.git` dirs.

## Party / camera locks (reminder)

- Camera-relative WASD; high follow cam per `docs/game-design-and-tech.md` §1.5; jump on.
- Party max **10 including Hetman**.
- English UI: Arsenal SC default; Monomakh for short accent lines on HP/toasts.
