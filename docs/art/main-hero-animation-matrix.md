# Main hero — KayKit verb map

Locked clip bindings for Peak’s **main hero** (Rig_Medium Adventurer). Clip catalog and kit paths: [kaykit-character-animations.md](kaykit-character-animations.md). Playback quality (ease, anticipation, follow-through): [animation-principles.md](animation-principles.md). Runtime: `apps/game/src/units/characterAnimator.ts` + `apps/game/src/player/mainCharacterController.ts` + `apps/game/src/player/jump.ts` + `apps/game/src/player/commandVerb.ts`.

**Pack fact:** MovementBasic has `Walking_A|B|C` and `Running_A|B` only — **no `Running_C`**. “Run profile C” → `Running_B` (+ sprint = higher `timeScale` via speed).

---

## Phase A / B

| Phase | Scope |
| --- | --- |
| **A (now)** | All verbs below except ranged/magic. Ship `MovementAdvanced`. Wire loco, jump, dodge, pickup, lie, hits, 1H melee. |
| **B (later)** | Hero bow / gun / magic. Squad already loads `Rig_Medium_CombatRanged.glb` for archer/mage. |

---

## Defaults (locked)

| Verb | Clip(s) | GLB | Status |
| --- | --- | --- | --- |
| **Idle** | `Idle_A` (default), `Idle_B` (variety) | General | Shipped |
| **Walk** | **`Walking_B`** | MovementBasic | Shipped — loader default |
| **Run / sprint** | **`Running_B`** | MovementBasic | Shipped — sprint = same clip + higher `timeScale` |
| **Walk backward** | `Walking_Backwards` | MovementAdvanced | Wired — body faces camera; S |
| **Strafe** | `Running_Strafe_Left`, `Running_Strafe_Right` | MovementAdvanced | Wired — body faces camera; A/D clip pick is mirrored so mesh-left `+X` matches travel |
| **Loco playback rule** | Same clips as above | — | **Quality lock:** finish the outgoing stride (or phase-sync the blend) before starting the next gait sequence — walk/run/strafe/back/idle/brake. Ramped capsule speed + mixer `timeScale`; no restart at **t = 0** on every input tick ([animation-principles.md](animation-principles.md) anti-ice) |
| **Sneak / crouch / crawl** | `Sneaking`, `Crouching`, `Crawling` | MovementAdvanced | Optional hub/stealth |
| **Jump** | `Jump_Start` → `Jump_Idle` → `Jump_Land` | MovementBasic | Shipped — plant `100 ms` then hop; walk-off skips plant; `Jump_Full_Short` fallback only |
| **Dash / dodge** | `Dodge_Forward` (+ L/R/Back by dir) `playFull` for the **0.40 s** verb | MovementAdvanced | Shipped — clip-timed plant / burst / recover; `timeScale` ≈ 1; A/D `Dodge_*` pick is mirrored with strafe |
| **Pickup** | **`PickUp`** | General | Shipped — loot / `E` |
| **Interact / use** | `Interact`, `Use_Item` | General | Chest, doors, horse care |
| **Throw** | `Throw` | General | Later throws |
| **Sit (chair)** | `Sit_Chair_Down` → `Sit_Chair_Idle` → `Sit_Chair_StandUp` | Simulation | Idle shipped; transitions loaded |
| **Sit (floor)** | `Sit_Floor_*` | Simulation | Camp |
| **Sleep** | **`Lie_Down` → `Lie_Idle` loop**; wake **`Lie_StandUp`** | Simulation | Shipped — `setActivity('lieIdle')` |
| **Hit light / heavy** | **`Hit_A`**, **`Hit_B`** | General | Shipped |
| **Death** | **`Death_A`**, **`Death_B`** (+ `Death_*_Pose` for corpse) | General | Shipped |

---

## Combat — melee pool (F / LMB)

One button picks a random clip from the weapon-class pool (phase lock + no immediate repeat; 1 s idle clears the last-clip lock):

