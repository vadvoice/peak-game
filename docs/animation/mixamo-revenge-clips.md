# Mixamo revenge clips: research notes

Research for adopting three Mixamo clips in the revenge slice. Source files: `refs/assets/animations/maximo/` (gitignored payload). Measured with headless Blender 5.3.1 (FBX import, 30 fps, in-place).

Decisions and runtime work are not made here; this is the fact base. Plan and status: [spirit-of-revenge.md](../design/spirit-of-revenge.md).

## Status (runtime rework)

Wired. Hero: `BerserkTaunt` plays on summon at the `revenge.tauntTimeScale` rate and plays backwards on the upper body for the return (`revenge.revertSec`); `BerserkComboAttack` and `BerserkHorizontalAttack` ride the spirit's roll. Horizontal hips translation is removed at load (`units/clipMask.ts`). Spirit: `taunt` is the rise and hold; swings use `swingCombo` / `swingHorizontal` with contact frames from `spirit.json`. Each F press rolls one swing (`revengeSpirit.horizontalChance`). The procedural spine lean was removed while the taunt plays. Open decisions from §7 are answered: taunt time-scaled to fit the summon; foot lift accepted for now; swing rolled 50/50.

Spirit graph (2026-12-26): rise (taunt scrubbed by presence) -> idle (loop, `idle` clip) -> swing (`swingCombo` / `swingHorizontal`, one per hero move) -> idle when the hero move clears. Downed snaps to idle and hides. Each edge is in `feel/revengeSpiritGraph.ts` and wired in `feel/revengeSpirit.ts`. A second F during a live swing is dropped. The spirit follows the hero through its own spring, kicked by the launch impulse; it never drives the body. No masking on the spirit (swing lunges move the feet). Host playtest pending: pops at crossfades, idle read.

Known gap: no hero IK. Hero proportions differ from Mixamo (see §3 and the retarget caveat), so hand-to-chest error stays visible in close view. A foot plant on the hero is the follow-up. Host playtest pending.

## 1. The three clips

| Clip (file) | Frames | Length | Root motion | Use |
| --- | --- | --- | --- | --- |
| Standing Taunt Battlecry | 1–86 | 2.83 s | none (in place) | Hero transform into revenge |
| Standing Melee Combo Attack Ver. 2 | 1–127 | 4.20 s | none | Spirit attack, 50% per standard F |
| Standing Melee Attack Horizontal | 1–73 | 2.40 s | none | Spirit attack, 50% per standard F |

All three use one action each and the standard Mixamo 65-bone skeleton (`mixamorig:*`, fingers included, `HeadTop_End` and `*_End` tips included).

## 2. What the body does (measured)

