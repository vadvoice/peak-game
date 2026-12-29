# Animation principles (runtime)

> **Status:** Designed (2026-12-19). Clip verbs are shipped; this file is the quality lock for playback, timing, and direction.  
> **Art lock:** [art-direction-brief.md](../art/art-direction-brief.md) — squat heroic silhouettes, readable at the high follow cam.  
> **Clip catalogs:** [kaykit-character-animations.md](./kaykit-character-animations.md) · [main-hero-animation-matrix.md](./main-hero-animation-matrix.md) · [ally-animation-matrix.md](./ally-animation-matrix.md) · [hostile-archetype-matrix.md](../systems/hostile-archetype-matrix.md).  
> **Feel siblings:** juice [§1.6](../design/feel.md#16-action-juice-patterns) · dash [§1.7](../design/feel.md#17-hetman-dash-feel--double-tap-theory) · lighting [lighting-and-atmosphere.md](../art/lighting-and-atmosphere.md) · audio [audio-world-strategy.md](../art/audio-world-strategy.md).  
> **Play ref (local):** `refs/inspiration/play/animation principles.mp4` — ~74 s vertical reel. Rules below.

## What you see in play

| Layer | Where | Owner |
| --- | --- | --- |
| Clip pose | KayKit Rig_Medium mixer | `characterAnimator.ts` |
| Loco blend | Idle / walk / run / back / strafe | Speed + relative axes |
| Upper vs full body | Moving allies keep legs; planted ally melee, hero, and hostile strings commit the body | `playUpper` / `playFull` |
| Procedural lean / bob / squash | `visualRoot` only (ADR-003) | `proceduralMotion.ts` |
| Impact / dash juice | Trails, hitstop, ghosts | §1.6 / §1.7 |
| Light focal | Golden-hour sun + pinpricks + hit flash | Lighting doc |
| Weight SFX | Whoosh, impact, dash skid, dirt steps | `sfx.ts` |

HUD stays screen-space. Animation rules do not add world lights or post.

## Why motion looks cheap

The reel’s thesis: **a generic look is a pile of safest defaults.** One prompt, one clip, one speed, even light, no sound. The directed version uses the **same assets**. The difference is decisions made **before frame one**.

Cheap tells in a browser skirmish:

1. Bodies snap to full walk/sprint speed on the first input frame.
2. Gait changes restart the cycle on frame 0, so feet pop.
3. Walk↔run blends at one linear rate, independent of stride.
4. Player attacks skip authored pull-back and cut follow-through so every swing reads as a mid-clip twitch. Hero melee now plants and plays the clip from `t=0` through recover.
5. Jump is one combined hop; land squash exists, but the clip never plays takeoff → air → land.
6. Ten identical `Idle_A` loops breathe as one army.
7. Stops freeze the whole silhouette on the same frame.

## What the reference teaches

The reel is a motion-design lecture that happens to use a phoenix. Peak maps the **rules**, not the bird, the CTA, or any third-party skill.

| Beat (~s) | On-screen rule | Principle |
| --- | --- | --- |
| 0–8 | Split: one prompt vs directed. Same model. | Direction, not more clips |
| 9–20 | Guessing 1,000 things → safest option → boring result | Decide timing / camera / light / sound up front |
| 21 | **Start with movement** | Pose and speed before VFX |
| 23–28 | **One steady speed** (linear position graph, ghost copies equally spaced) | Constant velocity reads fake |
| 29–31 | **Nothing real moves like that.** Disney wrote the rules down in **1981** | Thomas & Johnston, *The Illusion of Life* |
| 32–34 | **Ease in. Ease out.** (S-curve; spacing bunches at the ends) | Slow in / slow out |
| 35–36 | **Pull back. Then jump.** | Anticipation |
| 37–38 | **The body stops. The parts don’t.** Tail feathers keep arcing | Follow-through / overlap |
| 39–41 | Linear leftover motion → brain says **fake** | Overlap is a readability test |
| 42–47 | **Then light.** Eye goes to the brightest spot. Even light = nowhere to go | Staging |
| 48–55 | **Then sound.** “Half the experience of seeing a film.” No sound → no weight | Contact SFX |
| 56+ | All four tracks decided before frame one: movement, light, camera, sound | Verb recipe |

HUD tracks on the reel: **movement → light → camera → sound**. Spoken chapters hit movement, light, and sound; camera stays a HUD track and is already locked in §1.5 / §1.7.

Disney 12 (1981), used as the motion vocabulary: squash & stretch, anticipation, staging, straight-ahead / pose-to-pose, follow-through & overlapping action, slow in & slow out, arcs, secondary action, timing, exaggeration, solid drawing, appeal.

## Game adaptation (do not paste film timing)

Film can hold anticipation for drama. Peak is commander-in-the-fray with a high follow cam.

| Role | Anticipation | Follow-through | Why |
| --- | --- | --- | --- |
| **Main hero** | Short (procedural lean + a few clip frames). Input must read on the commit frame | Play past the hit; return **control** before the clip ends | Responsiveness first; weight lives in recover |
| **Allies** | Hear delay + ack already sells the order | Upper-body recover while legs loco | Squad reads as people, not clones |
| **Hostiles** | **Longer** than the hero (step `windupMs` + coil + glint) | Recover after strike / string | Coil + glint is the tell |
| **Fauna** | Temperament delay | Head/body settle | Atmosphere; no combat cancel |

Cooper (*Game Anim*): hero moves can **fast-in, slow-out** — snap on input, put weight in the recover. Hostiles invert that: readable wind-up, then the blow.

Hard lock on mash stays. What changes is **where** the lock sits: gameplay phase (`windupMs` / `activeMs` / `recoverMs`) owns the gate; the clip should still show pull-back, apex, and settle inside that window.

## Peak mapping

### Movement (first)

| Reference rule | Peak today | Target |
| --- | --- | --- |
| Ease in / out | Hero walk/sprint ramps (`tactile.accelSec` **0.08** / `brakeSec` **0.10**). Allies ramp (`allyAccel` **16** / `allyBrake` **24**). Hostiles ramp chase (`enemy.accel` **14** / `brake` **22**). Dash already ease-outs (`dash.easeK` **1.8**) | Ground speed **ramps**. Clip `timeScale` follows actual speed |
| No constant speed | Dash burst is eased. Walk/run hold a flat m/s while input is held | Accel / brake on start, stop, and sprint toggle. Yaw already lerps (`yawLerp` **12**) |
| Gait continuity | Shared mixer phase-syncs incoming gait and smoothsteps weights over `locoFadeSec` **0.18 s** | Keep phase match; do not restart walk/run/strafe at frame 0 |
| Stride vs ground | `timeScale = speed / authored` with hand values walk **2.2**, run **5.5**, strafe **5.0**. Run clamp **0.75–1.45**; walk/strafe keep party **0.65–1.55** | Measure planted-foot speed per clip once; keep the clamp |
| Anticipation | Hero F / LMB windup plants the feet and aims at the held stick (move machine) | see the Hopak move table in [main-hero matrix](main-hero-animation-matrix.md) |
| Follow-through | Hero recover plays through `clipRecoverAt`. Land uses `Jump_Land` + mesh squash (`impulseLand`). Dash recover **90 ms** lets `Dodge_*` settle. Jump land recover **180 ms** then loco | Let recover play; unlock next input at recover. Jump suite is shipped |
| Overlap | Upper/lower split exists. Hero `ClaySpringRig` leads chest/head and lags the head after `mixer.update`; on hopak spins the torso trails the turn and swings past it. Cape/sash are mesh, not sim | Legs lead on loco; torso/weapon settle later. Secondary sash/cloak is later, after gait is clean |
| Squash & stretch | Jump stretch / land squash on `visualRoot` (ADR-003 rest ×). Hero keeps volume (`xz = 1/√y`) and pins the soles while grounded | Keep. Never scale the mixer root to `(1,1,1)` |
| Staging / silhouette | High follow cam; squash proportions | Strong poses must read from above-behind. Impact stars + weapon-tip glint are the focal brights |
| Variety | Hero stays `Idle_A`. Allies, hire NPCs, ambient, and hostiles seed `Idle_A` / `Idle_B` | Keep the seed; do not clone one idle across the party |

### Locomotion sequence lock (anti-ice)

**Problem:** If the capsule or steering changes while the legs restart a walk/run/strafe clip at **t = 0** every frame, the body **slides on ice** — full travel speed with feet that never plant.

**Locomotion sequence** = one gait verb playing with a coherent stride: idle loop, walk, run, strafe, walk-back, or the **brake** (ease speed to 0 then settle into idle). Rapier owns translation; the mixer sells contact.

**Quality lock:**

1. **Finish the outgoing stride before the next locomotion sequence.** Do not snap a new gait clip the same frame input or AI steering flips. Either wait until the current clip reaches a **planting frame** (or end of stride cycle), or crossfade with **phase sync** so the incoming clip continues the foot rhythm (`syncWith` / `time = source.phase * target.duration`). See [kaykit-character-animations.md](./kaykit-character-animations.md) mixer notes.
2. **Ground speed follows the clip, not the other way around.** Ramp m/s on start, stop, and gait change. Mixer `timeScale` tracks **actual** horizontal speed. Instant `0` → `walkSpeed` / `sprintSpeed` while the run cycle restarts = fail.
3. **Stops get follow-through.** Releasing move input eases speed down, then idle — do not freeze the silhouette on a mid-stride run frame while the capsule already stopped.
4. **Direction changes** (forward ↔ strafe ↔ back) are **sequences**, not instant clip swaps. Queue after stride boundary or phase-matched blend; hero camera-relative strafe/back already use separate clips — respect the same lock.

**Exceptions (explicit FSM, not silent mixer hacks):**

| Interrupt | Why |
| --- | --- |
| `playFull` verbs | Melee, dash, jump, death, Charge dodge, ally `jumpChop` — leg loco yields until `releaseFullBodyOneShot` / verb end. Hero 1H chain / dodge links use `crossFadeFull` **0.10 s** |
| Hit / stagger | Short flinch; return to loco only after the flinch window or at stride boundary when still moving |
| `setActivity` / `setBrace` | Hub sit, Hold brace — legs live only when `legsLive`; otherwise full-body activity wins |
| Hitstop | `dt = 0` on mixer holds pose; resume sequence on thaw |

**Scope:** Main hero, allies, hostiles, hire wanderers, ambient NPCs on Rig_Medium speed loco. Fauna: same phase/ease idea on Idle/Walk/Gallop crossfades.

**Runtime home:** `characterAnimator.ts` loco pick + phase-sync crossfade + smoothstep; ally XZ ramp in `allyMove.ts` (`allyAccel` / `allyBrake`); hero XZ ramp in `StylizedLocomotionController.ts`; mixer `timeScale` from actual displacement. Loco thresholds live in `CONFIG.party.loco*`. Hero ramp lives in `CONFIG.player.tactile`.

### Combo blend rules (hero F / LMB strings)

Each move blends in with `crossFadeFull` (`player/CombatAnimator.ts`). No other blend system is used for combo entry or exit.

| Transition | Rule | Key |
| --- | --- | --- |
| Opener from locomotion (kick, saber slice, axe slice, air kick, vault) | Short blend so the strike reads at once | `COMBO_MOVES.*.fadeSec` (opener value) |
| Link inside a string (spin, chop, launcher, air spin, air slam) | Longer blend so the stride carries into the strike | `COMBO_MOVES.*.fadeSec` (link value) |
| Move without `fadeSec` (revenge spirit swings) | Shared default | `COMBAT_TUNING.blendSec` |
| Ground string ends, back to locomotion | Fade out, legs return to loco | `COMBAT_TUNING.exitBlendSec` |
| Air string ends, back to the jump pose | Fade to `jumpIdle` | `COMBAT_TUNING.exitBlendSec` |
| Air kick touches down | Cut in to `jumpLand` (short fade in `mainCharacterController`); the rest of the air string ends | — |
| Slam or stunt touches down | Rides through touchdown, no `jumpLand` | `COMBO_MOVES.airSlam` |

**Known limit:** combo exit does not phase-match the locomotion stride. The blend is time-based, so a fast exit can show a stride restart. Upgrade to phase sync (as in the locomotion sequence lock above) if playtest shows it.

### Light, camera, sound (after movement)

| Track | Rule | Peak home |
| --- | --- | --- |
| **Light** | Eye goes to the brightest spot. Even light gives nowhere to look | [lighting-and-atmosphere.md](../art/lighting-and-atmosphere.md): one sun, haze, pinpricks. Combat: impact stars + hostile weapon-tip glint. Never tint a whole character |
| **Camera** | High follow, look-down, dash lead | §1.5 / §1.7. Loco itself does not shake the camera |
| **Sound** | No contact sound → no weight | Hetman swing whoosh + melee impact/clash. Ally fighter/rogue whoosh. Archer draw / string+whoosh / arrow hit. Mage staff raise / cast+bolt travel / bolt hit. Dash whoosh + skid, dirt steps on main-hero `footDust`. Step SFX should follow **gait contact**, not a flat **0.28 s** cooldown alone |

Impact hierarchy stays §1.6: same-frame core, then sparks / ring / splat.

### Impact rules

1. **The contact point does not move.** Squash toward whatever the body touches. A grounded squash keeps the soles planted; scaling about the body centre floats the feet.
2. **Force sets the size of the effect.** Hit-stop, shake, stars and dust all read one weight per move. A jab that shakes like a slam makes the slam feel small.
3. **Judge the still frame.** Pause on the contact frame. If the pose, contact point and direction do not read there, more particles will not fix it.

## Adopt vs adapt

**Adopt**

- Direct every verb before tuning VFX: clip, speed curve, blend, light accent, camera, sound.
- Start with movement. Particles cannot rescue a linear gait.
- **Locomotion sequence lock:** finish the outgoing stride (or phase-sync the blend) before the next walk/run/strafe/back/idle sequence — prevents ice.
- Ease starts and stops. One steady speed is the cheap tell.
- Anticipation before committed actions; overlap after stops.
- Stage with light: one focal bright, not a uniformly lit party.
- Give weight with sound on contact and on stops.

**Adapt**

| Reference | Why Peak diverges | Peak rule |
| --- | --- | --- |
| Film-length pull-back | Hero input must feel immediate | Hero anticipation ≤ current `windupMs` band (**260–320 ms**). Hostiles may be slower |
| Full clip recover before next input | Mash / combo would feel stuck | Hero 1H buffer opens at combo progress **0.35**; after active a buffered press enters a truncated dodge link, then the next coil from `t=0`. 2H still returns at `recoverMs` |
| Cloth / feather sim | Browser party cap **10** (+ hostiles) | Overlap via upper/lower split + delayed torso settle. Soft-body later |
| Constant cinematic lighting | Gameplay cam + KayKit PBR | Lighting doc stack; combat flashes are temporary focals |
| New animation pack | KayKit 1.1 already ships the verbs | Direct the mixer and timing first. Extra kits only if a verb is missing |

## Direction sheet (before frame one)

Every new or retimed verb fills this row. Clip names stay in the matrices; numbers stay in `@peak/game-config`.

| Field | Question |
| --- | --- |
| Verb | What the player / AI is doing |
| Clip + layer | KayKit name; `playFull` vs `playUpper` vs loco |
| Speed curve | Instant, ease-in, ease-out, or hold |
| Anticipation | Frames / ms before the apex; hero vs hostile |
| Apex | Hit, land, bark, or order read |
| Follow-through | What still moves after the body stops; when control returns |
| Blend | Fade in/out; gait phase match |
| Light | Flash, glint, or none |
| Camera | Lead, shake, or none (reduced-motion skips shake) |
| Sound | Whoosh, contact, skid, step |

If a field is blank, the runtime will pick the safest default — that is the cheap look.

## Runtime stack (current)

```text
apps/game/src/units/characterAnimator.ts   mixer, loco weights, playFull / playUpper, brace
apps/game/src/feel/proceduralMotion.ts     lean, bob, jump/land squash, dash overlay
apps/game/src/player/StylizedLocomotionController.ts  hero ramp / pivot / coyote / air-dodge
apps/game/src/feel/CombatJuice.ts          kick stars, dust rings, limb trail, shake / FOV per weight
apps/game/src/player/ClaySpringRig.ts      post-mixer chest / head / arm springs
apps/game/src/combat/strikeClock.ts        shared melee phase clock (windup / active / recover)
apps/game/src/player/dash.ts               Hetman dash FSM (wind-up / burst / recover)
apps/game/src/player/jump.ts               Hetman jump FSM (plant / rise / air / land)
apps/game/src/player/CombatAnimator.ts       Hetman F / LMB move machine (kick and sword strings, COMBO_MOVES)
apps/game/src/player/mainCharacterController.ts  hero speed, jump, melee, dash wiring
apps/game/src/units/allyCombatFeel.ts      ally hit / death / clip playback helpers
apps/game/src/units/allyMelee.ts           ally strike clock, plant, sweep, ranged
apps/game/src/units/allyMove.ts            ally KCC move, accel/brake, honest speed
apps/game/src/units/hostileMelee.ts        hostile string clock, plant, playFull / crossFadeFull
apps/game/src/units/enemy.ts               hostile chase, flank, tokens, life ring
apps/game/src/life/animalAnimator.ts       fauna Idle/Walk/Eat/Gallop crossfade 0.2 s
apps/game/src/audio/sfx.ts                 whoosh, impact, dash, footsteps
```

Layers in the mixer (weights sum to 1 per bone):

```text
legs  = loco·(1−full) + full
torso = loco·(1−upper)·(1−full) + upper·(1−full) + full
```

Hitstop passes `dt = 0` so the pose holds. `prefers-reduced-motion` skips squash, dash ghosts, and camera shake; keep displacement, clips, and contact SFX.

## CONFIG map

| Namespace | Keys | Role |
| --- | --- | --- |
| `CONFIG.player` | `walkSpeed`, `sprintSpeed`, `yawLerp`, `jumpVelocity`, `jump.*`, `dash.*`, `tactile.*` | Ground speeds, facing ease, hop / plant / hang / land, dash wind-up / ease, tactile ramp / coyote / air-dodge |
| `COMBAT_TUNING` / `COMBO_MOVES` | Hero F / LMB strings: move timing, `hit` windows, `cancelWindow`, `bufferSec` | `CONFIG.combat.meleeCycle` keeps only the ally and hired-hand pool (`oneHandSteps`, `stepEaseK`, `resetSec`) |
| `CONFIG.enemy` | `windupMs` floor, `archetypes.*.meleeSteps`, `accel` / `brake` / `plantMs` | Hostile string clip fit + chase ramp |
| `CONFIG.juice.motion` | lean, bob, breath, jump/land squash | Procedural `visualRoot` |
| `CONFIG.juice` | hitstop, glint, dash ghosts | Impact / dash layers |
| `CONFIG.party` | `allyAccel`, `allyBrake`, `locoWalkSpeed`, `locoRunSpeed`, `locoFadeSec`, authored paces, corpse despawn | Ally move ease + shared loco thresholds |
| `CONFIG.combat` | `allyPlantMs`, `allyPlantSpeed`, `holdBlockAttack` | Ally planted melee + Hold riposte windows |

Loco thresholds live in `CONFIG.party`: `locoWalkSpeed` **0.45**, `locoRunSpeed` **5.78**, `locoFadeSec` **0.18**, authored walk/run/strafe paces, timeScale clamp.

## Uplift order (implementation)

Do these in order. Each step is playable alone.

1. **Speed ease** — allies ramp (`allyAccel` / `allyBrake`) and report honest displacement speed. Hero ramps (`tactile.accelSec` / `brakeSec`). Mixer `timeScale` follows the speed passed to `update`.
2. **Locomotion sequence lock** — phase-sync crossfade on shared Rig_Medium mixer; brake into idle on stop. **Anti-ice bar** for step 1–2 together.
3. **Gait phase + eased blend** — shipped on the shared mixer: no t=0 gait restart; smoothstep weights; strafe/back kept (hero WASD + ally relative).
4. **Measured stride** — replace guessed authored paces with planted-foot measurement.
5. **Strike windows** — shipped for the main hero, allies, and hostiles: plant, `playFull` from `t=0` through `clipRecoverAt`, active cone sweep on the shared strike clock. Moving ally fight still `playUpper`. Hostile strings commit the body.
6. **Jump suite** — shipped: plant `Jump_Start` → `Jump_Idle` → `Jump_Land` with existing squash; `Jump_Full_Short` remains a short-hop fallback.
7. **Idle variety** — shipped: `Idle_B` seed on allies, NPCs, hostiles. Hero stays `Idle_A`.
8. **Step SFX on contact** — dirt step when the gait plants, still throttled.

Fauna keeps Idle/Walk/Eat/Gallop; apply the same ease + phase rules when those clips change, without adding combat verbs.

## Acceptance (host)

Play the hub→fort strip at the high follow cam. Compare with local `animation principles.mp4` for the *rules*, not the bird.

1. Tap W: the hero does **not** reach full walk speed on the first frame; feet do not skate more than a short plant.
2. Walk → sprint → stop: gait change keeps stride; **no ice** — feet plant while speed changes; a new run/walk/strafe clip does not restart at frame 0 on every tap. Stop shows a brake, then idle; torso/weapon settles after the capsule.
3. F / LMB pool: each swing plants, shows a readable coil, a fast apex, and a recover. The capsule does not skate under the swing. Mash cannot overlap. Snappiness stays in the current `windupMs` band. 1H kicks/punches/sword swings/jump chop and 2H axe swings stay readable from the follow cam. Jump chop hops the mesh; the capsule stays grounded.
4. Jump: takeoff, air, land squash. `Jump_Land` or equivalent recover is visible.
5. Hostile wind-up stays longer than the hero coil; the tell is the planted `playFull` coil plus weapon-tip glint.
6. A silent swing or a silent land is a fail. Whoosh / contact / land dust+SFX still fire.
7. Reduced motion: no squash / shake / ghosts; verbs still complete.

Cheap vs directed: mute the tab and watch only silhouettes. If every unit starts, loops, and stops on the same frame at one speed, the pass failed.

## Agent checklist

1. Read this file before changing mixer blends, melee `clipStrikeAt` / `clipRecoverAt`, jump clips, or loco thresholds.
2. Update the verb matrix when a locked clip changes; update this file when a **principle or mapping** changes.
3. Keep tunables in `packages/game-config/src/config.ts`.
4. One mixer per animated root; clips stay in-place (root motion off). Rapier owns translation.
5. Squash only on `visualRoot` from captured rest scale (ADR-003).
6. Do not import the play-ref video into `apps/game/`.

## Spirit of Revenge rework rules (runtime)

- **Decoupled visual root:** the mesh follows the capsule through a critically damped spring (`COMBAT_TUNING.visualRoot`). Impulses kick the spring, so the body lags and settles. Capsule, KCC and hit tests never read the spring. Respawn and downed snap it to zero (`player/mainCharacterController.ts`).
- **Layered bone masks:** clip splits and layers go through `units/clipMask.ts` (`maskClip`). The torso/legs split (`LOWER_BONES`) is one use. A masked clip is a new `AnimationClip` with its own name.
- **Root strip:** retargeted clips that carry root lunge have horizontal hips translation removed at load (`stripHorizontalTranslation`). Vertical stays. Motion comes from the KCC only.
- **Velocity impulse:** a move with `ComboMove.impulse` adds a horizontal velocity that decays exponentially (`COMBAT_TUNING.impulseDampPerSec`). Total reach equals the move's `lungeM`. Other moves keep their curve lunge.
- **Taunt pace:** a one-shot taunt fits its summon window by playback rate (`COMBAT_TUNING.revenge.tauntTimeScale`), not by trimming the clip.
- **Spirit blend graph:** rise (taunt) -> idle (loop) -> swing (one-shot per hero move) -> idle. Transitions live in `feel/revengeSpiritGraph.ts`; a repeat of the current clip never fades itself out. A second F during a live swing is dropped. Crossfade lengths are `COMBAT_TUNING.revengeSpirit` keys. No masking on the spirit: swing lunges move the feet, so a masked lower body would detach them.
- **Return blend:** the return plays the summon taunt backwards on the upper body only (`units/characterAnimator.ts` `playUpper`, legs stay on locomotion). Negative playback rate, `hold` on, so the forward end-of-clip release never fires; the state's return timer releases it with `exitBlendSec`. The spirit sinks through its own taunt scrub (presence falls), so both bodies share one timeline. The return shove is a visual lag kick, not a body move.
- **Spirit follow:** the spirit is visual only. It trails the hero through its own critically damped spring (`revengeSpirit.followOmega`), kicked opposite the hero's launch impulse (`revengeSpirit.impulseGain`). Hidden frames snap it to the anchor.

## Sources

- Local reel: `refs/inspiration/play/animation principles.mp4` (gitignored).
- Frank Thomas & Ollie Johnston, *The Illusion of Life: Disney Animation* (1981) — 12 principles.
- Jonathan Cooper, *Game Anim* / [12 principles in video games](https://www.gameanim.com/2019/05/15/the-12-principles-of-animation-in-video-games/) — responsiveness vs weight.
- three.js r187 `AnimationMixer` / `AnimationAction` (`crossFadeTo` warp, `syncWith`, `setEffectiveWeight`) — [ADR-001](../decisions/ADR-001-tech-stack.md).
