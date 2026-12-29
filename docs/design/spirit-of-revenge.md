# Spirit of Revenge slice (summon the giant spirit, plant the saber, spirit swings)

- **Status:** Built in the lab. Host playtest pending.
- **Scope:** The lab pad (`/lab.html`). Strip (`/`) only after a keep verdict.
- **Stage:** New slice under Stage 2b/2c combat. Does not change Stage 2 acceptance.

Numbers live in `COMBAT_TUNING.revenge` (new key). This doc names keys, not values.

## 1. Design, locked for v1

The loop: **armed → summon → plant → revenge (giant spirit; the hero model is hidden) → return → armed.**

| Decision | v1 choice | Why | Flip if |
| --- | --- | --- | --- |
| Input | Picked on the skill wheel (hold Tab), then danced; the same chooser as horn and beacon | One input path for every skill | Dance feel is untested in play |
| Trigger | Dance the Spirit of Revenge steps while armed, off cooldown, grounded, and not mid-committed move | Deliberate entry, no accidental plant | Cooldown feels too long to matter |
| Plant | Choosing the shape starts a summon ritual (`revenge.summonSec`: laugh, blood drop, a wind sphere charging at the chest; the spirit rises after the blood lands). Then the hero's overhead slam drives the saber into the ground in front (`revenge.plantForwardM`), grip up, until recalled. The slam fires a wind burst and a push (`feel/revengeWind.ts`, `revenge.burstRadiusM`, `burstImpulse`). The spirit carries no blade of its own: the planted saber is the only sword on screen | The planted saber is the readable cost | Slam anim is too slow for combat |
| Call to action | The status line reads SPIRIT OF REVENGE · READY when armed and off cooldown, and a countdown while cooling down | The player sees the timeout | A text-only readout may be too quiet |
| Entry gate | Cooldown (`COMBAT_TUNING.revenge.cooldownSec`). It starts when the spirit returns and runs only while armed. No meter: landed hits do not charge anything | Timeouts keep it balanced without a bar to fill | Cooldown too long or too short; tune the key |
| Duration | Timed (`revenge.durationSec`), then return. Tracing the wheel shape again inside `revenge.recallRadiusM` ends it early | Simple to tune | Players never want it to end |
| Power | Each F press rolls one heavy spirit swing, 50/50: `COMBO_MOVES.spiritSlash` (wide front cut) or `COMBO_MOVES.spiritSlam` (overhead combo). Damage and speed multipliers (`revenge.damageMul`, `speedMul`) and the aura. No Hopak kicks, no bare hands | Power has to be felt, not only stated | Swings feel weaker than the saber |
| Return | Trace the wheel shape again while disarmed and within `revenge.recallRadiusM`, or the timer ends. The spirit sinks and fades while the hero comes back through a reversed taunt (`revenge.revertSec`), on the upper body, with a visual shove away from the spirit (`revenge.returnShoveMps`). The saber flies to hand (no walk) | One clean loop; no walk-back dead time | Recall feels like a menu |
| Enemies pick up the saber | **No** in v1 | Avoids a trap loop and enemy-AI work | Playtest wants a stake |
| Hit while planted | Normal damage. Planted saber is not a hitbox | Keeps the rule simple | Players abuse the bare hands |
| Interrupt | Hit-stun and knockback interrupt the slam. Cooldown is not spent | Fair; no full-meter loss on a stagger | Griefing in playtest |

Reduced motion: aura drops to a static rim tint, no embers, no camera shake on plant. Summon ritual: embers and drop are hidden and summon blood keeps only the ground splats (`COMBAT_TUNING.revengeRitual`, `feel/revengeBlood.ts`). The wind burst keeps the push but drops its animation and bloom pulse (`feel/revengeWind.ts`, `feel/revengeFx.ts`).

## 2. Requirements

Each one has an acceptance check. The check is either a self-check script, a type check, or a host playtest.