Heights are metres above the floor, read from the Mixamo rig in cm (the file's units). Hips, head, and hands are world positions.

**Taunt (2.83 s).**
- Both hands rise from about hip-height area to about 1.1–1.15 m by ~0.47 s. Right and left rise nearly together, a bilateral "battlecry" raise.
- The hips and head rise slightly as the chest opens and the head goes up, then the pose holds roughly 0.5–1.9 s with the hands hovering around 0.85–0.95 m.
- The hands fall back and the pose resets over the last ~0.9 s.
- Feet stay on the floor (the lift is under 2 cm).
- **Implication:** the active part is ~0.5 s of raise plus ~1.4 s of hold. The taunt is longer than the current summon window (`COMBAT_TUNING.revenge.summonSec`). Playing it as-is means either trimming the clip or time-scaling it. The blood drop lands at the ritual's drop timing (`COMBAT_TUNING.revengeRitual`), which lines up with the hands reaching peak height if the clip starts at the ritual's start.

**Combo Attack Ver. 2 (4.20 s).**
- A multi-hit combo. The right hand reaches ~1.7 m at ~0.67 s, the left reaches ~1.8 m at ~2.33 s (overhead, both hands).
- The right foot lifts to ~0.30 m at ~2.33 s (a lunge), and the hips drop to ~0.75 m at ~2.67 s (the chop). Contact is the low point at ~2.67 s.
- Root motion zero: the lunge is visual only, so the body will show feet leaving the floor while the capsule does not move.

**Horizontal Attack (2.40 s).**
- The right hand sweeps across at ~1.0–1.3 m and reaches ~0.74 m from the hips. Contact is the peak of the horizontal arc at ~0.6–0.8 s.
- The right foot steps to ~0.17 m around 0.8–1.4 s, a small stance shift.
- Hips dip to ~0.80 m near 1.2 s.

## 3. Skeleton: spirit vs hero

| | Spirit (`revenge/spirit.glb`) | Hero (`Rig_Medium`, Barbarian body) |
| --- | --- | --- |
| Bone naming | `mixamorig:*` (Mixamo) | `hips`, `spine`, `chest`, `upperarm.l`, `hand.r`, `handslot.r` (UAL) |
| Bone count | 55 Mixamo joints + `headfront` (56 joints in total) | 23 |
| Spine segments | Spine, Spine1, Spine2 | spine, chest |
| Neck / shoulders | yes | no |
| Fingers | 3 segments per finger (no fourth) | none |
| Weapon socket | none | `handslot.r` (hand.r child) |
| Axes | Y-up in Mixamo convention | Z-up in Blender, metres |
| Height | scaled by `COMBAT_TUNING.revengeSpirit.heightMul` at runtime | ~1.49 m head top |

Mixamo clips assign rotations to `mixamorig:*` names. The **spirit** can take the clips directly: same names, same rig family. Missing fourth finger segments drop channels silently; no effect on the body.

The **hero** cannot take the clips directly: names differ and the hero has no spine2, neck, shoulders, or fingers.

**Hero bone map (proposed, not yet built):**

| Mixamo | Hero | Note |
| --- | --- | --- |
| Hips | hips | root channel, rotation only (no root motion in these clips) |
| Spine + Spine1 | spine | merge two Mixamo spine bones into one |
| Spine2 | chest | |
| Neck, Head | head | Neck rotation folded into head |
| Shoulder | (dropped) | hero has no shoulder bone |
| Arm / ForeArm / Hand | upperarm / lowerarm / hand | wrist: identity (Mixamo has no wrist) |
| UpLeg / Leg / Foot / ToeBase | upperleg / lowerleg / foot / toes | legs as-is |
| Hand fingers | dropped | no finger bones on hero |

Both rigs are T-posed at rest. Rest-pose orientations differ by axis convention, so retargeting needs a per-bone rest correction, not a copy of the raw quaternions.

## 4. Physics and positions

- **Capsule vs clip:** all three clips are in place. The character's capsule stays where physics puts it; motion is on the mesh only. A lunge (combo) raises the foot visually while the capsule stays down.
- **Feet:** the taunt keeps feet on the floor. The combo and horizontal clips lift a foot 0.17–0.30 m. Without IK, a stepping foot can float or sink on slopes. Strip slopes make this visible.
- **Spirit height:** the spirit floats at `heightMul`×human height with the feet at the hero's feet. Its clips are in place, so the floating body does not drift. Its feet lifts are cosmetic.
- **Hit timing:** the spirit hit lands on the clip's contact frame, not the hero's move window. The contact frames are at ~0.7 s (horizontal) and ~2.67 s (combo). The current `clipContactFrac` mapping (in `revengeSpirit.ts`) keys hit timing to those contacts.

## 5. Ritual timing

- Current summon length: `COMBAT_TUNING.revenge.summonSec`. Blood drop lands at `dropStartSec` + `dropFallSec` into the summon (`COMBAT_TUNING.revengeRitual`). The spirit can rise only after landing.
- Taunt raise peaks early in the clip, so starting the taunt clip with the ritual puts the blood landing near the peak of the raise. A trimmed clip or a time scale fits the `summonSec` window; the choice is for the playtest.

## 6. Open risks

- The hero's taunt is a full-body clip; the existing procedural lean (spine/chest/head overlays in `revengeRitual.ts`) will fight it. Either replace the overlay with the clip or layer it at low weight.
- Merging Spine + Spine1 loses one bend point. The hero will look stiffer through the torso than Mixamo does.
- Retargeting bakes rest-pose error into the hands if rest corrections are wrong. Check with a visual A/B of the hand positions against the Mixamo render.
- Mixamo licence is Adobe's terms, not CC0 (see `docs/art/asset-manifest.json`). Each clip needs a manifest row.

## 7. Open decisions for the user

1. Taunt length: trim to the `summonSec` window and play at 1×, or play the full clip and time-scale it.
2. Hero foot lift in combo and horizontal: accept, or add a foot plant on the hero.
3. Spirit swing choice: per standard F, 50/50 random as specified, or alternate.
