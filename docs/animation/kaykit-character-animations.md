# KayKit Character Animations — agent reference

Catalog of **KayKit Character Animations 1.1** clip names for Rig_Medium / Rig_Large. Use when choosing clips for KayKit Adventurers (and other KayKit humanoids), wiring `AnimationMixer`, or extending `loadCharacterClips` in `apps/game`.

| Item | Value |
| --- | --- |
| **Kit (local)** | `refs/assets/animations/KayKit_Character_Animations_1.1/` |
| **glTF bundles** | `Animations/gltf/Rig_Medium/*.glb`, `Animations/gltf/Rig_Large/*.glb` |
| **License** | CC0 ([itch.io](https://kaylousberg.itch.io/kaykit-animations)) |
| **Preview video** | `refs/inspiration/play/KayKit - Character Animations Preview Video.mp4` |
| **Provenance** | `docs/art/asset-manifest.json` (shipped rows under `Rig_Medium_*`) |

**Rig rule for Peak Game:** Ship gameplay on **`Rig_Medium`** only (matches KayKit Adventurers). **`Rig_Large`** is a separate, smaller clip set for bulky mannequins — do not retarget Medium clips onto Large rigs without validation.

**Clip name rule:** Names below are exact `AnimationClip.name` strings from the GLBs (`THREE.AnimationClip.findByName`). Every bundle also includes **`T-Pose`** (bind reference — not for gameplay).

---

## Peak Game — main hero verb map

**Canon defaults + Phase A/B checklist:** [main-hero-animation-matrix.md](./main-hero-animation-matrix.md). **Squad allies:** [ally-animation-matrix.md](./ally-animation-matrix.md). **Playback quality:** [animation-principles.md](./animation-principles.md).

Loaded in `apps/game/src/units/characterAnimator.ts` from `apps/game/public/models/animations/`.

| Logical key | Clip name | Bundle | Typical use |
| --- | --- | --- | --- |
| `idle` | `Idle_A` | General | Default standing loop |
| `walk` | **`Walking_B`** | MovementBasic | Main-hero / squad locomotion |
| `run` | **`Running_B`** | MovementBasic | Run + sprint (`timeScale`↑); **no `Running_C` in kit 1.1** |
| `walkBack` | `Walking_Backwards` | MovementAdvanced | Main-hero S (camera-facing) |
| `strafeLeft` / `strafeRight` | `Running_Strafe_Left` / `_Right` | MovementAdvanced | Main-hero A/D; clip pick mirrored so mesh-left `+X` matches travel |
| `kick` | `Melee_Unarmed_Attack_Kick` | CombatMelee | Hero + hired Rogue 1H pool |
| `punch` | `Melee_Unarmed_Attack_Punch_A` | CombatMelee | Hero + hired Rogue 1H pool; archer/mage point-blank |
| `chop` | `Melee_1H_Attack_Chop` | CombatMelee | Hero / starting fighter / hired Rogue + shield-guard hostile chop |
| `sliceH` | `Melee_1H_Attack_Slice_Horizontal` | CombatMelee | Hero / starting fighter / hired Rogue |
| `sliceD` | `Melee_1H_Attack_Slice_Diagonal` | CombatMelee | Hero / starting fighter / hired Rogue |
| `stab1h` | `Melee_1H_Attack_Stab` | CombatMelee | Starting fighter / hired Rogue; hero 1H post-finisher settle (visual only) |
| `jumpChop` | `Melee_1H_Attack_Jump_Chop` | CombatMelee | Hero + hired Rogue 1H pool; mesh hops, capsule stays grounded |
| `stab2h` | `Melee_2H_Attack_Stab` | CombatMelee | 2H hero melee pool + two-hand brute windup |
| `spinning2h` | `Melee_2H_Attack_Spinning` | CombatMelee | 2H hero melee pool + hero 1H combo-graph spin beat |
| `chop2h` | `Melee_2H_Attack_Chop` | CombatMelee | 2H hero melee pool |
| `slice2h` | `Melee_2H_Attack_Slice` | CombatMelee | 2H hero melee pool |
| `spin2h` | `Melee_2H_Attack_Spin` | CombatMelee | 2H hero melee pool |
| `dualSlice` | `Melee_Dualwield_Attack_Slice` | CombatMelee | Light raider hostile string opener |
| `dualChop` | `Melee_Dualwield_Attack_Chop` | CombatMelee | Light raider hostile string follow-up |
| `dualStab` | `Melee_Dualwield_Attack_Stab` | CombatMelee | Light raider hostile string finisher |
| `hit` / `hitHeavy` | `Hit_A` / `Hit_B` | General | Light / heavy flinch |
| `death` / `deathB` | `Death_A` / `Death_B` | General | KO (hold last frame) |
| `pickup` | `PickUp` | General | Floor loot `E` |
| `interact` | `Interact` | General | Chest / horse care / ambient |
| `jumpStart` / `jumpIdle` / `jumpLand` | `Jump_Start` / `Jump_Idle` / `Jump_Land` | MovementBasic | Hero jump suite (plant → air → land) |
| `jumpFullShort` | `Jump_Full_Short` | MovementBasic | Loaded fallback; runtime uses the suite |
| `dodgeForward` (+ L/R/Back) | `Dodge_*` | MovementAdvanced | Hero dash; allies Charge open (`dodgeForward`); A/D L/R pick mirrored with strafe |
| `blocking` | `Melee_Blocking` | CombatMelee | Fighter Hold brace `setBrace` (upper; legs live) |
| `cheering` / `waving` | `Cheering` / `Waving` | Simulation | Ally order ack after hear delay |
| `lieIdle` | `Lie_Idle` | Simulation | Sleep / rest `setActivity` |
| `sitIdle` | `Sit_Chair_Idle` | Simulation | Hub bench ambient |
| `hammering` | `Hammering` | Tools | Hub blacksmith ambient |
| `runBow` | `Running_HoldingBow` | MovementAdvanced | Squad archer combat run |
| `bowDraw` / `bowDrawUp` / `bowRelease` / `bowReleaseUp` | `Ranged_Bow_Draw` / `_Draw_Up` / `_Release` / `_Release_Up` | CombatRanged | Squad archer shot |
| `magicRaise` / `magicCast` / `magicCastLong` / `magicShoot` | `Ranged_Magic_Raise` / `_Spellcasting` / `_Spellcasting_Long` / `_Shoot` | CombatRanged | Squad mage cast |

Squad archer/mage load `Rig_Medium_CombatRanged.glb`. Hero Phase B ranged stays later. No muskets; `Ranged_Magic_Summon` unused. Other kit clips: sections below.

---

## Rig_Medium — MovementBasic

**File:** `Rig_Medium_MovementBasic.glb` — **shipped** to `public/models/animations/`.

| Clip | Explanation |
| --- | --- |
| `Walking_A` | Standard forward walk — alternate gait (not default). |
| `Walking_B` | Peak **default walk** (main hero + squad). |
| `Walking_C` | Third walk variant — casual / different stride length. |
| `Running_A` | Standard run — alternate (not default). |
| `Running_B` | Peak **default run / sprint profile** (kit has **no `Running_C`**). |
| `Jump_Start` | Takeoff coil + rise — plant, then hop. |
| `Jump_Idle` | In-air loop — hold while airborne. |
| `Jump_Land` | Landing recovery — play on touchdown before loco. |
| `Jump_Full_Short` | Combined short hop — one-shot jump for small obstacles. |
| `Jump_Full_Long` | Combined long jump — one-shot for gaps / dramatic leaps. |
| `T-Pose` | Bind pose — rigging only. |

---

## Rig_Medium — MovementAdvanced

**File:** `Rig_Medium_MovementAdvanced.glb` — **shipped** (Phase A dash / strafe / stealth).

| Clip | Explanation |
| --- | --- |
| `Dodge_Forward` | Combat roll / dash forward — main-hero dash when moving ahead. Clip **0.40 s**; play at ~real speed for the full plant → burst → recover verb. |
| `Dodge_Backward` | Roll backward — retreat evade. |
| `Dodge_Left` | Sidestep roll left — strafe evade. |
| `Dodge_Right` | Sidestep roll right — strafe evade. |
| `Walking_Backwards` | Reverse walk — aim or retreat while facing camera/ enemy. |
| `Running_Strafe_Left` | Run sideways left — strafe combat locomotion. |
| `Running_Strafe_Right` | Run sideways right — strafe combat locomotion. |
| `Running_HoldingBow` | Run with bow raised — squad archer combat run; used in game. |
| `Running_HoldingRifle` | Run with two-hand gun posture — shooter pursuit. |
| `Sneaking` | Low, quiet walk — stealth approach. |
| `Crouching` | Crouch idle or slow crouch move — cover / stealth hold. |
| `Crawling` | Prone crawl — vents, under obstacles. |
| `T-Pose` | Bind pose. |

---

## Rig_Medium — General

**File:** `Rig_Medium_General.glb` — **shipped**.

| Clip | Explanation |
| --- | --- |
| `Idle_A` | Primary relaxed idle — subtle weight shift. |
| `Idle_B` | Secondary idle — alternate mood or NPC variety. |
| `Hit_A` | Light hit reaction — default combat flinch in game. |
| `Hit_B` | Stronger hit reaction — heavy strike or stagger. |
| `Death_A` | Primary death collapse — default KO in game. |
| `Death_B` | Alternate death — variety or execution finish. |
| `Death_A_Pose` | Static end pose for Death_A — corpse / revive staging. |
| `Death_B_Pose` | Static end pose for Death_B — corpse variant. |
| `Interact` | Generic use / touch object — doors, levers, horse care. |
| `PickUp` | Bend and lift from ground — loot, quest items. |
| `Throw` | Toss object forward — grenades, spears, distractions. |
| `Use_Item` | Consume or activate held item — potion, scroll, food. |
| `Spawn_Ground` | Rise from ground — enemy spawn, respawn flair. |
| `Spawn_Air` | Drop-in from above — air spawn, paratroop intro. |
| `T-Pose` | Bind pose. |

---

## Rig_Medium — Simulation

**File:** `Rig_Medium_Simulation.glb` — **shipped**.

| Clip | Explanation |
| --- | --- |
| `Cheering` | Arms-up celebration — victory, morale bark. |
| `Waving` | Greet or signal ally — hub NPC, emote. |
| `Push_Ups` | Exercise loop — training yard, humor emote. |
| `Sit_Ups` | Ab workout loop — camp activity. |
| `Lie_Down` | Transition to lying — rest, sleep start. |
| `Lie_Idle` | On-ground idle — wounded, sleeping, sunbathing. |
| `Lie_StandUp` | Get up from prone — end downed state. |
| `Sit_Chair_Down` | Sit into chair — bench approach. |
| `Sit_Chair_Idle` | Seated chair loop — hub bench in game. |
| `Sit_Chair_StandUp` | Stand from chair — leave bench POI. |
| `Sit_Floor_Down` | Sit on ground — campfire, storytelling. |
| `Sit_Floor_Idle` | Ground sit loop — camp, prisoner, picnic. |
| `Sit_Floor_StandUp` | Rise from ground sit — return to standing. |
| `T-Pose` | Bind pose. |

---

## Rig_Medium — CombatMelee

**File:** `Rig_Medium_CombatMelee.glb` — **shipped**.

| Clip | Explanation |
| --- | --- |
| `Melee_1H_Attack_Chop` | Overhead 1H chop — 1H hero/ally pool + shield-guard hostile tell; used in game. |
| `Melee_1H_Attack_Slice_Horizontal` | Side 1H slash — 1H hero/ally pool; used in game. |
| `Melee_1H_Attack_Slice_Diagonal` | Diagonal 1H slash — 1H hero/ally pool; used in game. |
| `Melee_1H_Attack_Stab` | Forward thrust — 1H hero/ally pool; used in game. |
| `Melee_1H_Attack_Jump_Chop` | Leap then landing chop — 1H hero/ally pool. Played in-place on the grounded melee plant: mesh hops, capsule stays down. Strike is the chop after the feet land. |
| `Melee_2H_Idle` | Combat ready with two-hand weapon — guard stance loop. |
| `Melee_2H_Attack_Chop` | Two-hand vertical chop — 2H hero pool; used in game. |
| `Melee_2H_Attack_Slice` | Two-hand horizontal sweep — 2H hero pool; used in game. |
| `Melee_2H_Attack_Stab` | Two-hand thrust — 2H hero pool + brute tell; used in game. |
| `Melee_2H_Attack_Spin` | Long two-hand spin (~2.40 s) — 2H hero pool; used in game. Coil is 390 ms so playback stays ≤ 3×. |
| `Melee_2H_Attack_Spinning` | Short spinning attack — 2H hero pool; used in game. |
| `Melee_Dualwield_Attack_Chop` | Dual weapons downward strike — light raider string follow-up; used in game. |
| `Melee_Dualwield_Attack_Slice` | Dual slash across body — light raider string opener; used in game. |
| `Melee_Dualwield_Attack_Stab` | Dual thrust or main-hand stab — light raider string finisher; used in game. |
| `Melee_Unarmed_Idle` | Fists-up idle — brawler stance. |
| `Melee_Unarmed_Attack_Punch_A` | Straight punch — 1H hero/ally pool; used in game. **No `Punch_B`** in kit 1.1. |
| `Melee_Unarmed_Attack_Kick` | Right-foot front kick (~0.93 s) — **only** Rig_Medium kick clip. 1H hero/ally pool; used in game. **No `Kick_B` / roundhouse / left-foot kick** on Medium. |
| `Melee_Block` | Short block pose — tap block input. |
| `Melee_Blocking` | Sustained block hold — hold guard against stream of hits. |
| `Melee_Block_Attack` | Bash from block — shield punch / riposte opener. |
| `Melee_Block_Hit` | Block impact reaction — chip damage while guarding. |
| `T-Pose` | Bind pose. |

---

## Rig_Medium — CombatRanged

**File:** `Rig_Medium_CombatRanged.glb` — **shipped** for squad archer/mage. Hero Phase B still later. See [ally-animation-matrix.md](./ally-animation-matrix.md).

| Clip | Explanation |
| --- | --- |
| `Ranged_1H_Aiming` | One-hand gun aim idle — unused (no muskets). |
| `Ranged_1H_Shooting` | Fire loop — unused. |
| `Ranged_1H_Shoot` | Single one-hand shot — unused. |
| `Ranged_1H_Reload` | Pistol / single-hand reload — unused. |
| `Ranged_2H_Aiming` | Rifle aim idle — unused. |
| `Ranged_2H_Shooting` | Automatic or repeat rifle fire loop — unused. |
| `Ranged_2H_Shoot` | Single rifle shot — unused. |
| `Ranged_2H_Reload` | Two-hand reload — unused. |
| `Ranged_Bow_Idle` | Bow relaxed hold — unused; archer loco uses `Running_HoldingBow`. |
| `Ranged_Bow_Aiming_Idle` | Drawn aim loop — unused. |
| `Ranged_Bow_Draw` | Pull string to aim — squad archer windup; used in game. |
| `Ranged_Bow_Draw_Up` | High-angle draw — archer lob windup; used in game. |
| `Ranged_Bow_Release` | Loosen arrow — archer fire; used in game. |
| `Ranged_Bow_Release_Up` | Release high shot — archer lob; used in game. |
| `Ranged_Magic_Raise` | Lift staff — mage windup; used in game. |
| `Ranged_Magic_Spellcasting` | Short cast — mage windup; used in game. |
| `Ranged_Magic_Spellcasting_Long` | Long channel — mage windup; used in game. |
| `Ranged_Magic_Shoot` | Spell release — mage fire; used in game. |
| `Ranged_Magic_Summon` | Summoning gesture — unused. |
| `T-Pose` | Bind pose. |

---

## Rig_Medium — Tools

**File:** `Rig_Medium_Tools.glb` — **shipped**.

| Clip | Explanation |
| --- | --- |
| `Hammer` | Single hammer strike — one-hit smith beat. |
| `Hammering` | Repeated hammering loop — blacksmith in game. |
| `Pickaxe` | Single pick swing — mining strike. |
| `Pickaxing` | Mining loop — ore node, rock harvest. |
| `Chop` | Single axe chop on tree — lumber start. |
| `Chopping` | Tree-felling loop — woodcutting POI. |
| `Dig` | One shovel scoop — grave / treasure dig. |
| `Digging` | Continuous digging — farming or archaeology. |
| `Saw` | One saw stroke — carpentry hit. |
| `Sawing` | Sawing loop — construction ambient. |
| `Lockpick` | Single pick attempt — chest / door tick. |
| `Lockpicking` | Sustained lock work — skill check loop. |
| `Fishing_Idle` | Rod idle at water — wait for bite. |
| `Fishing_Cast` | Throw line — start fishing session. |
| `Fishing_Bite` | React to nibble — small jerk on rod. |
| `Fishing_Tug` | Hook set — player pulls when fish bites. |
| `Fishing_Struggling` | Fight fish on line — reel minigame loop. |
| `Fishing_Reeling` | Steady reel-in — bring catch closer. |
| `Fishing_Catch` | Land fish — success flourish. |
| `Holding_A` | Generic carry pose A — crate / sack variant. |
| `Holding_B` | Generic carry pose B — alternate grip. |
| `Holding_C` | Generic carry pose C — two-hand hold overhead. |
| `Work_A` | Ambient labor gesture A — yard work, no specific tool. |
| `Work_B` | Ambient labor gesture B — second variant. |
| `Work_C` | Ambient labor gesture C — third variant. |
| `Working_A` | Sustained work loop A — background chore. |
| `Working_B` | Sustained work loop B — market stall fiddling. |
| `Working_C` | Sustained work loop C — farm / camp task. |
| `T-Pose` | Bind pose. |

---

## Rig_Medium — Special

**File:** `Rig_Medium_Special.glb` — **refs only** (skeleton comedy / undead set).

| Clip | Explanation |
| --- | --- |
| `Skeletons_Idle` | Undead sway idle — skeleton enemy loop. |
| `Skeletons_Walking` | Shambling walk — slow undead patrol. |
| `Skeletons_Taunt` | Short spooky taunt — aggro telegraph. |
| `Skeletons_Taunt_Longer` | Extended taunt — boss intro flavor. |
| `Skeletons_Spawn_Ground` | Climb out of grave — spawn from floor. |
| `Skeletons_Awaken_Standing` | Wake from standing sleep — statue comes alive. |
| `Skeletons_Awaken_Floor` | Wake from pile of bones on ground — quick rise. |
| `Skeletons_Awaken_Floor_Long` | Slow dramatic floor rise — horror beat. |
| `Skeletons_Death` | Skeleton collapse — undead killed. |
| `Skeletons_Death_Pose` | Crumpled skeleton rest pose — lootable corpse. |
| `Skeletons_Death_Resurrect` | Bones reassemble — necromancer revive. |
| `Skeletons_Inactive_Standing_Pose` | Inert standing bones — prop before awaken. |
| `Skeletons_Inactive_Floor_Pose` | Bone pile on ground — dormant hazard. |
| `EXPERIMENTAL_Medium_Transform` | Stylized body morph — avoid in shipping until vetted. |
| `T-Pose` | Bind pose. |

---

## Rig_Large — summary

Bulky mannequin rig with **fewer, differently named** clips. Path: `Animations/gltf/Rig_Large/`. **Not used** by Peak Game Adventurers.

| Bundle | Clips (excluding `T-Pose`) | Notes |
| --- | --- | --- |
| **MovementBasic** | `Walking_A`, `Running_A` | No jump suite on Large in this kit. |
| **MovementAdvanced** | `Dodge_Forward`, `Dodge_Backwards`, `Dodge_Left`, `Dodge_Right` | Note spelling: `Dodge_Backwards` vs Medium `Dodge_Backward`. |
| **General** | `Idle_A`, `Idle_B`, `Hit_A`, `Death_A`, `Death_A_Pose` | No interact / pickup on Large. |
| **Simulation** | `Flexing` | Show-off emote for heavy NPC. |
| **CombatMelee** | `Melee_1H_Slash`, `Melee_1H_Stab`, `Melee_2H_Idle`, `Melee_2H_Attack`, `Melee_2H_Slam`, `Melee_Dualwield_Slash`, `Melee_Dualwield_SlashCombo`, `Melee_Unarmed_Idle`, `Melee_Unarmed_Kick`, `Melee_Unarmed_Punch`, `Melee_Unarmed_Smash`, `Melee_Block*` | Names differ from Medium — do not assume 1:1 mapping. Large `Melee_Unarmed_Kick` (~1.70 s) **must not** play on Adventurer Medium: hips rest ≈ 0.86 m vs Medium ≈ 0.31 m, so the mesh floats. Peak stays on Rig_Medium. |
| **Special** | `EXPERIMENTAL_Large_Transform` | Experimental only. |

---

## Preview video — chapter labels vs clips

The itch preview (`refs/inspiration/play/…`) advertises categories, not every clip name. Rough mapping for search:

| Video label | Where to look in this doc |
| --- | --- |
| Running / Walking | MovementBasic |
| Jumping / Dodging | MovementBasic + MovementAdvanced |
| Sneaking / Crouching / Crawling | MovementAdvanced |
| Sitting / Lying / Cheering | Simulation |
| Flexing / Waving / Spawning | Simulation (`Flexing` on Rig_Large only) + General spawn clips |
| Idling / Getting hit / Dying | General |
| Interacting / Picking up / Throwing | General |
| Combat / Unarmed / 1H / 2H / Dual / Block | CombatMelee |
| Aiming / Shooting / Reloading / Bow | CombatRanged |
| Tools / Fishing / Magic / Skeletons | **Not titled in video** — Tools, CombatRanged, Special sections above |

---

## Agent checklist — adding a new clip

1. Confirm clip exists on **`Rig_Medium`** and matches Adventurer skeleton (test in browser).
2. If bundle not in `public/models/animations/`, copy GLB from refs and add `asset-manifest.json` row.
3. Extend `CharacterClips` + `loadCharacterClips` (and `OneShotName` / `ActivityAnimName` if needed).
4. Prefer **`playFull`** for committed body moves (jump, dodge, main-hero melee, hostile strings); **`playUpper`** only when legs must keep locomotion (moving ally fight).
5. Walk/run/strafe loco: **locomotion sequence lock** — finish the outgoing stride or phase-sync crossfade before the next gait; ramp speed; no restart at **t = 0** every steering tick ([animation-principles.md](./animation-principles.md)).
6. Main-hero defaults live in [main-hero-animation-matrix.md](./main-hero-animation-matrix.md); ally verbs in [ally-animation-matrix.md](./ally-animation-matrix.md) — update those when changing locked verbs.
7. Direct the verb with [animation-principles.md](./animation-principles.md) (speed curve, anticipation, follow-through, sound) before adding VFX.
8. Update this catalog if you add clips agents should discover by name.

---

*Inventory verified from kit GLBs under `refs/assets/animations/KayKit_Character_Animations_1.1/` (Dec 2026).*