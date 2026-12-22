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
- **LAW:** Bottom action bar **Interact** slot (`actionBar.setInteractAvailable`) enables in parallel; key label remains **E**.
- **LAW:** **No** proximity `"Press E to…"` order toast — outcome toasts only (e.g. gold, hired, party full).
- **LAW:** On successful `E` press: `actionBar.flash('interact')` + `interactPrompt.pulse()` (brief scale flash).
- **LAW:** Props and characters **do not** move, bob, or get outline geometry for interact hinting.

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

## Quick file map

| Role | Path |
| --- | --- |
| Nearest + anchor + interact dispatch | `apps/game/src/main.ts` |
| Screen E chip | `apps/game/src/ui/interactWorldPrompt.ts` |
| Action bar E slot | `apps/game/src/ui/actionBar.ts` |
| Pickups / chests / hire query | `lootPickups.ts`, `lootChests.ts`, `villagePeople.ts` |
| Radii | `packages/game-config` → `CONFIG.loot`, `CONFIG.hub` |