| Loadout | Id | Clip key | KayKit name |
| --- | --- | --- | --- |
| 1H default sword / bronze saber | `kick` | `kick` | `Melee_Unarmed_Attack_Kick` |
| 1H default sword / bronze saber | `punch` | `punch` | `Melee_Unarmed_Attack_Punch_A` |
| 1H default sword / bronze saber | `chop` | `chop` | `Melee_1H_Attack_Chop` |
| 1H default sword / bronze saber | `sliceH` | `sliceH` | `Melee_1H_Attack_Slice_Horizontal` |
| 1H default sword / bronze saber | `sliceD` | `sliceD` | `Melee_1H_Attack_Slice_Diagonal` |
| 1H default sword / bronze saber | `stab1h` | `stab1h` | `Melee_1H_Attack_Stab` |
| 1H default sword / bronze saber | `jumpChop` | `jumpChop` | `Melee_1H_Attack_Jump_Chop` |
| 2H bronze axe | `stab2h` | `stab2h` | `Melee_2H_Attack_Stab` |
| 2H bronze axe | `spinning2h` | `spinning2h` | `Melee_2H_Attack_Spinning` |
| 2H bronze axe | `chop2h` | `chop2h` | `Melee_2H_Attack_Chop` |
| 2H bronze axe | `slice2h` | `slice2h` | `Melee_2H_Attack_Slice` |
| 2H bronze axe | `spin2h` | `spin2h` | `Melee_2H_Attack_Spin` |

**Kick inventory (KayKit Character Animations 1.1):** Rig_Medium CombatMelee ships one kick — `Melee_Unarmed_Attack_Kick`. There is no `Kick_B` or second Medium kick. Rig_Large `Melee_Unarmed_Kick` is a different rest pose and does not play on the Adventurer Medium rig. The 1H pool therefore keeps this single kick and adds the grounded 1H sword swings. Hired Rogues share `oneHandSteps`. Starting fighters use `fighterMeleeSteps` (chop / sliceH / sliceD / stab1h). Archer/mage point-blank is `punch`. Catalog: [kaykit-character-animations.md](kaykit-character-animations.md).

**Jump chop:** `Melee_1H_Attack_Jump_Chop` is in the 1H pool. The clip hops hips ~0.67 m / feet ~0.87 m, lands, then chops. Hero melee stays on the grounded plant FSM — `playFull` shows the hop, the capsule does not take jump velocity. Windup **260 ms** lands `clipStrikeAt` **0.733** on the landing chop (`clipTimeScale` **2.819**). Dual-wield clips stay on the light-raider tell. `Melee_2H_Attack_Spin` uses a **390 ms** coil so `clipTimeScale` stays ≤ 3.

---

## Squad orders (Hetman)

Full-body plant → gesture → recover. Capsule plants through the pose; squad `hear`, toast, bark SFX, and juice fire at **gesture peak** (`broadcastAtSec`), not keypress. Toggle-clear / Esc stay silent (no dismiss clip). Tunables: `CONFIG.orders.heroGesture`. Runtime: `apps/game/src/player/commandVerb.ts`.

| Kind | Logical key | KayKit clip | Playback |
| --- | --- | --- | --- |
| **follow** (`1`) | `waving` | `Waving` | `playFull` from `t=0`, `timeScale` **1.2**, wall hold **0.85 s**, peak **0.38 s** |
| **hold** (`2`) | `block` | `Melee_Block` | Short tap; `timeScale` **1.15**, hold **0.42 s**, peak **0.18 s**. Sustained `Melee_Blocking` stays ally Hold brace |
| **charge** (`3`) | `dodgeForward` | `Dodge_Forward` | Truncated to match ally Charge opener; `timeScale` **1.15**, hold **0.34 s**, peak **0.14 s** |
| **horn** (`R`) | `magicRaise` | `Ranged_Magic_Raise` | Arms-up call (no bulava mesh); `timeScale` **1.6**, hold **0.55 s**, peak **0.34 s** |

Plant **70 ms**, recover **90 ms**. Dash / melee / jump reject while the verb is live; recover returns loco. Camp auto-follow uses the same Follow wave. `prefers-reduced-motion` scales plant off and shortens the pose (`reducedMotionScale` **0.65**).

Config: `CONFIG.combat.meleeCycle.oneHandSteps` / `twoHandSteps`. Playback: **`playFull` from `t=0` through `clipRecoverAt`**. The hero plants (`plantMs` **80**), steps on the active window, and holds yaw for the verb. Weapon damage scale applies to every pool step. Fight swings draw no slash ribbon or ground sector. Runtime: `apps/game/src/player/melee.ts` + `combat/strikeClock.ts`. Quality lock: [animation-principles.md](animation-principles.md).

