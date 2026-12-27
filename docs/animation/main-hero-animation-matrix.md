# Main hero — KayKit verb map

Locked clip bindings for Peak’s **main hero** (Rig_Medium Adventurer). Clip catalog and kit paths: [kaykit-character-animations.md](./kaykit-character-animations.md). Playback quality (ease, anticipation, follow-through): [animation-principles.md](./animation-principles.md). Runtime: `apps/game/src/units/characterAnimator.ts` + `apps/game/src/player/mainCharacterController.ts` + `apps/game/src/player/jump.ts` + `apps/game/src/player/StylizedLocomotionController.ts` + `apps/game/src/player/ClaySpringRig.ts` + `apps/game/src/player/commandVerb.ts`.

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
| **Loco playback rule** | Same clips as above | — | **Quality lock:** finish the outgoing stride (or phase-sync the blend) before starting the next gait sequence — walk/run/strafe/back/idle/brake. Ramped capsule speed + mixer `timeScale`; no restart at **t = 0** on every input tick ([animation-principles.md](./animation-principles.md) anti-ice) |
| **Sneak / crouch / crawl** | `Sneaking`, `Crouching`, `Crawling` | MovementAdvanced | Optional hub/stealth |
| **Jump** | `Jump_Start` → `Jump_Idle` → `Jump_Land` | MovementBasic | Shipped — plant `100 ms` then hop; walk-off skips plant; coyote hop and double jump reuse `Jump_Start`; `Jump_Full_Short` fallback only |
| **Dash / dodge** | `Dodge_Forward` (+ L/R/Back by dir) `playFull` for the **0.40 s** verb | MovementAdvanced | Shipped — clip-timed plant / burst / recover; `timeScale` ≈ 1; A/D `Dodge_*` pick is mirrored with strafe. Air-dodge keeps `Jump_Idle` and stretches `visualRoot` |
| **Pickup** | **`PickUp`** | General | Shipped — loot / `E` |
| **Interact / use** | `Interact`, `Use_Item` | General | Chest, doors, horse care |
| **Throw** | `Throw` | General | Later throws |
| **Sit (chair)** | `Sit_Chair_Down` → `Sit_Chair_Idle` → `Sit_Chair_StandUp` | Simulation | Idle shipped; transitions loaded |
| **Sit (floor)** | `Sit_Floor_*` | Simulation | Camp |
| **Sleep** | **`Lie_Down` → `Lie_Idle` loop**; wake **`Lie_StandUp`** | Simulation | Shipped — `setActivity('lieIdle')` |
| **Hit light / heavy** | **`Hit_A`**, **`Hit_B`** | General | Shipped |
| **Death** | **`Death_A`**, **`Death_B`** (+ `Death_*_Pose` for corpse) | General | Shipped |

---

## Combat — hero 1H combo graph (F / LMB)

Hero 1H plays `CONFIG.combat.meleeCycle.hero1hSteps` through `comboGraph`. No-stick mash always follows the default spine named by `lightChain`. Stick does not change the opener. After jump-chop recover, visual-only `stab1h` settle. Buffer **220 ms** opens at combo progress **0.35**. After active ends, a buffered press enters a **140–200 ms** edge link, then the next damage coil from `t=0`. Crossfade **0.10 s**. Finisher does not chain. Loco / dash may interrupt recover after **0.65**; a live link finishes. Idle **1 s** or settle resets to the opener. Stick sampled at the buffered press must clear deadzone **0.35** and hold **80 ms**. Held stick flavors the from→to link and scales upcoming beat travel; it does not replace the spine beat. Rare inserts, max one per string: left after beat 1 or 2 plays `sliceD` then rejoins; forward after beat 2 plays `kick` then rejoins the finisher. 2H bronze axe still picks a random clip from `twoHandSteps` (no immediate repeat). Progress is `action.time / clipRecoverAt`. Runtime envelope: `apps/game/src/player/comboAnimator.ts`. Rhythm timing: a press within `CONFIG.combat.meleeCycle.rhythm.onBeatMs` of the beat's hit frame chains the next beat with a tier (weight floor and damage from `rhythm.tierDamage`). Off-beat presses still chain with no tier. No on-screen cue.

| Beat | Id | Clip key | KayKit name |
| --- | --- | --- | --- |
| spine 1 opener | `sliceH` | `sliceH` | `Melee_1H_Attack_Slice_Horizontal` |
| spine link | — | melee carry / `dodge*` / `block` | per `sliceH → spinning2h` + stick |
| spine 2 spin | `spinning2h` | `spinning2h` | `Melee_2H_Attack_Spinning` |
| spine link | — | `dodgeForward` / strafe trim / `blockHit` | per `spinning2h → jumpChop` + stick |
| spine 3 finisher | `jumpChop` | `jumpChop` | `Melee_1H_Attack_Jump_Chop` |
| settle | `stab1h` | `stab1h` | `Melee_1H_Attack_Stab` (visual only) |
| rare left insert | `sliceD` | `sliceD` | `Melee_1H_Attack_Slice_Diagonal` |
| rare forward insert | `kick` | `kick` | `Melee_Unarmed_Attack_Kick` |

KayKit Medium ships no 1H spin. The spin beat reuses `Melee_2H_Attack_Spinning` (hip yaw ~360°) until an authored 1H clip exists. Punch stays on hired-Rogue `oneHandSteps`. Starting fighters use `fighterMeleeSteps`. Archer/mage point-blank is `punch`. Catalog: [kaykit-character-animations.md](./kaykit-character-animations.md).