| ID | Requirement | Acceptance |
| --- | --- | --- |
| R1 | Revenge state machine: `armed`, `summoning`, `planting`, `unarmed`, `returning`, with `revenge` as a flag on `unarmed` | Automated: `check-revenge` asserts legal transitions and rejects illegal ones |
| R2 | Summon only when armed, off cooldown, grounded, and not mid-committed move. Recall only when disarmed and inside the radius | Automated: `check-revenge` covers each guard |
| R3 | The cooldown counts down only while armed; a summon is refused until it reaches zero | Automated: `check-revenge` cooldown math |
| R4 | Planted saber sits at sampled ground height and does not drift or clip when the hero moves away | Lab screenshot at three slopes; host check on the strip later |
| R5 | Revenge F runs the spirit swings on the existing combo graph. Existing saber combos are unchanged | Partly automated: `check-revenge` covers the swing roll (injected random), impulse decay, visual-root settle, layer mask and root strip, and damage scale; `check-hopak` and `check-gait` still pass; `check-types` passes |
| R6 | Aura is a fresnel shell on a skinned clone of the hero, transparent, depth-safe, with no sorting flicker | Lab check on move-through; host playtest |
| R7 | All tunables sit in `COMBAT_TUNING.revenge`. No inline numbers | Grep for numeric literals in the new files returns none outside config |
| R8 | Reduced motion path exists and is tested. Summon ritual and blood are gated; `check-revenge` asserts zero blood droplets under reduced motion | Manual toggle check; automated for the blood gate |
| R9 | No new runtime dependency (ADR-001) and no Blender in v1. Any new asset gets an `asset-manifest.json` row | Diff review |
| R10 | Perf budget: +1 skinned draw, +1 transparent shell, +2 pooled emitters. Summon blood (`feel/revengeBlood.ts`) adds two instanced colored pools (droplets, splats), one draw each; it exceeds the emitter line by those two draws (see phase log). Frame time not worse than baseline by more than the lab can show | Stress scene check: `?scene=stress` before and after |
| R11 | The hero model hides from the spirit's full rise until the return starts (`heroHidden`: summon, plant and unarmed, spirit risen, not downed). Interrupt, death and respawn show it again. Physics and the controller never read the hero's visibility | Automated: `check-revenge` asserts the hide and reveal cases |

R4, R6, R7, R8, R9 and R10 have no automated check; they are lab captures, diff review or host playtest. R9's "no Blender" rule is already broken: the spirit swing clips are authored in Blender (`scripts/spirit/spirit_swings.py`) and the spirit is a Mixamo rig. The requirement text is kept; the deviation is recorded here.

## 3. Non-goals (v1)

- Blender armor mesh, cloth or secondary-bone sleeves, channel-packed textures, flow-UV scrolling art. Art pass comes only after a keep verdict, via `create-game-assets` and the model pipeline.
- Giant spirit enemy-facing behaviour. The spirit is 2x hero height (`COMBAT_TUNING.revengeSpirit.heightMul`), but it does not target, chase or attack on its own. Its swings are the hero's hit window.
- Enemy pickup, weapon-throw, or multiplayer sync.
- Any new renderer. Stay on WebGL with `ShaderMaterial`. TSL/WebGPU is not in ADR-001.

## 4. Technical path (stack-fit)

Stack from ADR-001: TypeScript 5.9.3, Vite 6.4.6, three r187, Rapier 0.21.0, pnpm + Turbo.

