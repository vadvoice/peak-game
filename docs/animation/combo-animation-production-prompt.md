# Combo and melee animation — production prompt

> **Superseded (2026-12-27):** the hero 1H combo graph was removed. Sword strings run on `COMBO_MOVES` (`player/CombatAnimator.ts`). This brief stays as a clip-set reference only; the runtime paths below no longer exist.

> **Status:** Superseded. The 2026-12-20 graph it describes is gone; the live rules are in [main-hero matrix](./main-hero-animation-matrix.md). Authored `combo_*` clips are still optional later work.  
> **Art lock:** [art-direction-brief.md](../art/art-direction-brief.md) — squat heroic silhouettes, readable at the high follow cam.  
> **Clip catalogs:** [kaykit-character-animations.md](./kaykit-character-animations.md) · [main-hero-animation-matrix.md](./main-hero-animation-matrix.md) · [ally-animation-matrix.md](./ally-animation-matrix.md) · [hostile-archetype-matrix.md](../systems/hostile-archetype-matrix.md).  
> **Quality lock:** [animation-principles.md](./animation-principles.md). Juice: [§1.6](../design/feel.md#16-action-juice-patterns). Numbers: `CONFIG.combat.meleeCycle` in `packages/game-config/src/config.ts`.  
> **Runtime:** `apps/game/src/player/melee.ts` · `apps/game/src/player/comboAnimator.ts` · `apps/game/src/feel/bladeSmear.ts` · `apps/game/src/combat/strikeClock.ts` · `apps/game/src/units/allyMelee.ts` · `apps/game/src/units/characterAnimator.ts`.  
> **Motion refs (local, gitignored):** `refs/inspiration/play/fight_tips.mp4` · `refs/inspiration/play/sword-combo-ref/` · optional `~/Downloads/Sword fight combo animation.mp4`. Encode conclusions here; do not import the reels into `apps/game/`.

This file is the paste-ready production brief for melee and combo animation work. Locked clip names stay in the matrices. Tunables stay in `@peak/game-config`. Playback rules stay in the principles doc.

---

## 1. Goals

Direct the existing KayKit strikes so each F / LMB reads as a committed verb from the high follow cam: plant, readable coil, fast apex, recover. Hero 1H is a spine-first combo graph: each chain step is a damage beat plus an edge-specific link, stick flavors travel and transition, and a visual stab settle follows the finisher. Hero strike window draws a blade-tip smear only; no gold ground sector.

Hetman stays melee. Hero bow / gun / magic stay Phase B. No muskets. Dual-wield clips stay on the light-raider hostile tell.

---

## 2. Shipped hero 1H combo graph

Default sword / bronze saber / light bronze. No-stick mash always follows the default spine named by `lightChain`. Stick does not pick the opener. Idle **1 s** (`meleeCycle.resetSec`) or settle resets to the opener. Buffer **220 ms** opens at combo progress **0.35**. After active ends, a buffered press enters a **140–200 ms** edge link immediately, then the next coil. Chain `crossFadeFull` **0.10 s**. Finisher does not chain. After jump-chop recover, `playSettle('stab1h')` is visual only. String cap **4** damage beats.

`CONFIG.combat.meleeCycle.lightChain` (default no-stick spine)

| Beat | Id | KayKit clip | Role |
| --- | --- | --- | --- |
| 1 opener | `sliceH` | `Melee_1H_Attack_Slice_Horizontal` | Wide 1H slash. |
| link | — | melee carry, truncated `Dodge_*`, or block | Per from→to+stick edge. Shuffle only. No damage, no smear. |
| 2 spin | `spinning2h` | `Melee_2H_Attack_Spinning` | 360° hip yaw. KayKit Medium has no 1H spin. |
| link | — | truncated dodge / block | Into the jump chop. Spin tail is too short for a melee carry. |
| 3 finisher | `jumpChop` | `Melee_1H_Attack_Jump_Chop` | Mesh hops; capsule stays grounded. |
| settle | `stab1h` | `Melee_1H_Attack_Stab` | Visual lunge after jump chop. No damage. |

Held stick at the buffered press (deadzone **0.35**, hold **80 ms**) flavors the edge link, shuffle, and upcoming beat travel. It does not replace the spine with a direction clip. Rare inserts, max one per string: left after `sliceH` or `spinning2h` plays `sliceD` then rejoins; forward after `spinning2h` plays `kick` once then rejoins `jumpChop`. Envelope-timed rows live on `hero1hSteps`.

`Jump_Chop` plays combo `playBeat` on the grounded plant. The clip hops hips ~0.67 m / feet ~0.87 m, then chops on the land. Combo envelope lands `clipStrikeAt` **0.733** (windup **403 ms**). The capsule does not take jump velocity.

Punch stays on hired-Rogue `oneHandSteps`. Starting fighters use `fighterMeleeSteps`. There is no hire class picker.

### 2H — bronze axe

Hero 2H still picks a random clip from `twoHandSteps`. The same clip does not play twice in a row. Idle **1 s** clears the last-clip lock. Recover-cancel does not apply.

| Id | KayKit clip | Role |
| --- | --- | --- |
| `stab2h` | `Melee_2H_Attack_Stab` | Hero axe pool + two-hand brute tell. |
| `spinning2h` | `Melee_2H_Attack_Spinning` | Short spin. |
| `chop2h` | `Melee_2H_Attack_Chop` | Vertical chop. |
| `slice2h` | `Melee_2H_Attack_Slice` | Horizontal sweep. |
| `spin2h` | `Melee_2H_Attack_Spin` | Long spin. Coil **390 ms** so `clipTimeScale` stays ≤ 3. |

---

## 3. Hero plant and strike clock

Every hero swing is a committed verb:

1. Ease WASD speed to 0 over `meleeCycle.plantMs` **80** on the opener from idle. Chain / link commits do not re-plant.
2. Hero 1H `combo.playBeat` from `t=0` through `clipRecoverAt`. Links use `combo.playLink` (truncated `Dodge_*`, timeScale ~1). 2H still `playFull`.
3. On the active window, ease-out facing × `stepDistanceM` plus right × `stepLateralM` (`stepEaseK` **1.8**). Clamp so the step stays inside `saberRange` **2.2 m**. Links shuffle **0.36 m**.
4. Hold yaw on the damage beat. A link keeps its line (no aim-assist). Shared clock: `createStrikeClock` — windup → active cone sweep → recover. `claimHit` once per target. The director owns the link idle gap; allies keep the shared clock.

Pool / 2H `clipTimeScale` lands `clipStrikeAt` at the end of `windupMs`. Hero `hero1hSteps` uses the combo envelope; `validate.ts` checks the envelope lands `clipStrikeAt` at `windupMs` (tolerance **0.02 s**). Also locked: `windupMs` **200–450**, `clipTimeScale` ≤ **3**, pool length ≥ 2, default spine `sliceH → spinning2h → jumpChop`.

Gameplay windows own mash. Windup / active must finish before the next hit. Progress is `action.time / clipRecoverAt`. Buffer opens at **0.35**. After active, a buffered press enters the link. Finisher does not chain. Loco / dash may interrupt recover after **0.65**. Prefer finishing a live link.

Hero 1H combo: opener `playFull` fade **0.06 s**, chain / link `crossFadeFull` **0.10 s**, damage `endAt` = `clipRecoverAt`. Mixer freeze on connect **40 ms** / finisher **65 ms**. Juice hitstop still holds the mixer with `dt = 0`.

---

## 4. Hero strike smear

Hero strike window draws a warm blade-tip smear from grip/tip samples (`bladeSmear`). No gold ground sector. Hit juice and whoosh / impact SFX stay (§1.6). Hostile wind-up telegraph and blade glint stay. Allies and hostiles keep their own tells.

Do not add a gold ground sector. The smear is hero-only and lives only while `slashActive` / the hit window is open.

---

## 5. Melee cycle rules

| Rule | Live value |
| --- | --- |
| Input | F / LMB |
| Hero 1H pick | Spine-first graph: no-stick advances `defaultSpine`; stick flavors the edge link |
| Hero 2H / allies | Random pool index; skip last (`nextMeleePoolIndex`) |
| Reset | **1 s** idle or settle resets the 1H graph and the 2H last-clip lock |
| Buffer | **220 ms**, one press; 1H opens at progress **0.35**; stick sampled at that press after **80 ms** hold |
| Chain link | After active, buffered 1H enters a **140–200 ms** edge link; loco interrupt **0.65** |
| Plant | Hero opener **80 ms**. Chain / link do not re-plant. Ally **90 ms** when speed ≤ `allyPlantSpeed` **0.55 m/s** |
| Phase lock | Full windup + active; mash cannot overlap |
| Damage | `saberDamage` **28** × step `damageScale` × weapon scale |
| Hit | Cone `saberConeDot` **0.25**, range **2.2 m**, `meleeMaxDy` **1.4 m** |
| Horn | `hornMeleeMult` **1.2** scales duration / clip rate |

There is no short global `saberCooldown`. The animation lock is the gate.

---

## 6. Hero vs allies vs hostiles

| Actor | Pool | Playback |
| --- | --- | --- |
| **Hetman 1H** | `hero1hSteps` + `comboGraph` | Opener plants; damage `playBeat` from `t=0`; edge links `playLink`. Capsule committed. |
| **Hetman 2H** | `twoHandSteps` | Same plant. Random, skip last. |
| **Starting fighter** | `fighterMeleeSteps` | Moving fight `playUpper`. Nearly stopped in range: plant `allyPlantMs`, then `playFull` from `t=0`. Hold opener: `Melee_Block_Attack`. Hold brace: `Melee_Blocking`. |
| **Hired Rogue** | Full 1H pool | Same plant rule. `jumpChop` always `playFull` so the leap reads. |
| **Archer / mage** | CombatRanged, point-blank `punch` | Hold / settled `playFull`; moving `playUpper`. Range ~8 m / ~7 m. |
| **Hostiles** | Archetype tell (`chop` / `stab2h` / `dualSlice`) | Still `playUpper`. Longer `enemy.windupMs` + telegraph. |

Combat on the squad fires only on Follow / Hold / Charge. Ally loco stays body-relative. Do not copy hero WASD onto allies.

---

## 7. Later authored clips (not shipped)

Use this section only when replacing a chain beat with a new Rig_Medium clip. KayKit 1.1 already ships the three live damage verbs plus the stab settle. New clips are for a beat the kit cannot read (true 1H pirouette). Mixamo is an optional supplement, not CC0 — see [asset-sourcing.md](../art/asset-sourcing.md). Retarget to Rig_Medium Adventurer naming.

### Constraints any new clip must meet

- In place on XZ. Rapier owns translation. Engine `stepDistanceM` owns the strike step.
- glTF 2.0 `.glb`, Rig_Medium, LoopOnce, named `AnimationClip`.
- Windup coil → active apex → recover settle. Engine trims recover with `clipRecoverAt`.
- Weapon stays on the hand bone. No floor penetration.
- `clipTimeScale` ≤ 3 and lands `clipStrikeAt` on `windupMs`.
- Jump beats reuse the `jumpChop` contract unless a separate design lock says otherwise: mesh hop, capsule grounded.
- Register rows in `docs/art/asset-manifest.json` and the hero matrix before wiring.

### Master prompt (animator / motion AI)

```text
You are authoring optional melee clips for Volya, a stylized third-person browser game (three.js).

LIVE BASELINE
The shipped hero 1H strike is a KayKit combo graph. No-stick mash: Slice_Horizontal → truncated dodge → 2H Spinning → truncated dodge → Jump_Chop, then visual-only 1H Stab settle. Damage beats play the combo envelope from t=0. Do not replace that graph unless the task names the beat to swap.

GOAL (later clips only)
If the task asks for a true 1H spin or authored finisher, deliver in-place Rig_Medium clips that read from a high follow cam. Snappy stylized timing: short coil, crisp apex, recover. One curved saber. Squat heroic body (~1.6 m).

STYLE
- Anticipation of a few frames before each committed strike.
- Fast ease into the apex; slower settle out of follow-through.
- Exaggerated weapon arc; readable silhouette from above-behind.
- Squash on land or heavy hit is mesh-only (visualRoot rest scale).
- Mark whoosh at active start and impact at active peak.

TECHNICAL
- No root translation on XZ.
- LoopOnce attack clips.
- Suggested gameplay windows after retiming: windup 200–280 ms (up to 450 if the clip is long), active ~90 ms, recover from clipRecoverAt.
- Jump beat: mesh hop only; capsule stays on the melee plant.

NEGATIVE
Photoreal mocap mush, linear constant-speed swings, T-pose pops, foot slide, dual swords on the hero, muskets, ink outlines, anime thin proportions, cold blue preview light, gold ground sector as a substitute for the body arc.
```

### Short prompt (one-shot tools)

```text
Stylized squat heroic 3D character, one curved saber, high third-person camera. KayKit-like readable melee: short coil, crisp strike, recover. Clips in place, no ground-plane root motion, LoopOnce. Optional later swap: true 1H pirouette. Warm lighting. Not dual-wield, not realistic mocap, no gold ground sector.
```

### Timing sheet (fill only for new clips)

Live hero 1H times already sit in `CONFIG.combat.meleeCycle.hero1hSteps`. Copy a row only when measuring a new clip in Blender.

| clip | clipStrikeAt (s) | clipRecoverAt (s) | windupMs | activeMs | recoverMs | stepDistanceM | damageScale | clipTimeScale |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| (new) | | | | | | | | |

---

## 8. Playback prompt (engine)

```text
When wiring or retiming hero melee on characterAnimator:

- Hero 1H combo.playBeat from t=0 through clipRecoverAt. Do not start damage mid-clip. Links may use startAt/endAt on Dodge_*.
- Combo envelope owns hero 1H damage timeScale; links play near 1.0. Pool / 2H clipTimeScale still lands clipStrikeAt at windupMs.
- Plant 80 ms on the opener. Chain / link do not re-plant. Active step is forward + lateral with stepEaseK 1.8.
- Whoosh on the swing; impact juice on hit. Hero smear on the strike window only; no gold ground sector. No camera shake on the link.
- jumpChop: mesh hop, capsule grounded, strike on the landing chop. Then playSettle stab1h.
- Buffer one F / LMB for bufferMs 220 after progress 0.35. After active, a buffered press enters the link.
- Hitstop dt=0 holds the pose; combo local hit-stop also freezes the attacker mixer. Resume without restarting the clip at frame 0.
- Persist torso/head springs across the link. Do not retarget ally or hostile pools onto the hero 1H graph.
```

---

## 9. Implementation prompt (coding task)

```text
Project: peak-game / Volya — apps/game, packages/game-config.

Task: Melee / combo animation work that keeps the 2026-12-20 shipped hero 1H combo graph unless the task names a GDD change.

Read:
- docs/animation/combo-animation-production-prompt.md
- docs/animation/main-hero-animation-matrix.md
- docs/animation/ally-animation-matrix.md
- docs/animation/animation-principles.md
- docs/design/feel.md §1.6

Keep:
1. Hero 1H no-stick spine sliceH → spinning2h → jumpChop with edge links, then stab1h settle; stick flavors links and travel; rare sliceD / kick inserts rejoin the spine; 2H twoHandSteps random; resetSec 1.
2. plantMs 80 on the opener; combo playBeat from t=0 through clipRecoverAt; playLink on the shuffle; strikeClock windup / active / recover.
3. jumpChop mesh hop on the grounded plant.
4. Hero smear on strike only; no gold ground sector.
5. Allies: fighterMeleeSteps vs hired 1H pool; plant when nearly stopped; moving playUpper.
6. Hostiles still playUpper.
7. 1H bufferOpenAt 0.35, link entry after active, locoCancelAt 0.65, chainFadeSec 0.10.

If and only if the task ships new combo clips:
- Extend MeleeCycleClip, loader, validate.ts allow-lists, matrices, and asset-manifest.json.
- Fill meleeCycle rows with measured clipStrikeAt / clipRecoverAt / clipTimeScale.

Acceptance: host playtest checklist in this file, localhost:3500, high follow cam.
Out of scope: custom Kozak mesh, dual-wield hero, hero Phase B ranged, slash VFX.
```

---

## 10. Host playtest acceptance

Play the hub→fort strip at `localhost:3500` with the default follow cam.

- [ ] Each F / LMB plants, shows a readable coil, a fast apex, and a recover. The capsule does not skate under the swing.
- [ ] Mash cannot overlap windup / active. Buffer opens at progress 0.35. After active, a buffered tap enters a short dodge link, then the next coil. No dead wait on recover 0.55.
- [ ] No-stick mash plays sliceH, link, spinning2h, link, jumpChop, then stab settle. The spin beat shows a full-body turn.
- [ ] Stick left / right / forward / back + next F / LMB after a beat changes the next damage verb and slides that way.
- [ ] 2H axe pool still shows stab, spinning, chop, slice, and spin. `spin2h` stays readable without strobing (`clipTimeScale` ≤ 3).
- [ ] Jump chop hops the mesh; the capsule stays down; the hit is the landing chop.
- [ ] Hero smear only on the strike window. No gold ground sector. Whoosh and impact still fire. A silent swing is a fail.
- [ ] Wait >1 s and the next 1H swing is the opener again.
- [ ] Starting fighters swing sword clips only. A hired Rogue can kick, punch, or jump chop.
- [ ] Ally moving fight keeps leg loco (`playUpper`). A nearly stopped ally in range plants and `playFull`.
- [ ] Hostile wind-up stays longer and brighter than the hero coil.
- [ ] Silhouettes read at default camera zoom. Reduced motion still completes the verb.

---

## 11. Agent checklist

1. Read this file, the hero matrix, the ally matrix, and [animation-principles.md](./animation-principles.md) before changing melee clips or windows.
2. Keep numbers in `packages/game-config/src/config.ts`. Recompute `clipTimeScale` when `clipStrikeAt` or `windupMs` changes.
3. Update the matrices when a locked clip changes. Update this file when the production brief or shipped chain changes.
4. Clips stay in-place. Squash only on `visualRoot` from captured rest scale ([ADR-003](../decisions/ADR-003-visual-scale-juice.md)).
5. Every new shipped visual needs an `asset-manifest.json` row.

---

## 12. Asset manifest row (template, later clips only)

KayKit CombatMelee is already shipped (`shipped-rig-medium-combat-melee`). Add a row only for new files.

| id | path | role | license | notes |
| --- | --- | --- | --- | --- |
| `hero-combo-clips` | `apps/game/public/models/animations/...` | Optional later 1H spin / finisher | (fill) | Rig_Medium; in-place; swap into `hero1hSteps` after matrix lock |