| Also loaded | Clips |
| --- | --- |
| Hostiles / later | `dualSlice` (raider), block suite |

---

## Phase B — ranged / magic

`Rig_Medium_CombatRanged.glb` is shipped for squad archer/mage. Hero bow / gun / magic stay later. No muskets; `Ranged_Magic_Summon` unused. Squad verbs: [ally-animation-matrix.md](ally-animation-matrix.md).

| Loadout | Clips |
| --- | --- |
| **Bow** (hero later; squad archer now) | `Ranged_Bow_Draw`→`Release`, `Draw_Up`→`Release_Up`; move `Running_HoldingBow` |
| **1H gun** | `Ranged_1H_Aiming`, `Shoot(ing)`, `Reload` |
| **2H gun** | `Ranged_2H_Aiming`, `Shoot(ing)`, `Reload` |
| **Magic** (hero later; squad mage now) | `Ranged_Magic_Raise` / `Spellcasting` / `Spellcasting_Long` → `Ranged_Magic_Shoot` |

---

## Fully packed checklist

1. **Verb map** — this file (defaults + Phase B).
2. **Defaults row** — `Walking_B` / `Running_B` / `Lie_Idle` / `PickUp` / `Hit_A|B` / `Death_A|B`.
3. **Ship list** — MovementAdvanced in `asset-manifest.json` + `public/models/animations/`; CombatRanged shipped for squad archer/mage; hero Phase B still later.
4. **Code pointers**
   - `loadCharacterClips` bindings — `characterAnimator.ts`
   - Loco thresholds + relative move — `update(dt, speed, { localX, localZ })` (hero WASD; allies body-relative Hold/Form, not camera WASD). Shared mixer: phase-sync, smoothstep, `CONFIG.party.loco*`
   - Sit / sleep / lie — `setActivity('sitIdle' | 'lieIdle' | …)`
   - Pickup — `playFull('pickup')` on loot `E` (`main.ts` + controller helper)
   - Dash — `playFull('dodge*')` in `beginDash`
   - Squad orders / horn — `beginCommandGesture` → `commandVerb.ts` (`playFull` waving / block / dodgeForward / magicRaise)
   - Facing — `mainCharacterController` yaw → camera forward (not move vector)
5. **Phase A / B** — A = hero melee + MovementAdvanced; B = hero bow / gun / magic. CombatRanged GLB already loaded for squad.

---

## Logical keys → clip names (Phase A loader)

| `CharacterClips` key | Clip name |
| --- | --- |
| `idle` | `Idle_A` |
| `walk` | `Walking_B` |
| `run` | `Running_B` |
| `kick` / `punch` / `chop` / `sliceH` / `sliceD` / `stab1h` / `jumpChop` | Random 1H melee pool (hero + hired Rogues). Starting fighters: chop / slices / stab1h. Archer/mage close: `punch` |
| `stab2h` / `spinning2h` / `chop2h` / `slice2h` / `spin2h` | Random 2H melee pool (hero axe) |
| `chop` | Also shield-guard hostile tell |
| `hit` / `hitHeavy` | `Hit_A` / `Hit_B` |
| `death` / `deathB` | `Death_A` / `Death_B` |
| `pickup` / `interact` / `useItem` / `throw` | `PickUp` / `Interact` / `Use_Item` / `Throw` |
| `jumpStart` / `jumpIdle` / `jumpLand` | `Jump_Start` / `Jump_Idle` / `Jump_Land` |
| `jumpFullShort` | `Jump_Full_Short` (fallback only) |
| `dodgeForward` (+ L/R/Back) | `Dodge_*` |
| `lieDown` / `lieIdle` / `lieStandUp` | `Lie_*` |
| `sitIdle` / `sitChairDown` / `sitChairStandUp` | `Sit_Chair_*` |
| `block` / `blocking` / `blockAttack` / `blockHit` | `Melee_Block*` |
| `waving` | `Waving` (Hetman Follow gesture; ally ack alternate) |
| `hammering` | `Hammering` (hub ambient; shared pack) |
| `runBow` | `Running_HoldingBow` (squad archer) |
| `bowDraw` / `bowDrawUp` / `bowRelease` / `bowReleaseUp` | Squad archer CombatRanged |
| `magicRaise` / `magicCast` / `magicCastLong` / `magicShoot` | Squad mage CombatRanged |
