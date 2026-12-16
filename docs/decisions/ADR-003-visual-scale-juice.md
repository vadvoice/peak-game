# ADR-003: Visual scale juice must preserve authored rest scale

**Status:** Accepted (2026-12-13)

## Context

Skinned characters and props are sized with `fitHeight` / `fitHeightFeetOnGround` in `apps/game/src/assets/loadGltf.ts`. That applies a **uniform** `root.scale` (often not `1`). Squash/stretch, dash wind-up, hit reactions, and similar juice tempt authors to call `object3D.scale.set(1 + ε, …)` as if the rest pose were unit scale.

Peak Game bug (2026-12-13): Hetman dash reset `scale` to `(1,1,1)` while rest scale was ~`0.5` after fit — the Hetman read **~2×** after the first dash.

## Decision

1. **One rest scale per visual root.** After fit/placement, `const rest = root.scale.clone()` (or `captureRestScale` if we add a helper). Juice **never** hard-codes `1` as the neutral size.
2. **Multipliers, not replacements.** Temporary juice uses `rest * factor` per axis (e.g. `rest.x * (1 + stretch)`), then `root.scale.copy(rest)` on exit.
3. **Do not scale the Rapier collider or parent `mesh` used for physics** for feel-only deformation. Deform the fitted glTF root (or a dedicated child), not the kinematic body wrapper.
4. **Animations** drive bones; avoid fighting the mixer by scaling the same node the mixer owns unless the whole subtree is intentional. Hetman dash scales the barbarian root alongside `AnimationMixer` — keep deltas small and always restore `rest`.

## Consequences

- Any new juice (horn pose, hit squash, buff pulse) must follow the same capture → multiply → restore pattern.
- If a prop is rescaled at runtime (break, grow), capture a new `rest` after that operation or juice a child node.
- Code review: grep for `.scale.set(` on character roots and check for `rest` / `fitHeight` precedent.

## References

- `apps/game/src/assets/loadGltf.ts` — `fitHeight` multiplies scale
- `apps/game/src/player/mainCharacterController.ts` — `visualRestScale`, dash squash
- `docs/game-design-and-tech.md` §1.7 — dash stretch (mesh only)