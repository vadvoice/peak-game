# Interact Prompt Rules (world E chip)

Player-facing **`E`** interact read: Helldivers-style **gold key chip** projected in screen space above the nearest valid target. Binding reference for agents — extend here when adding new interactables.

**GDD:** [docs/design/game-design.md §1.8](../design/game-design.md) (loot + floor pick) · hub hire P4-02.  
**Stack:** DOM overlay on `#app` · `THREE.Vector3.project(camera)` · no CSS2DRenderer · no world-position juice on props.

## Status legend

| Tag | Meaning |
| --- | --- |
| **LAW** | Ship as this. |
| **DEPRECATED** | Do not reintroduce without explicit design pass. |

---

## 1. What the player sees

- **LAW:** One **E** badge (`#interact-world-prompt`) floats above the **single nearest** interactable while Hetman is in range and alive.
- **LAW:** Tap actions (pickup, chest, cannon grip, pick up, aim) show the bare **E** key. Nothing else on the chip.
- **LAW:** Hold actions (hire, cannon load and fire) add the empty outline around the chip before any press, so the hold is visible before the player presses. See §7.
- **LAW:** No text on the chip beyond **E**: no captions, no hold word, no movement keys, no action names. Movement and aim keys belong to the controls help, not the tooltip.
- **LAW:** Bottom action bar **Interact** slot (`actionBar.setInteractAvailable`) enables in parallel; key label remains **E**.
- **LAW:** **No** proximity `"Press E to…"` order toast — outcome toasts only (e.g. gold, hired, party full).
- **LAW:** On successful `E` press: `actionBar.flash('interact')` + `interactPrompt.pulse()` (brief scale flash).
- **LAW:** Props and characters **do not** move, bob, or get outline geometry for interact hinting.
- **LAW:** A hire shows its cost as pips under the chip (one per coin; `CONFIG.economy.hireCost`). The pips dim when the run cannot pay. Pips are not text, so the chip stays E-only.

## 2. Target priority & range

Resolved each frame in [`apps/game/src/main.ts`](../../apps/game/src/main.ts) (XZ distance from Hetman feet/center):

| Priority | System | Query | Radius config |
| --- | --- | --- | --- |
| 1 | Floor loot | `lootPickups.nearest` | `CONFIG.loot.pickupRadius` |
| 2 | Closed chest | `lootChests.nearestClosed` | `CONFIG.loot.interactRadius` |
| 3 | Hireable villager | `villagePeople.nearestHireable` | `CONFIG.hub.interactRadius` |

- **LAW:** First match wins; no multi-target UI.
- **LAW:** Floor pickup only when `arcT >= 1` (settled after chest eject).
- **LAW:** Chest only while `state === 'closed'`.
- **LAW:** Villagers in the hire pool only (not ambient life NPCs).
- **Overworld signals** (landing map, `apps/game/src/overworld/main.ts`): the same E chip floats over the nearest signal. **E** opens a mission dialog (name, call, status); **E** in the dialog starts the mission; **Esc** closes it. Hero movement is held while the dialog is open.

## 3. World anchor → screen

Module: [`apps/game/src/ui/interactWorldPrompt.ts`](../../apps/game/src/ui/interactWorldPrompt.ts)  
Styles: [`apps/game/src/styles/main.css`](../../apps/game/src/styles/main.css) (`.interact-world-prompt*`)

| Target | Anchor (world `x,y,z`) |
| --- | --- |
| Floor pickup | `pickup.root.position` + `INTERACT_ANCHOR_PICKUP_Y` (0.35 m) |
| Closed chest | `chest.root.position` + `INTERACT_ANCHOR_CHEST_Y` (0.85 m) |
| Hireable villager | `body.translation()` + `INTERACT_ANCHOR_VILLAGER_Y` (1.65 m) |

**Frame order:**

1. While playing: `setAnchor` / `clearAnchor` in main (after nearest resolve).
2. Hetman downed: `clearAnchor`, disable action bar interact.
3. After `follow.update`: `interactPrompt.layout(camera, renderer.domElement)` then render.

**Visibility (layout):** hidden if no anchor, behind camera (`ndc.z` outside −1…1), or within **8%** viewport edge padding.

**Accessibility:** idle glow animation; `prefers-reduced-motion` disables CSS pulse/idle anim (chip stays static).

## 4. Input & gameplay (unchanged by prompt)