- **State and tunables:** `apps/game/src/player/mainCharacterController.ts` owns the state. New `COMBAT_TUNING.revenge` in `packages/game-config/src/CombatConfig.ts`, with a validator like the existing ones.
- **Weapon plant and recall:** reuse `sampleWeaponBladeWorld` and `cacheWeaponBlade` from `units/weapon.ts`. Ground height from the existing strip height sampler (`mountSolid` family). New `feel/revengeWeapon.ts`. The saber is not a solid, so it does not join the collision layers.
- **Aura:** new `feel/revengeAura.ts`. Clone the hero with `cloneGltfScene`, bind it to the same skeleton via `SkeletonUtils`, and apply an additive fresnel `ShaderMaterial` with `depthWrite: false`. Expose `setActive` and `setStrength` the same way `BladeSmear` does. Embers come from the existing pooled dust/impact style.
- **Spirit swings:** `COMBO_MOVES.spiritSlash` and `spiritSlam`. `CombatAnimator` rolls one of them on each revenge F (`pickSwingMove`). Spirit clips `taunt`, `swingCombo`, `swingHorizontal`, and the loops `idle`, `walk`, `walkBack` (picked by the hero's ground motion) come from the Mixamo export (`scripts/spirit/mixamo_export.py`); timing in `spirit.json`. Shared presentation is `feel/revengeFx.ts`, used by the lab.
- **Hit feedback:** existing `CombatJuice` and `HitRecoil`. No new juice system.
- **Self-check:** `apps/game/scripts/check-revenge.mjs`, modeled on `check-hopak.mjs` (Vite SSR load, `node:assert/strict`), run as `pnpm --filter @peak/game check-revenge`.
- **Before writing three.js calls:** fetch current r187 docs via Context7 (`ShaderMaterial`, `SkeletonUtils`) so the plan's API names match the pinned version.

## 5. Multi-agent flow

The lead (main agent) owns the spec, the merge, and the final gate. Builders run in isolated git worktrees, each owning a disjoint file set, so their diffs do not collide.

| Step | Agent | Scope (files it may touch) | Output |
| --- | --- | --- | --- |
| 0. Map | **Explore** (read-only, "very thorough") | Rig bone names, weapon attach, combo graph, sampler API, `?scene=stress` | Hook table: file:line for each hook. No edits |
| 1. Lock | Lead + user | This doc | Keys and decisions signed off |
| 2a. State | **general-purpose builder A** (worktree) | `mainCharacterController.ts`, `CombatConfig.ts` (revenge key only), `check-revenge.mjs` | State machine, input, meter, validator, self-check passing |
| 2b. Weapon | **general-purpose builder B** (worktree) | `feel/revengeWeapon.ts`, one call site in the lab boot | Plant and recall visuals; no state logic |
| 2c. Aura | **general-purpose builder C** (worktree) | `feel/revengeAura.ts`, one call site | Aura shell with `setActive` / `setStrength`, reduced-motion path |
| 3. Moves | **builder D**, starts after A's interface is merged | `COMBAT_TUNING` combo entries, `docs/animation/main-hero-animation-matrix.md` (new rows only) | Bare-hand combo entries |
| 4. Integrate | Lead | Wiring in `mainCharacterController.ts` and lab boot | One integrated branch |
| 5. QA | **general-purpose QA** | Runs `check-types`, `build`, `check-revenge`, `check-hopak`, `check-gait`; lab stress screenshot | Pass/fail table with raw output |
| 6. Review | **cavecrew-reviewer** (or `code-review`) on the diff | Read-only | Findings list, severity-tagged |
| 7. Gate | **Host playtest** (user) in `/lab.html` | R6, feel, cooldown pacing, input | Keep / retune / kill |
| 8. Docs | Lead | `feel.md` §1.x, main-hero matrix, `phase-log.md` entry, GDD feature index, `CurrentState` row in `AGENTS.md` | Docs match the verdict |

Rules for the flow:
- Builders A, B, C run in parallel. D waits for A. Do not start D early.
- A builder that finds it needs a file outside its set stops and reports to the lead. It does not edit.
- QA fails the step if any self-check fails. Do not merge over red checks.
- Host playtest verdict is the only thing that moves the state from "playtest pending" to "shipped".

## 6. Final goal and definition of done

**Goal:** a host-playtested revenge loop in `/lab.html` with a keep, retune, or kill decision recorded in `docs/log/phase-log.md`.

Done means:
1. R1–R10 pass their checks (QA table attached).
2. `check-types`, `build`, `check-revenge`, `check-hopak`, `check-gait` all pass.
3. Reviewer findings are fixed or explicitly accepted.
4. Host playtest run; verdict recorded.
5. If kept: the strip (`/`) integration is a separate slice with its own plan. If killed: remove the flag and the files, and log why.

## 7. Kill criteria

Kill or cut to a smaller version if, after one host session:
- Players do not go bare-handed by choice (bare hands feel worse than the saber in the first three fights).
- The plant loses to recall spam, or the saber is never planted.
- The aura flickers or costs a frame budget that the stress scene cannot absorb.

## 8. Open questions for the user

1. Is the cooldown length right (`revenge.cooldownSec`), or should it depend on how long the spirit stayed out?
2. Should the bare-hand set be a separate fighting style with its own feel, or a faster version of the saber combo?

Not checked yet: the hero rig bone names and the existing weapon attach point. Step 0 (Explore) covers that before any build.
