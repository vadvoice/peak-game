# Squad allies — KayKit verb map

Locked clip bindings for Peak **squad members** (Rig_Medium). Shared pack with the main hero via `loadCharacterClips()`. Catalog: [kaykit-character-animations.md](./kaykit-character-animations.md). Hero mirror: [main-hero-animation-matrix.md](./main-hero-animation-matrix.md). Playback quality: [animation-principles.md](./animation-principles.md).

Runtime: `apps/game/src/units/characterAnimator.ts` + `apps/game/src/units/allyCombatFeel.ts` + `apps/game/src/units/allyMelee.ts` + `apps/game/src/units/squad.ts` + `apps/game/src/ai/hostOrders.ts` (+ `ally.ts`).

**Convention:** Allies pass **body-relative** loco (`update(dt, horizontalSpeed, { localX, localZ })`) so Hold/Form shuffle vs facing reads as walk / strafe / walk-back. Hero WASD stays camera-relative; do not copy WASD onto allies. Moving fight keeps **`playUpper`** so legs loco; in-range melee nearly stopped plants `CONFIG.combat.allyPlantMs` then **`playFull`** from `t=0` through `clipRecoverAt`. **`playFull`** also for Charge dodge, order ack, and hired `jumpChop`. **`setBrace(true)`** for Hold upper-body block (legs stay live). Mixer `timeScale` follows **actual** XZ speed after KCC.

**Loco quality:** Same **locomotion sequence lock** as the hero — phase-sync crossfade + smoothstep weights; no gait restart at **t = 0** ([animation-principles.md](./animation-principles.md)). Ground speed ramps (`allyAccel` / `allyBrake`). Idle seeds `Idle_A` / `Idle_B`. Settled archers loop `Ranged_Bow_Idle` so the bow sits in both hands (Idle_A hangs the arms).

Starting mix: `CONFIG.party.startRoles` = fighter, fighter, archer, mage (`allyCount` 4). Hired villagers stay Rogue + sword + the full 1H pool (no hire class picker). Combat fires only on Follow / Hold / Charge. Archer range ~8 m; mage range ~7 m (`CONFIG.combat.squadRoles`).

---

## Phase A (now)

| Verb | Clip(s) | Playback | Call site |
| --- | --- | --- | --- |
| **Idle / Walk / Run / back / strafe** | `Idle_A` or `Idle_B` / `Walking_B` / `Running_B` / `Walking_Backwards` / `Running_Strafe_*` | loco `update(speed, relative)` | `squad.updateAnim` |
| **Archer combat idle** | `Ranged_Bow_Idle` | full-body loop while holding bow, settled, not drawing | `squad.updateAnim` `setBowHold` |
| **Archer combat run** | `Running_HoldingBow` | loco while archer moves | `squad.updateAnim` |
| **Order ack** | `Cheering` / `Waving` (odd/even) | `playFull` after hear delay | `hostOrders` ack phase |
| **Charge open** | `Dodge_Forward` | `playFull` once after ack | `hostOrders` charge command (`brain/squad/commands/charge.ts`) |
| **Hold brace** | `Melee_Blocking` (upper) | `setBrace(true)` while settled on arc — **fighters only** | hold command (`brain/squad/commands/hold.ts`) via `hostOrders` |
| **Hold riposte** | `Melee_Block_Attack` | planted `playFull` / moving `playUpper`; windows `CONFIG.combat.holdBlockAttack` | `allyMelee` Hold |
| **Hold block hit** | `Melee_Block_Hit` | `playUpper` while `isGuarding` | `ally.takeHit` |
| **Fighter melee** | `chop` / `sliceH` / `sliceD` / `stab1h` | moving `playUpper`; planted `playFull` from `t=0` through `clipRecoverAt` | `allyMelee` |
| **Hired Rogue melee** | full 1H pool (`kick` / `punch` / `chop` / slices / `stab1h` / `jumpChop`) | same plant rule; `jumpChop` always `playFull` | `allyMelee` |
| **Archer shot** | `Ranged_Bow_Draw`→`Release` or `Draw_Up`→`Release_Up` | moving `playUpper`; Hold/settled `playFull`; draw from `t=0`; nock visible on draw, hidden on release; point-blank `punch` | `allyMelee` |
| **Mage cast** | `Ranged_Magic_Raise` / `Spellcasting` / `Spellcasting_Long` → `Ranged_Magic_Shoot` | moving `playUpper`; Hold/settled `playFull`; Raise / CastLong start at `clipStartAt` **0** so the lift reads; point-blank `punch` | `allyMelee` |
| **Hit** | `Hit_A` / `Hit_B` | `playUpper` if moving, else `playFull`; guard → `blockHit` | `allyCombatFeel.playAllyHit` |
| **Death** | `Death_A` / `Death_B` | `playFull` + `hold` | `ally.takeHit` → 0 HP |

**HP:** per-role `CONFIG.combat.squadRoles.*.maxHp` (hired Rogues use fighter HP). I-frames, guard damage scale; corpse despawn `CONFIG.party.allyCorpseDespawnSec` (frees hire slot).

Out of scope for allies (hero-only): dash L/R/Back, jump suite, pickup / lie. Allies **do** use walk-back / strafe clips when travel disagrees with facing.

---

## Fight pools

Random clip, skip last. Idle past `meleeCycle.resetSec` clears the last-clip lock. Hold fighters still open with `Melee_Block_Attack` on the first swing after idle (`CONFIG.combat.holdBlockAttack`). Melee uses the shared `createStrikeClock` — windup / active sweep / recover; `claimHit` once per target.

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

`Ranged_Magic_Summon` and gun clips stay unused. Damage = role `damage × step.damageScale`. Horn buff scales Charge cooldown / clip `timeScale` via `hornMeleeMult`.

---

## Orders ↔ anim

| Order | Loco | Extra |
| --- | --- | --- |
| `none` | idle / slow walk catch-up; speed ramps | no combat seek |
| `follow` (Form Up) | walk/run living flock (`formWalk` / `formCatchUp`); floor `formMinKeepSpeed`; relative if facing a foe while drifting | hear→ack; fight if foe already in role range |
| `hold` | shuffle at `holdShuffle` to drifting Hetman-anchored arc; **face foe / line** so travel reads strafe/back; ranged sit `holdRangedBackM` behind | hear→ack; fighters front + `setBrace`; ranged rear shoot, no brace; fight in range only (no chase) |
| `charge` | dodge burst then `chargeJog` seek | hear→ack→`Dodge_Forward`→**release full**→jog loco→fight; fighters close to melee, ranged stop at fire range; empty aggro → `none` |

---

## Checklist

1. Verb map — this file.
2. Shared clips: MovementAdvanced + CombatMelee block suite + Simulation Cheering/Waving + CombatRanged bow/magic (`Ranged_Bow_Idle`, Draw/Release, Magic Raise/Cast/Shoot) + `Idle_B`.
3. Code — `hostOrders` FSM; `squad` separation / stuck / hire / relative `updateAnim`; loco via `characterAnimator.update`; fight via `allyMelee`.
