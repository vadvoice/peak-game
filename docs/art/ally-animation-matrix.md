# Squad allies — KayKit verb map

Locked clip bindings for Peak **squad members** (Knight / hired Rogue, Rig_Medium). Shared pack with the main hero via `loadCharacterClips()`. Catalog: [kaykit-character-animations.md](kaykit-character-animations.md). Hero mirror: [main-hero-animation-matrix.md](main-hero-animation-matrix.md). Playback quality: [animation-principles.md](animation-principles.md).

Runtime: `apps/game/src/units/characterAnimator.ts` + `apps/game/src/units/allyCombatFeel.ts` + `apps/game/src/units/squad.ts` + `apps/game/src/ai/hostOrders.ts` (+ `ally.ts`).

**Convention:** Allies use **speed-only** loco (`update(dt, horizontalSpeed)` — no camera-relative strafe/back). Prefer **`playUpper`** for melee so legs can settle; **`playFull`** for committed opens (Charge dodge, order ack); **`setBrace(true)`** for Hold upper-body block (legs stay live). Hero melee already plants + `playFull`; ally/hostile body-commit is the follow-up pass.

---

## Phase A (now)

| Verb | Clip(s) | Playback | Call site |
| --- | --- | --- | --- |
| **Idle / Walk / Run** | `Idle_A` / `Walking_B` / `Running_B` | loco `update(speed)` | `squad.updateAnim` |
| **Order ack** | `Cheering` / `Waving` (odd/even) | `playFull` after hear delay | `hostOrders` ack phase |
| **Charge open** | `Dodge_Forward` | `playFull` once after ack | `hostOrders` `chargeDodge` |
| **Hold brace** | `Melee_Blocking` (upper) | `setBrace(true)` while settled on arc | `hostOrders` Hold |
| **Hold riposte** | `Melee_Block_Attack` | `playUpper` on first melee step | `tickAllyAttack` Hold |
| **Hold block hit** | `Melee_Block_Hit` | `playUpper` while `isGuarding` | `ally.takeHit` |
| **Melee pool** | 1H random `kick` / `punch` / `chop` / `sliceH` / `sliceD` / `stab1h` / `jumpChop` (allies carry the 1H sword) | `playUpper` from `t=0` through `clipRecoverAt`; `jumpChop` uses `playFull` so the leap reads | `tickAllyAttack` |
| **Hit** | `Hit_A` / `Hit_B` | `playUpper` if moving, else `playFull`; guard → `blockHit` | `allyCombatFeel.playAllyHit` |
| **Death** | `Death_A` / `Death_B` | `playFull` + `hold` | `ally.takeHit` → 0 HP |

**HP:** `CONFIG.combat.allyMaxHp`, i-frames, guard damage scale; corpse despawn `CONFIG.party.allyCorpseDespawnSec` (frees hire slot).

Out of scope for allies (hero-only): walk back / strafe, dash L/R/Back, jump suite, pickup / lie.

---

## Melee pool (ally)

Allies keep the default 1H sword, so they use `CONFIG.combat.meleeCycle.oneHandSteps`. Each swing picks a random clip and skips the last clip. Idle past `meleeCycle.resetSec` clears the last-clip lock. Hold still opens with `Melee_Block_Attack` on the first swing after idle.

| Id | Clip key | KayKit name |
| --- | --- | --- |
| `kick` | `kick` | `Melee_Unarmed_Attack_Kick` |
| `punch` | `punch` | `Melee_Unarmed_Attack_Punch_A` |
| `chop` | `chop` | `Melee_1H_Attack_Chop` |
| `sliceH` | `sliceH` | `Melee_1H_Attack_Slice_Horizontal` |
| `sliceD` | `sliceD` | `Melee_1H_Attack_Slice_Diagonal` |
| `stab1h` | `stab1h` | `Melee_1H_Attack_Stab` |
| `jumpChop` | `jumpChop` | `Melee_1H_Attack_Jump_Chop` |

KayKit 1.1 Rig_Medium has one kick clip. Allies keep this 1H pool with the hero. `jumpChop` plays `playFull` (hips/legs carry the hop); other pool clips stay `playUpper`.

Damage = `CONFIG.combat.allyDamage × step.damageScale`. Horn buff scales Charge cooldown / upper `timeScale` via `hornMeleeMult`.

---

## Orders ↔ anim

| Order | Loco | Extra |
| --- | --- | --- |
| `none` | idle / slow walk catch-up | no combat seek |
| `follow` (Form Up) | walk/run living flock (`formWalk` / `formCatchUp`); floor `formMinKeepSpeed` | hear→ack; melee if foe already in `allyRange` |
| `hold` | shuffle at `holdShuffle` to drifting Hetman-anchored arc → brace | hear→ack; `setBrace`; riposte `blockAttack`; melee in range only (no chase) |
| `charge` | dodge burst then `chargeJog` seek | hear→ack→`Dodge_Forward`→**release full**→jog loco→upper melee; empty aggro → `none` |

---

## Checklist

1. Verb map — this file.
2. Shared clips already shipped (MovementAdvanced + CombatMelee block suite + Simulation Cheering/Waving).
3. Code — `hostOrders` FSM; `squad` separation / stuck / hire; loco via `characterAnimator.update`.
