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
| **Run / sprint** | **`Running_B`** | MovementBasic | Shipped — main hero only (`createCharacterAnimator` opt `sprint`): above `party.locoSprintSpeed` the `sprint` loco state blends in with the normal fade. The sprint clip is derived at load from `Running_B` (`deriveSprintClip`): longer legs (`sprintLegStrideMul`, playback divided by it), wider arms (`sprintArmSwingMul`, `sprintArmSpreadRad`), static chest and head lean (`sprintLeanRad`). `ClaySpringRig` adds only a damped follow-through spring on the sprint blend (`sprintLagHz`, `sprintLagDamp`, `sprintArmLagRad`); the lean is not applied twice. Sprint step sound on the hero `footstep` event |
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

## Combat Hopak (F / LMB: kick or sword string)

One move machine (`player/CombatAnimator.ts`) runs every hero F / LMB string. A fresh press rolls 50/50: the kick string (`hopakKick`), or the sword string (`saberSlice`; `axeSlice` with the heavy axe). Each string follows its own `next` chain; mid-string presses continue it. A finisher ignores F, so the next press rolls again. Moves live in `COMBO_MOVES`, shared numbers in `COMBAT_TUNING` (`packages/game-config/src/CombatConfig.ts`). Buffer **150 ms**; a buffered press fires at move progress **0.55–0.85**. Blends **0.08 s** through `crossFadeFull`. The loot weapon’s `durationScale` tempos the sword strings only. Damage, active window and launch sit in each move’s `hit`.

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

Any opener turns toward the held stick during windup (else the hero’s current line), and the strike holds that line. No auto-aim and no gap slide: the swing goes where the hero faces, and a target off that line can be missed.

Sword strings: `saberSlice` (`sliceH`) → `saberSpin` (`spinning2h`) → `saberChop` (`jumpChop`). Heavy axe: `axeSlice` (`slice2h`) → `axeSpin` (`spin2h`) → `axeChop` (`chop2h`). Each clip’s `endAt` runs past its recover point so the strike lands before the cancel window.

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

Config: `COMBO_MOVES` for every hero string. `CONFIG.combat.meleeCycle.oneHandSteps` is the ally and hired-hand pool only.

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
| `sprint` | `Running_B`, derived at load (`deriveSprintClip`), not a kit clip |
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
