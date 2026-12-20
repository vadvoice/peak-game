# Combo and melee animation — production prompt

> **Status:** Shipped 2026-12-20. Hero 1H F / LMB plays `CONFIG.combat.meleeCycle.lightChain`. Authored `combo_*` clips are still optional later work.  
> **Art lock:** [art-direction-brief.md](./art-direction-brief.md) — squat heroic silhouettes, readable at the high follow cam.  
> **Clip catalogs:** [kaykit-character-animations.md](./kaykit-character-animations.md) · [main-hero-animation-matrix.md](./main-hero-animation-matrix.md) · [ally-animation-matrix.md](./ally-animation-matrix.md) · [hostile-archetype-matrix.md](./hostile-archetype-matrix.md).  
> **Quality lock:** [animation-principles.md](./animation-principles.md). Juice: [§1.6](../game-design-and-tech.md#16-action-juice-patterns). Numbers: `CONFIG.combat.meleeCycle` in `packages/game-config/src/config.ts`.  
> **Runtime:** `apps/game/src/player/melee.ts` · `apps/game/src/combat/strikeClock.ts` · `apps/game/src/units/allyMelee.ts` · `apps/game/src/units/characterAnimator.ts`.  
> **Motion refs (local, gitignored):** `refs/inspiration/play/fight_tips.mp4` · `refs/inspiration/play/sword-combo-ref/` · optional `~/Downloads/Sword fight combo animation.mp4`. Encode conclusions here; do not import the reels into `apps/game/`.

This file is the paste-ready production brief for melee and combo animation work. Locked clip names stay in the matrices. Tunables stay in `@peak/game-config`. Playback rules stay in the principles doc.

---

## 1. Goals

Direct the existing KayKit strikes so each F / LMB reads as a committed verb from the high follow cam: plant, readable coil, fast apex, recover. Hero 1H variety is a fixed four-beat chain. Slash ribbons stay off.

Hetman stays melee. Hero bow / gun / magic stay Phase B. No muskets. Dual-wield clips stay on the light-raider hostile tell.

---

## 2. Shipped hero 1H light chain

Default sword / bronze saber / light bronze. Order is fixed. Idle **1 s** (`meleeCycle.resetSec`) resets to beat 1. Buffer **220 ms**. Links 1–3 recover-cancel **140 ms** before recover ends when the next press is buffered. Finisher recover does not cancel.

`CONFIG.combat.meleeCycle.lightChain`

| Beat | Id | KayKit clip | Role |
| --- | --- | --- | --- |
| 1 opener | `sliceH` | `Melee_1H_Attack_Slice_Horizontal` | Wide 1H slash. |
| 2 spin | `spinning2h` | `Melee_2H_Attack_Spinning` | 360° hip yaw. KayKit Medium has no 1H spin. |
| 3 jump | `jumpChop` | `Melee_1H_Attack_Jump_Chop` | Mesh hops; capsule stays grounded. |
| 4 finisher | `stab1h` | `Melee_1H_Attack_Stab` | Planted thrust. Longest recover. |

`Jump_Chop` plays `playFull` on the grounded plant. The clip hops hips ~0.67 m / feet ~0.87 m, then chops on the land. Windup **260 ms** lands `clipStrikeAt` **0.733** (`clipTimeScale` **2.819**). The capsule does not take jump velocity.

Kick / punch / chop / diagonal stay on hired-Rogue `oneHandSteps`. Starting fighters use `fighterMeleeSteps`. There is no hire class picker.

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

1. Ease WASD speed to 0 over `meleeCycle.plantMs` **80**.
2. `playFull` the KayKit clip from `t=0` through `clipRecoverAt`.
3. On the active window, ease-out `stepDistanceM` along facing (`stepEaseK` **1.8**). The step must stay inside `saberRange` **2.2 m**.
4. Hold yaw for the verb. Shared clock: `createStrikeClock` — windup → active cone sweep → recover. `claimHit` once per target.

`clipTimeScale` lands `clipStrikeAt` at the end of `windupMs`:

```text
clipTimeScale = clipStrikeAt / (windupMs / 1000)
```

`packages/game-config/src/validate.ts` checks that identity (tolerance **0.02 s**). Also locked: `windupMs` **200–450**, `clipTimeScale` ≤ **3**, pool length ≥ 2, `lightChain` order `sliceH → spinning2h → jumpChop → stab1h`.

Gameplay windows own mash. Windup / active must finish before the next hit. One buffered press (`bufferMs` **220**) may start the next 1H link after recover, or **140 ms** early on links 1–3. Finisher recover does not cancel.

Hero `playFull` today: opener / 2H `fadeIn` **0.06 s**, chain links **0.04 s**, `endAt` = `clipRecoverAt`, release fade **0.12 s**. Hitstop passes `dt = 0` so the mixer holds pose.

---

## 4. No slash mesh

Fight swings draw no yellow or tan slash ribbon and no gold ground sector. Hit juice and whoosh / impact SFX stay (§1.6). Hostile wind-up telegraph and blade glint stay. Allies and hostiles keep their own tells.

Do not reintroduce a trail, sector, or mask slash to “sell” the chain. The body and weapon arc must read on their own.

---

## 5. Melee cycle rules

| Rule | Live value |
| --- | --- |
| Input | F / LMB |
| Hero 1H pick | Fixed `lightChain` order |
| Hero 2H / allies | Random pool index; skip last (`nextMeleePoolIndex`) |
| Reset | **1 s** idle resets the 1H chain and the 2H last-clip lock |
| Buffer | **220 ms**, one press |
| Recover-cancel | Hero 1H links 1–3, **140 ms** |
| Plant | Hero **80 ms**. Ally **90 ms** when speed ≤ `allyPlantSpeed` **0.55 m/s** |
| Phase lock | Full windup + active; mash cannot overlap |
| Damage | `saberDamage` **28** × step `damageScale` × weapon scale |
| Hit | Cone `saberConeDot` **0.25**, range **2.2 m**, `meleeMaxDy` **1.4 m** |
| Horn | `hornMeleeMult` **1.2** scales duration / clip rate |

There is no short global `saberCooldown`. The animation lock is the gate.

---

## 6. Hero vs allies vs hostiles

| Actor | Pool | Playback |
| --- | --- | --- |
| **Hetman 1H** | `lightChain` | Always plants and `playFull`. Capsule committed. |
| **Hetman 2H** | `twoHandSteps` | Same plant. Random, skip last. |
| **Starting fighter** | `fighterMeleeSteps` | Moving fight `playUpper`. Nearly stopped in range: plant `allyPlantMs`, then `playFull` from `t=0`. Hold opener: `Melee_Block_Attack`. Hold brace: `Melee_Blocking`. |
| **Hired Rogue** | Full 1H pool | Same plant rule. `jumpChop` always `playFull` so the leap reads. |
| **Archer / mage** | CombatRanged, point-blank `punch` | Hold / settled `playFull`; moving `playUpper`. Range ~8 m / ~7 m. |
| **Hostiles** | Archetype tell (`chop` / `stab2h` / `dualSlice`) | Still `playUpper`. Longer `enemy.windupMs` + telegraph. |

Combat on the squad fires only on Follow / Hold / Charge. Ally loco stays body-relative. Do not copy hero WASD onto allies.

---

## 7. Later authored clips (not shipped)

Use this section only when replacing a chain beat with a new Rig_Medium clip. KayKit 1.1 already ships the four live verbs. New clips are for a beat the kit cannot read (true 1H pirouette). Mixamo is an optional supplement, not CC0 — see [asset-sourcing.md](./asset-sourcing.md). Retarget to Rig_Medium Adventurer naming.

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
The shipped hero 1H strike is a fixed KayKit chain: Slice_Horizontal → 2H Spinning → Jump_Chop → 1H Stab. Each swing plants, plays playFull from t=0, and recovers on clipRecoverAt. Do not replace that chain unless the task names the beat to swap.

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
Photoreal mocap mush, linear constant-speed swings, T-pose pops, foot slide, dual swords on the hero, muskets, ink outlines, anime thin proportions, cold blue preview light, slash ribbon VFX as a substitute for the body arc.
```

### Short prompt (one-shot tools)

```text
Stylized squat heroic 3D character, one curved saber, high third-person camera. KayKit-like readable melee: short coil, crisp strike, recover. Clips in place, no ground-plane root motion, LoopOnce. Optional later swap: true 1H pirouette. Warm lighting. Not dual-wield, not realistic mocap, no slash ribbon.
```

### Timing sheet (fill only for new clips)

Live chain times already sit in `CONFIG.combat.meleeCycle.lightChain`. Copy a row only when measuring a new clip in Blender.

| clip | clipStrikeAt (s) | clipRecoverAt (s) | windupMs | activeMs | recoverMs | stepDistanceM | damageScale | clipTimeScale |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| (new) | | | | | | | | |

---

## 8. Playback prompt (engine)

```text
When wiring or retiming hero melee on characterAnimator:

- playFull from t=0 through clipRecoverAt. Do not start mid-clip.
- clipTimeScale from meleeCycle so clipStrikeAt lands at the end of windupMs.
- Plant 80 ms at commit. Step only on the active window with stepEaseK 1.8.
- Whoosh on the swing; impact juice on hit. No slash ribbon or ground sector.
- jumpChop: mesh hop, capsule grounded, strike on the landing chop.
- Buffer one F / LMB for bufferMs 220. 1H links 1–3 may recover-cancel 140 ms.
- Hitstop dt=0 holds the pose; resume without restarting the clip at frame 0.
- Do not retarget ally or hostile pools onto the hero 1H chain.
```

---

## 9. Implementation prompt (coding task)

```text
Project: peak-game / Volya — apps/game, packages/game-config.

Task: Melee / combo animation work that keeps the 2026-12-20 shipped hero 1H lightChain unless the task names a GDD change.

Read:
- docs/art/combo-animation-production-prompt.md
- docs/art/main-hero-animation-matrix.md
- docs/art/ally-animation-matrix.md
- docs/art/animation-principles.md
- docs/game-design-and-tech.md §1.6

Keep:
1. Hero 1H lightChain sliceH → spinning2h → jumpChop → stab1h; 2H twoHandSteps random; resetSec 1.
2. plantMs 80; playFull from t=0 through clipRecoverAt; strikeClock windup / active / recover.
3. jumpChop mesh hop on the grounded plant.
4. No slash ribbon or ground sector.
5. Allies: fighterMeleeSteps vs hired 1H pool; plant when nearly stopped; moving playUpper.
6. Hostiles still playUpper.
7. recoverCancelMs 140 on 1H links 1–3 only.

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
- [ ] Mash cannot overlap windup / active. One buffered press may open the next 1H link after recover, or 140 ms early on links 1–3.
- [ ] Four 1H taps play sliceH, spinning2h, jumpChop, stab1h in that order. The spin beat shows a full-body turn.
- [ ] 2H axe pool still shows stab, spinning, chop, slice, and spin. `spin2h` stays readable without strobing (`clipTimeScale` ≤ 3).
- [ ] Jump chop hops the mesh; the capsule stays down; the hit is the landing chop.
- [ ] No slash ribbon or gold ground sector. Whoosh and impact still fire. A silent swing is a fail.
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
| `hero-combo-clips` | `apps/game/public/models/animations/...` | Optional later 1H spin / finisher | (fill) | Rig_Medium; in-place; swap into `lightChain` after matrix lock |
