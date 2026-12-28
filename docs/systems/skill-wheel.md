# Skill wheel

Skills (horn, berserk, beacon) are chosen from one wheel, not separate keys. Tunables: `SKILL_WHEEL_TUNING` in `packages/game-config/src/SkillWheelConfig.ts`.

## Flow

1. **Hold** the wheel key (`key`). The wheel opens at screen centre. The game does not pause.
2. **Flick** to a slice. The cursor is clamped to the rim, so the slice under it is always clear. The hub (the faceted planet) cancels.
3. **Release** the key over a slice to commit. Release over the hub, or lose focus, to cancel.
4. **Trace** the slice's constellation: reach its nodes in order, within `traceSec`. Releasing the key does not cancel the trace.
   - Full trace: the skill fires through the same edge flags its old key used (`InputActions.activateSkill`).
   - Timeout: "MISSED", nothing fires.

## Mouse context

- Wheel open with pointer lock: a virtual cursor moves by the mouse deltas, clamped to the rim. The camera does not orbit.
- Trace: the cursor moves freely in the viewport. The camera and LMB melee stay suspended until the trace ends. Movement keys still work.
- Pointer not locked: the real cursor position is used.

## Feel

- **Gum:** the next node is pulled toward the cursor by a damped spring, capped at `trace.stretchMaxPx`. The tether from the last reached node stretches with it.
- **Snap:** within `trace.snapPx` of the node, the node springs back and shakes briefly (`trace.shakePx`, `trace.shakeSec`), and a small spark burst fires.
- **Particles:** one preallocated pool (`particles.max`). Nothing is allocated per frame. Bursts on snap and on activation only.
- **Look:** the hub uses the galaxy reference (teal faceted planet, white orbit arc). Slices and labels follow the gold trim of the rest of the UI. Constellations are white nodes on dark, as in the schema reference. Each slice previews its constellation, so the shape is learned by sight first.

## Code

- `apps/game/src/ui/skillWheel.ts`: state machine, drawing, one overlay canvas (hidden while idle).
- `apps/game/src/ui/skillWheelMath.ts`: pure helpers (slice picking, gum spring, snap, spark pool). Self-check: `pnpm --filter @peak/game check-skill-wheel`.
- `apps/game/src/input/actions.ts`: `skillKeyHeld`, `activateSkill`, pointer deltas, busy suspension.
- Wired in `apps/game/src/main.ts` and `apps/game/src/lab/boot.ts`.

## Open

- Host playtest pending: slice size, trace times, and whether the constellation shapes are memorable.
- Dev scripts that press Q for berserk (`shot-berserk`, `shot-berserk-lab`, `check-spirit-sound`) predate the wheel and need a wheel driver.
