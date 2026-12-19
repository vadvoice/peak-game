# Animation principles (runtime)

> **Status:** Designed (2026-12-19). Clip verbs are shipped; this file is the quality lock for playback, timing, and direction.  
> **Art lock:** [art-direction-brief.md](./art-direction-brief.md) — squat heroic silhouettes, readable at the high follow cam.  
> **Clip catalogs:** [kaykit-character-animations.md](./kaykit-character-animations.md) · [main-hero-animation-matrix.md](./main-hero-animation-matrix.md) · [ally-animation-matrix.md](./ally-animation-matrix.md) · [hostile-archetype-matrix.md](./hostile-archetype-matrix.md).  
> **Feel siblings:** juice [§1.6](../game-design-and-tech.md#16-action-juice-patterns) · dash [§1.7](../game-design-and-tech.md#17-hetman-dash-feel--double-tap-theory) · lighting [lighting-and-atmosphere.md](./lighting-and-atmosphere.md) · audio [audio-world-strategy.md](./audio-world-strategy.md).  
> **Play ref (local):** `refs/inspiration/play/animation principles.mp4` — ~74 s vertical reel. Rules below.

## What you see in play

| Layer | Where | Owner |
| --- | --- | --- |
| Clip pose | KayKit Rig_Medium mixer | `characterAnimator.ts` |
| Loco blend | Idle / walk / run / back / strafe | Speed + relative axes |
| Upper vs full body | Allies/hostiles keep legs; hero commits the body | `playUpper` / `playFull` |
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
| **Hostiles** | **Longer** than the hero (`enemy.windupMs` + telegraph + glint) | Recover after strike | Telegraph is gameplay, not decoration |
| **Fauna** | Temperament delay | Head/body settle | Atmosphere; no combat cancel |

Cooper (*Game Anim*): hero moves can **fast-in, slow-out** — snap on input, put weight in the recover. Hostiles invert that: readable wind-up, then the blow.

Hard lock on mash stays. What changes is **where** the lock sits: gameplay phase (`windupMs` / `activeMs` / `recoverMs`) owns the gate; the clip should still show pull-back, apex, and settle inside that window.

## Peak mapping

### Movement (first)

| Reference rule | Peak today | Target |
| --- | --- | --- |
| Ease in / out | Speed is instant: `0` → `walkSpeed` **6.8** or `sprintSpeed` **11.5**. Dash already ease-outs (`dash.easeK` **1.8**) | Ground speed **ramps**. Clip `timeScale` follows the ramped speed |
| No constant speed | Dash burst is eased. Walk/run hold a flat m/s while input is held | Accel / brake on start, stop, and sprint toggle. Yaw already lerps (`yawLerp` **12**) |
| Gait continuity | Incoming loco clip **resets to t=0** when weight was 0. Blend is linear over **0.18 s** | Match **stride phase** (`target.time = source.phase * target.duration`). Ease weights (smoothstep), not a linear ramp |
| Stride vs ground | `timeScale = speed / authored` with hand values walk **2.2**, run **5.5**, strafe **5.0**, clamp **0.65–1.55** | Measure planted-foot speed per clip once; keep the clamp |
| Anticipation | Hero melee plants (`meleeCycle.plantMs` **80**) and plays the KayKit coil from `t=0`. `clipTimeScale` lands `clipStrikeAt` at the end of `windupMs`. Dash plants for `windupMs` **70** on the `Dodge_*` coil. Jump plants **100 ms** on `Jump_Start` | Keep short hero wind-up. Hostiles keep long wind-up. Allies/hostiles still `playUpper` until the later body-commit pass |
| Follow-through | Hero recover plays through `clipRecoverAt`. Land uses `Jump_Land` + mesh squash (`impulseLand`). Dash recover **90 ms** lets `Dodge_*` settle. Jump land recover **180 ms** then loco | Let recover play; unlock next input at recover. Jump suite is shipped |
| Overlap | Upper/lower split exists. Cape/sash are mesh, not sim | Legs lead on loco; torso/weapon settle later. Secondary sash/cloak is later, after gait is clean |
| Squash & stretch | Jump stretch / land squash on `visualRoot` (ADR-003 rest ×) | Keep. Never scale the mixer root to `(1,1,1)` |
| Staging / silhouette | High follow cam; squash proportions | Strong poses must read from above-behind. Hit flash + wind-up glint are the focal brights |
| Variety | Everyone idles on `Idle_A`. `Idle_B` is in the kit, unused | Seed `Idle_A` / `Idle_B` on allies, NPCs, hostiles |

### Light, camera, sound (after movement)

| Track | Rule | Peak home |
| --- | --- | --- |
| **Light** | Eye goes to the brightest spot. Even light gives nowhere to look | [lighting-and-atmosphere.md](./lighting-and-atmosphere.md): one sun, haze, pinpricks. Combat: hit flash + hostile wind-up glint (`juice.windupGlintMs` **160**) |
| **Camera** | High follow, look-down, dash lead | §1.5 / §1.7. Loco itself does not shake the camera |
| **Sound** | No contact sound → no weight | Swing whoosh, impact on connect, dash whoosh + skid, dirt steps on main-hero `footDust`. Step SFX should follow **gait contact**, not a flat **0.28 s** cooldown alone |

Impact hierarchy stays §1.6: same-frame core, then sparks / ring / splat.

## Adopt vs adapt

**Adopt**

- Direct every verb before tuning VFX: clip, speed curve, blend, light accent, camera, sound.
- Start with movement. Particles cannot rescue a linear gait.
- Ease starts and stops. One steady speed is the cheap tell.
- Anticipation before committed actions; overlap after stops.
- Stage with light: one focal bright, not a uniformly lit party.
- Give weight with sound on contact and on stops.

**Adapt**

| Reference | Why Peak diverges | Peak rule |
| --- | --- | --- |
| Film-length pull-back | Hero input must feel immediate | Hero anticipation ≤ current `windupMs` band (**260–320 ms**). Hostiles may be slower |
| Full clip recover before next input | Mash / combo would feel stuck | Control returns at `recoverMs`; clip may finish fading |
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
apps/game/src/combat/strikeClock.ts        shared melee phase clock (windup / active / recover)
apps/game/src/player/dash.ts               Hetman dash FSM (wind-up / burst / recover)
apps/game/src/player/jump.ts               Hetman jump FSM (plant / rise / air / land)
apps/game/src/player/melee.ts              Hetman planted melee verb (brake, clip, step, sweep)
apps/game/src/player/mainCharacterController.ts  hero speed, jump, melee, dash wiring
apps/game/src/units/allyCombatFeel.ts      ally melee / hit / death playback
apps/game/src/units/enemy.ts               hostile wind-up clip scale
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
| `CONFIG.player` | `walkSpeed`, `sprintSpeed`, `yawLerp`, `jumpVelocity`, `jump.*`, `dash.*` | Ground speeds, facing ease, hop / plant / hang / land, dash wind-up / ease |
| `CONFIG.combat.meleeCycle` | `plantMs`, `stepEaseK`, `oneHandSteps` / `twoHandSteps` (`windupMs` / `activeMs` / `recoverMs` / `clipStrikeAt` / `clipRecoverAt` / `clipTimeScale` / `stepDistanceM`) | Hero planted strikes; allies use the 1H step table |
| `CONFIG.enemy` | `windupMs`, `attackClip.clipStartAt/StrikeAt/EndAt` | Hostile telegraph + clip fit |
| `CONFIG.juice.motion` | lean, bob, breath, jump/land squash | Procedural `visualRoot` |
| `CONFIG.juice` | hitstop, glint, dash ghosts | Impact / dash layers |
| `CONFIG.party` | `allyMaxHp`, corpse despawn | Ally life, not pose |

Loco thresholds today live as animator constants (`WALK_SPEED` **0.45**, `RUN_SPEED` = `walkSpeed * 0.85`, fade **0.18 s**). Promote them into `CONFIG` when gait ease lands so agents stop hunting magic numbers.

## Uplift order (implementation)

Do these in order. Each step is playable alone.

1. **Speed ease** — ramp hero (then allies) into walk/sprint and out to idle. Drive mixer `timeScale` from the ramped speed.
2. **Gait phase + eased blend** — stop resetting walk/run to frame 0; smoothstep weights; keep strafe/back.
3. **Measured stride** — replace guessed authored paces with planted-foot measurement.
4. **Strike windows** — shipped for the main hero: plant, `playFull` from `t=0`, apex at `clipStrikeAt`, settle through `clipRecoverAt`. Mash lock stays. Allies / hostiles still `playUpper`.
5. **Jump suite** — shipped: plant `Jump_Start` → `Jump_Idle` → `Jump_Land` with existing squash; `Jump_Full_Short` remains a short-hop fallback.
6. **Idle variety** — `Idle_B` seed on non-hero Rig_Medium actors.
7. **Step SFX on contact** — dirt step when the gait plants, still throttled.

Fauna keeps Idle/Walk/Eat/Gallop; apply the same ease + phase rules when those clips change, without adding combat verbs.

## Acceptance (host)

Play the hub→fort strip at the high follow cam. Compare with local `animation principles.mp4` for the *rules*, not the bird.

1. Tap W: the hero does **not** reach full walk speed on the first frame; feet do not skate more than a short plant.
2. Walk → sprint → stop: gait change keeps stride; stop shows a brake, and the torso/weapon settles after the capsule.
3. F / LMB pool: each swing plants, shows a readable coil, a fast apex, and a recover. The capsule does not skate under the swing. Mash cannot overlap. Snappiness stays in the current `windupMs` band. 1H kicks/punches/sword swings/jump chop and 2H axe swings stay readable from the follow cam. Jump chop hops the mesh; the capsule stays grounded.
4. Jump: takeoff, air, land squash. `Jump_Land` or equivalent recover is visible.
5. Hostile wind-up stays longer and brighter (telegraph + glint) than the hero coil.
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

## Sources

- Local reel: `refs/inspiration/play/animation principles.mp4` (gitignored).
- Frank Thomas & Ollie Johnston, *The Illusion of Life: Disney Animation* (1981) — 12 principles.
- Jonathan Cooper, *Game Anim* / [12 principles in video games](https://www.gameanim.com/2019/05/15/the-12-principles-of-animation-in-video-games/) — responsiveness vs weight.
- three.js r187 `AnimationMixer` / `AnimationAction` (`crossFadeTo` warp, `syncWith`, `setEffectiveWeight`) — [ADR-001](../decisions/ADR-001-tech-stack.md).
