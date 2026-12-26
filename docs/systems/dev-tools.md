# Developer tools panel

Rules for the in-game developer panel (gear button, top left). Code: `apps/game/src/devtools/`.

## Where it appears

- Mounted on the strip, arena and lab. Each page passes a spec with only the controls it can run (see `DevToolsSpec` in `spec.ts`).
- Shown when the dev server runs, or when `CONFIG.devTools.inProduction` is true. Set it to `false` before a public release to hide the panel in production builds. The panel code is a separate chunk, loaded only when enabled.

## Behaviour rules

- The dialog is non-modal and docked left. The game keeps simulating while it is open.
- `P` toggles the panel. Inside the dialog, key events stop at the dialog, so typing or game keys never reach the hero. Escape closes it.
- Opening the panel releases pointer lock.
- Tabs are grouped by domain: Scene, Hero, Enemies, Light, View, More, Keys. A tab appears only when the page supports its actions.

## Tunables

- The editor reads `CONFIG` and `COMBAT_TUNING` directly, so no field list is kept by hand.
- Edits write to the live object and are checked by `assertGameConfig` for `CONFIG`. A rejected value reverts and shows the error. `COMBAT_TUNING` is not validated.
- Overrides are stored in `sessionStorage` and reapplied at boot. Values read only at startup (capsule size, spawn points, landform) need a reload to take effect; the footer has a reload button.
- Light edits take effect through "Apply lighting", which pushes live `CONFIG.lights` and `CONFIG.atmosphere` values to the sun, sky, fog and post pass.
- Day/night presets (`lights.tod`) are not editable in the panel, because applying a preset rewrites the live values.

## Known limits

- Spawned enemies are created outside the group that shares the alert list, so they do not wake or get woken by the original group.
- Defeat-all skips enemies that are currently invulnerable.

## Related

- Debug hotkeys that the panel does not replace: [lighting](../art/lighting-and-atmosphere.md) (`N`, `` ` ``), [destruction pilot](../destruction/pilot.md).
- Self-check: `pnpm --filter @peak/game check-devtools`.
