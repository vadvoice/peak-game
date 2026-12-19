# Main hero — KayKit verb map

Locked clip bindings for Peak’s **main hero** (Rig_Medium Adventurer). Clip catalog and kit paths: [kaykit-character-animations.md](kaykit-character-animations.md). Playback quality (ease, anticipation, follow-through): [animation-principles.md](animation-principles.md). Runtime: `apps/game/src/units/characterAnimator.ts` + `apps/game/src/player/mainCharacterController.ts` + `apps/game/src/player/jump.ts`.

**Pack fact:** MovementBasic has `Walking_A|B|C` and `Running_A|B` only — **no `Running_C`**. “Run profile C” → `Running_B` (+ sprint = higher `timeScale` via speed).

---

## Phase A / B

| Phase | Scope |
| --- | --- |
| **A (now)** | All verbs below except ranged/magic. Ship `MovementAdvanced`. Wire loco, jump, dodge, pickup, lie, hits, 1H melee. |
| **B (later)** | Ship `Rig_Medium_CombatRanged.glb`; bow / 1H gun / 2H gun / magic by weapon kind. |

---

## Defaults (locked)

| Verb | Clip(s) | GLB | Status |
| --- | --- | --- | --- |
| **Idle** | `Idle_A` (default), `Idle_B` (variety) | General | Shipped |
| **Walk** | **`Walking_B`** | MovementBasic | Shipped — loader default |
| **Run / sprint** | **`Running_B`** | MovementBasic | Shipped — sprint = same clip + higher `timeScale` |
| **Walk backward** | `Walking_Backwards` | MovementAdvanced | Wired — body faces camera; S |
| **Strafe** | `Running_Strafe_Left`, `Running_Strafe_Right` | MovementAdvanced | Wired — body faces camera; A/D |
| **Sneak / crouch / crawl** | `Sneaking`, `Crouching`, `Crawling` | MovementAdvanced | Optional hub/stealth |
| **Jump** | `Jump_Start` → `Jump_Idle` → `Jump_Land` | MovementBasic | Shipped — plant `100 ms` then hop; walk-off skips plant; `Jump_Full_Short` fallback only |
| **Dash / dodge** | `Dodge_Forward` (+ L/R/Back by dir) `playFull` for the **0.40 s** verb | MovementAdvanced | Shipped — clip-timed plant / burst / recover; `timeScale` ≈ 1 |
| **Pickup** | **`PickUp`** | General | Shipped — loot / `E` |
| **Interact / use** | `Interact`, `Use_Item` | General | Chest, doors, horse care |
| **Throw** | `Throw` | General | Later throws |
| **Sit (chair)** | `Sit_Chair_Down` → `Sit_Chair_Idle` → `Sit_Chair_StandUp` | Simulation | Idle shipped; transitions loaded |
| **Sit (floor)** | `Sit_Floor_*` | Simulation | Camp |
| **Sleep** | **`Lie_Down` → `Lie_Idle` loop**; wake **`Lie_StandUp`** | Simulation | Shipped — `setActivity('lieIdle')` |
| **Hit light / heavy** | **`Hit_A`**, **`Hit_B`** | General | Shipped |
| **Death** | **`Death_A`**, **`Death_B`** (+ `Death_*_Pose` for corpse) | General | Shipped |

---

## Combat — melee cycle (F / LMB)

One button advances a fixed clip cycle (phase lock + 1 s idle reset to kick):

| # | Id | Clip key | KayKit name |
| --- | --- | --- | --- |
| 1 | `kick` | `kick` | `Melee_Unarmed_Attack_Kick` |
| 2 | `stab` | `stab` | `Melee_1H_Attack_Stab` |
| 3 | `chop` | `chop` | `Melee_1H_Attack_Chop` |
| 4 | `horizontal` | `slash` | `Melee_1H_Attack_Slice_Horizontal` |
| 5 | `slice` | `slashDiagonal` | `Melee_1H_Attack_Slice_Diagonal` |

Config: `CONFIG.combat.meleeCycle`. Playback: **`playFull` from `t=0` through `clipRecoverAt`**. The hero plants (`plantMs` **80**), steps on the active window, and holds yaw for the verb. Weapon damage scale applies to sword steps; kick uses base damage only. Armed steps trail the live weapon (grip-to-tip ribbon); kick draws no sword swipe. Runtime: `apps/game/src/player/melee.ts` + `combat/strikeClock.ts` + `feel/swingTrail.ts`. Quality lock: [animation-principles.md](animation-principles.md).

| Also loaded | Clips |
| --- | --- |
| Extra / later | `jumpChop`, block suite, 2H / dual / unarmed beyond Kick |

---

## Phase B — ranged / magic

Ship `Rig_Medium_CombatRanged.glb` when implementing.

| Loadout | Clips |
| --- | --- |
| **Bow** | `Ranged_Bow_Idle`, `Draw`, `Release`; move `Running_HoldingBow` |
| **1H gun** | `Ranged_1H_Aiming`, `Shoot(ing)`, `Reload` |
| **2H gun** | `Ranged_2H_Aiming`, `Shoot(ing)`, `Reload` |
| **Magic** | `Ranged_Magic_Raise`, `Spellcasting`, `Spellcasting_Long`, `Shoot`, `Summon` |

---

## Fully packed checklist

1. **Verb map** — this file (defaults + Phase B).
2. **Defaults row** — `Walking_B` / `Running_B` / `Lie_Idle` / `PickUp` / `Hit_A|B` / `Death_A|B`.
3. **Ship list** — MovementAdvanced in `asset-manifest.json` + `public/models/animations/`; CombatRanged Phase B only.
4. **Code pointers**
   - `loadCharacterClips` bindings — `characterAnimator.ts`
   - Loco thresholds + relative move — `update(dt, speed, { localX, localZ })` (hero); allies speed-only
   - Sit / sleep / lie — `setActivity('sitIdle' | 'lieIdle' | …)`
   - Pickup — `playFull('pickup')` on loot `E` (`main.ts` + controller helper)
   - Dash — `playFull('dodge*')` in `beginDash`
   - Facing — `mainCharacterController` yaw → camera forward (not move vector)
5. **Phase A / B** — A = everything except ranged/magic GLB; B = shooting + spells.

---

## Logical keys → clip names (Phase A loader)

| `CharacterClips` key | Clip name |
| --- | --- |
| `idle` | `Idle_A` |
| `walk` | `Walking_B` |
| `run` | `Running_B` |
| `kick` / `stab` / `chop` / `slash` / `slashDiagonal` | Melee cycle order |
| `jumpChop` | `Melee_1H_Attack_Jump_Chop` (loaded, not in cycle) |
| `hit` / `hitHeavy` | `Hit_A` / `Hit_B` |
| `death` / `deathB` | `Death_A` / `Death_B` |
| `pickup` / `interact` / `useItem` / `throw` | `PickUp` / `Interact` / `Use_Item` / `Throw` |
| `jumpStart` / `jumpIdle` / `jumpLand` | `Jump_Start` / `Jump_Idle` / `Jump_Land` |
| `jumpFullShort` | `Jump_Full_Short` (fallback only) |
| `dodgeForward` (+ L/R/Back) | `Dodge_*` |
| `lieDown` / `lieIdle` / `lieStandUp` | `Lie_*` |
| `sitIdle` / `sitChairDown` / `sitChairStandUp` | `Sit_Chair_*` |
| `block` / `blocking` / `blockAttack` / `blockHit` | `Melee_Block*` |
| `hammering` | `Hammering` (hub ambient; shared pack) |