- **LAW:** `InputActions.consumeInteract()` → same handlers: `lootPickups.take`, `lootChests.tryOpen`, `villagePeople.take` + `squad.tryHire`.
- **LAW:** Hire uses async `hireBusy` gate through `CONFIG.hub.hireCommitDelayMs` (Interact on Hetman + villager, then promote); failed full party calls `villagePeople.restore`.

## 5. Adding a new `E` target

1. Implement `nearest*(x, z)` (or reuse) with a tunable radius in `@peak/game-config` if needed.
2. Insert into the **priority chain** in `main.ts` (document order in this file + GDD).
3. Set anchor with a sensible Y offset (export constant next to existing `INTERACT_ANCHOR_*` or add target-specific helper).
4. Wire `consumeInteract()` branch and enable `interactAvailable` when that target wins nearest.
5. Do **not** add per-mesh outline or transform juice unless design supersede this doc.

## 6. Deprecated approaches (do not restore casually)

| Approach | Notes |
| --- | --- |
| **DEPRECATED** | White `EdgesGeometry` outline (`interactOutline.ts`, removed 2026-12-16). |
| **DEPRECATED** | Proximity raise/float (`interactFocusFeel`, `CONFIG.juice.interactFocus`, removed 2026-12-16). |
| **DEPRECATED** | Proximity `"Press E to…"` toast on enter range. |

---

## 7. Hold feedback

- **LAW:** Before any press, a hold action shows the empty outline around the chip (`setHold(true)`). The rule is visible up front, not only after the first press. Tap actions never show it.
- **LAW:** While the outline shows, it replaces the chip's amber border (`.has-outline`), so the track reads against it. The outline is the same size as the chip and traces its border. It starts at the top centre and fills clockwise from `setProgress(0..1)`. While the hold runs, the key presses down (`.is-held`).
- **LAW:** Releasing early calls `setProgress(null)`: the press lifts and the outline hides, with no dissolve.
- **LAW:** A completed hold calls `complete()`: the outline grows and fades into the air (`interact-bar-dissolve`), then hides. Reduced motion: fade only. Off screen, the outline hides at once.
- **LAW:** Tooltip height above each object is a config key per object (`CONFIG.visualSupport.interactTooltip`: pickup, chest, villager, cannon). Never a number in this doc.
- **LAW:** Hold length is a config key (hire: `CONFIG.hub.hireHoldSec`; cannon: `CONFIG.cannon.loadSec` and `CONFIG.cannon.fireHoldSec`). Never a number in this doc.
- **LAW:** A hold action must call `setProgress` every frame it runs and `complete()` exactly once when it fires.

## 8. Sit (lab, hold E)

- **LAW:** Hold E beside a free chair or stool (lab house furniture and shatter props) to sit. Reach is `CONFIG.seat.reachM`; the hold is `CONFIG.seat.holdSec`. Prompt height is `CONFIG.visualSupport.interactTooltip.seatM`.
- **LAW:** Cannon and keg keep E when in reach. A seat offers its prompt only when neither has a hint and the hero can sit.
- **LAW:** One sit per press: a completed hold must see E released before it fires again.
- **LAW:** Seated, any move, action (jump, attack, dash, horn, orders) or an E press stands up. A hit, death or respawn clears the seat at once. A seat that breaks or slides away (blast) stands the hero up.
- **LAW:** The body stays on its spot; only the mesh eases onto the seat (`CONFIG.seat.blendSec`). Sit and stand-up use `Sit_Chair_Down`, `Sit_Chair_Idle`, `Sit_Chair_StandUp`.
- **Not yet:** benches, the strip hub, co-op replication, NPCs sitting.

Logic: [`apps/game/src/seats/seatHold.ts`](../../apps/game/src/seats/seatHold.ts) (`check-sit`). Seats and poses: [`apps/game/src/seats/seats.ts`](../../apps/game/src/seats/seats.ts).

## Quick file map

| Role | Path |
| --- | --- |
| Nearest + anchor + interact dispatch | `apps/game/src/main.ts` |
| Screen E chip | `apps/game/src/ui/interactWorldPrompt.ts` |
| Action bar E slot | `apps/game/src/ui/actionBar.ts` |
| Pickups / chests / hire query | `lootPickups.ts`, `lootChests.ts`, `villagePeople.ts` |
| Radii | `packages/game-config` → `CONFIG.loot`, `CONFIG.hub` |