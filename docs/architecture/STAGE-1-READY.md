# Stage 1 readiness checklist

> Architecture prep complete. Next engineering step: scaffold Vite + three.js r187 + Rapier inside `game/` (see `docs/game-design-and-tech.md` §4).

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
Fonts staged: `game/public/fonts/ArsenalSC-*.ttf` (primary), `Monomakh-Regular.ttf` (accents) — OFL

## `game/` module map (empty, ready)

```
game/src/
  main.ts            # NEXT: create at scaffold
  config.ts
  input/ camera/ player/ physics/ world/ rendering/
  ui/                  # HP stub (Arsenal SC + Monomakh accents)
  units/ ai/ villages/ audio/  # Stage 2+
  assets/              # only copied runtime glTFs
```

## Do next (scaffold)

1. `npm create vite@latest` **inside `game/`** (vanilla-ts) OR hand-write `package.json` pinned to three@0.187 / rapier.
2. Wire `src/main.ts` → renderer loop → follow camera → Hetman controller → test chunk.
3. Copy **only** needed glTFs from role folders under `refs/assets/` into `game/src/assets/` or `game/public/` and append manifest rows.
4. Do **not** commit kit payloads, `refs/assets/_downloads/`, or nested vendor `.git` dirs.

## Party / camera locks (reminder)

- Camera-relative WASD; high follow cam per `docs/game-design-and-tech.md` §1.5; jump on.
- Party max **10 including Hetman**.
- English UI: Arsenal SC default; Monomakh for short accent lines on HP/toasts.
