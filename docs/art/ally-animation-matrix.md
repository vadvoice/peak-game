# Squad allies — KayKit verb map

Locked clip bindings for Peak **squad members** (Rig_Medium). Shared pack with the main hero via `loadCharacterClips()`. Catalog: [kaykit-character-animations.md](kaykit-character-animations.md). Hero mirror: [main-hero-animation-matrix.md](main-hero-animation-matrix.md). Playback quality: [animation-principles.md](animation-principles.md).

Runtime: `apps/game/src/units/characterAnimator.ts` + `apps/game/src/units/allyCombatFeel.ts` + `apps/game/src/units/squad.ts` + `apps/game/src/ai/hostOrders.ts` (+ `ally.ts`).

**Convention:** Allies use **speed-only** loco (`update(dt, horizontalSpeed)` — no camera-relative strafe/back). Prefer **`playUpper`** for fight verbs so legs can settle; **`playFull`** for committed opens (Charge dodge, order ack, hired `jumpChop`); **`setBrace(true)`** for Hold upper-body block (legs stay live). Hero melee already plants + `playFull`; ally/hostile body-commit is the follow-up pass.

Starting mix: `CONFIG.party.startRoles` = fighter, fighter, archer, mage (`allyCount` 4). Hired villagers stay Rogue + sword + the full 1H pool (no hire class picker). Combat fires only on Follow / Hold / Charge. Archer range ~8 m; mage range ~7 m (`CONFIG.combat.squadRoles`).

---

## Phase A (now)

| Verb | Clip(s) | Playback | Call site |
| --- | --- | --- | --- |
| **Idle / Walk / Run** | `Idle_A` / `Walking_B` / `Running_B` | loco `update(speed)` | `squad.updateAnim` |
| **Archer combat run** | `Running_HoldingBow` | loco while archer moves | `squad.updateAnim` |
| **Order ack** | `Cheering` / `Waving` (odd/even) | `playFull` after hear delay | `hostOrders` ack phase |
| **Charge open** | `Dodge_Forward` | `playFull` once after ack | `hostOrders` `chargeDodge` |
| **Hold brace** | `Melee_Blocking` (upper) | `setBrace(true)` while settled on arc — **fighters only** | `hostOrders` Hold |
| **Hold riposte** | `Melee_Block_Attack` | `playUpper` on first melee step | `tickAllyAttack` Hold |
| **Hold block hit** | `Melee_Block_Hit` | `playUpper` while `isGuarding` | `ally.takeHit` |
| **Fighter melee** | `chop` / `sliceH` / `sliceD` / `stab1h` | `playUpper` from `t=0` through `clipRecoverAt` | `tickAllyAttack` |
| **Hired Rogue melee** | full 1H pool (`kick` / `punch` / `chop` / slices / `stab1h` / `jumpChop`) | `playUpper` (`jumpChop` `playFull`) | `tickAllyAttack` |
| **Archer shot** | `Ranged_Bow_Draw`→`Release` or `Draw_Up`→`Release_Up` | `playUpper`; point-blank `punch` | `tickAllyAttack` |
| **Mage cast** | `Ranged_Magic_Raise` / `Spellcasting` / `Spellcasting_Long` → `Ranged_Magic_Shoot` | `playUpper`; point-blank `punch` | `tickAllyAttack` |
| **Hit** | `Hit_A` / `Hit_B` | `playUpper` if moving, else `playFull`; guard → `blockHit` | `allyCombatFeel.playAllyHit` |
| **Death** | `Death_A` / `Death_B` | `playFull` + `hold` | `ally.takeHit` → 0 HP |

**HP:** per-role `CONFIG.combat.squadRoles.*.maxHp` (hired Rogues use fighter HP). I-frames, guard damage scale; corpse despawn `CONFIG.party.allyCorpseDespawnSec` (frees hire slot).

Out of scope for allies (hero-only): walk back / strafe, dash L/R/Back, jump suite, pickup / lie.

---

## Fight pools

Random clip, skip last. Idle past `meleeCycle.resetSec` clears the last-clip lock. Hold fighters still open with `Melee_Block_Attack` on the first swing after idle.

### Starting fighter (Knight + sword + `shield_round`)

| Id | Clip key | KayKit name |
| --- | --- | --- |
| `chop` | `chop` | `Melee_1H_Attack_Chop` |
| `sliceH` | `sliceH` | `Melee_1H_Attack_Slice_Horizontal` |
| `sliceD` | `sliceD` | `Melee_1H_Attack_Slice_Diagonal` |
| `stab1h` | `stab1h` | `Melee_1H_Attack_Stab` |

### Hired Rogue (sword, no shield)

Keeps `CONFIG.combat.meleeCycle.oneHandSteps` (kick / punch / sword swings / jump chop).

### Archer (Ranger + `bow_withString`)

| Id | Windup | Release |
| --- | --- | --- |
| `bowFlat` | `Ranged_Bow_Draw` | `Ranged_Bow_Release` |
| `bowLob` | `Ranged_Bow_Draw_Up` | `Ranged_Bow_Release_Up` |

### Mage (Mage + `staff`)

| Id | Windup | Release |
| --- | --- | --- |
| `magicRaise` | `Ranged_Magic_Raise` | `Ranged_Magic_Shoot` |
| `magicCast` | `Ranged_Magic_Spellcasting` | `Ranged_Magic_Shoot` |
| `magicCastLong` | `Ranged_Magic_Spellcasting_Long` | `Ranged_Magic_Shoot` |

`Ranged_Magic_Summon` and gun clips stay unused. Damage = role `damage × step.damageScale`. Horn buff scales Charge cooldown / upper `timeScale` via `hornMeleeMult`.

---

## Orders ↔ anim

| Order | Loco | Extra |
| --- | --- | --- |
| `none` | idle / slow walk catch-up | no combat seek |
| `follow` (Form Up) | walk/run living flock (`formWalk` / `formCatchUp`); floor `formMinKeepSpeed` | hear→ack; fight if foe already in role range |
| `hold` | shuffle at `holdShuffle` to drifting Hetman-anchored arc; ranged sit `holdRangedBackM` behind | hear→ack; fighters front + `setBrace`; ranged rear shoot, no brace; fight in range only (no chase) |
| `charge` | dodge burst then `chargeJog` seek | hear→ack→`Dodge_Forward`→**release full**→jog loco→fight; fighters close to melee, ranged stop at fire range; empty aggro → `none` |

---

## Checklist

1. Verb map — this file.
2. Shared clips: MovementAdvanced + CombatMelee block suite + Simulation Cheering/Waving + CombatRanged bow/magic.
3. Code — `hostOrders` FSM; `squad` separation / stuck / hire; loco via `characterAnimator.update`.