**Jump chop:** Beat 3 finisher. The clip hops hips ~0.67 m / feet ~0.87 m, lands, then chops. Hero melee stays on the grounded plant FSM — combo `playBeat` shows the hop, the capsule does not take jump velocity. Combo envelope lands `clipStrikeAt` **0.733** on the landing chop (windup **403 ms**). Dual-wield clips stay on the light-raider tell. `Melee_2H_Attack_Spin` stays on the 2H axe pool with a **390 ms** coil so `clipTimeScale` stays ≤ 3.

**2H axe pool (random):** `stab2h`, `spinning2h`, `chop2h`, `slice2h`, `spin2h`.

---

## Combat Hopak (F, shared with the saber)

F / LMB picks a series per new string: the saber combo or the Hopak kicks, at random. Mid-kick presses continue the kick chain. A finisher ignores F, so the next press rolls again. Runtime: `pickSeries` in `player/CombatAnimator.ts`. Moves live in `COMBO_MOVES`, shared numbers in `COMBAT_TUNING` (`packages/game-config/src/CombatConfig.ts`). Buffer **150 ms**; a buffered press fires at move progress **0.55–0.85**. Blends **0.08 s** through `crossFadeFull`. Damage, active window and launch sit in each move's `hit`.

| Move | KayKit clip | `visualRoot` stunt | Follow-up |
| --- | --- | --- | --- |
| `hopakKick` | `Melee_Unarmed_Attack_Kick` | — | `hopakSweep` |
| `hopakSweep` | `Melee_2H_Attack_Spinning` | — (spin is in the clip) | `spinKick` |
| `spinKick` | kick | yaw 360° | `butterflyKick` |
| `butterflyKick` | kick | roll 360° + hop | finisher |
| `launcher` (Space during the ground string) | kick | yaw 360° | `airKick` |
| `airKick` → `airSpinKick` | kick | — / yaw 360° | `airSlam` |
| `airSlam` | `Melee_1H_Attack_Chop` | pitch 360° | finisher, holds until touchdown |
| `vault` (double-tap Shift + move) | `Dodge_*` | 360° toward travel + hop | `hopakKick` |

KayKit Medium ships one kick clip, so kick variety comes from the stunts. `kickAlt` is the same clip on a second action so kick → kick can blend.

Feedback scales with `hit.weight` (`COMBAT_TUNING.juice.weights`):

| Weight | Kicks | Saber beats (`step.weight`) |
| --- | --- | --- |
| light | `hopakKick`, `hopakSweep`, `airKick` | `sliceH`, `sliceD` |
| medium | `spinKick`, `launcher`, `airSpinKick` | `spinning2h`, `chop`, `kick`; 2H `stab2h`, `spinning2h`, `slice2h` |
| heavy | `butterflyKick`, `airSlam` | `jumpChop`; 2H `chop2h`, `spin2h` |

A saber opener turns toward the held stick (else the hero's current line). No auto-aim and no gap slide: the swing goes where the hero faces, and a target off that line can be missed.

The trail follows whatever the clip swings: the right foot on kick clips, the weapon on `hopakSweep` and `airSlam`.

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

Config: `CONFIG.combat.meleeCycle.hero1hSteps` + `comboGraph` (hero 1H) / `twoHandSteps` (hero 2H) / `combo` envelope. Playback: 1H `combo.playBeat` from `t=0` through `clipRecoverAt`; links `combo.playLink` on the edge row (`startAt`/`endAt`, timeScale ~1); chain `crossFadeFull` **0.10 s**. 2H still `playFull`. The opener plants (`plantMs` **80**); chain commits do not re-plant. Active step uses facing + lateral, scaled by stick; yaw holds on damage and may aim-assist on the link. Weapon damage scale applies to every chain / pool step. Hero strike window draws a blade-tip smear; no gold ground sector. Runtime: `apps/game/src/player/melee.ts` + `comboAnimator.ts` + `combat/strikeClock.ts`. Quality lock: [animation-principles.md](./animation-principles.md).

| Also loaded | Clips |
| --- | --- |
| Hostiles / later | `dualSlice` (raider), block suite |

---

## Phase B — ranged / magic

`Rig_Medium_CombatRanged.glb` is shipped for squad archer/mage. Hero bow / gun / magic stay later. No muskets; `Ranged_Magic_Summon` unused. Squad verbs: [ally-animation-matrix.md](./ally-animation-matrix.md).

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
| `sliceH` / `spinning2h` / `jumpChop` | Hero 1H default no-stick spine, in that order; `stab1h` is post-finisher settle only |
| `sliceD` / `kick` | Hero 1H rare inserts; also hired-Rogue / fighter pools as below |
| `kick` / `punch` / `chop` / `sliceH` / `sliceD` / `stab1h` / `jumpChop` | Hired-Rogue 1H pool. Starting fighters: chop / slices / stab1h. Archer/mage close: `punch` |
| `dodgeForward` / `dodgeBack` / `dodgeLeft` / `dodgeRight` | Hero dash, Charge opener, and truncated 1H combo links when a melee carry pops (A/D mirrored) |
| `block` / `blockHit` | Rare back-stick combo links; Hold gesture still uses `block` |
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
