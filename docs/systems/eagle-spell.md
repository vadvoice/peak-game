# Birds and the Diving Eagle

- **Status:** Built. Host playtest pending.
- **Scope:** Sky birds in the strip (`/strip.html`) and the lab (`/lab.html`). The Diving Eagle is the last slice on the skill wheel, in both.
- **Tunables:** `EAGLE_TUNING` in `packages/game-config/src/EagleConfig.ts`. Wheel slice and dance: `SKILL_WHEEL_TUNING.skills.eagle`. This doc names keys, not values.

## 1. Sky birds

A small flock of the eagle model circles over the map, flapping and gliding. Birds are visual only: no collision, not in combat targets. The flock centre drifts slowly so the birds never leave the map (`EAGLE_TUNING.sky`).

## 2. The Diving Eagle

Picked on the skill wheel (last slice) and danced. On the final step:

1. **Approach:** the eagle flies in toward the hero from out at altitude.
2. **Circle:** one full loop above the hero, to catch his attention.
3. **Climb:** a rapid rise to the apex.
4. **Fold:** the wings sweep forward over the head into a three-prong shape (candidate trident pose, rig keys in apps/game/public/models/birds/eagle-rig.json, values in EAGLE_TUNING.model). Viewer-checked as a silhouette; close up the wings overlap.
5. **Dive:** a comet from the apex onto the nearest hostile in reach, or onto the ground ahead if none is in reach. A glowing head and a trail mark the path.
6. **Impact:** a hard blast. Every target in the blast radius takes damage that falls off from the centre to the edge, is knocked back, and shows its damage number. A shockwave ring, sparks, a bloom flash and camera shake mark the hit.

Cooldown: `EAGLE_TUNING.strike.cooldownSec`. A cast is refused while one runs or on cooldown.

## 3. Code

- `apps/game/public/models/birds/eagle.glb`: the model, optimized from the user's raw eagle (`apps/game/scripts/eagle/export_eagle.py`). Row in `docs/art/asset-manifest.json`.
- `apps/game/src/life/eagleRig.ts`: loads the model, scales and orients it, and bends the wings in a vertex shader (wings have no bones). The flap and the fold are uniforms.
- `apps/game/src/life/skyBirds.ts` and `skyBirdsMath.ts`: the flock.
- `apps/game/src/feel/eaglePath.ts`: the pure phase timeline (positions, yaw, flap, fold).
- `apps/game/src/feel/eagleStrike.ts`: the cast, the comet, the impact and the blast damage.
- Input: `input/actions.ts` `consumeEagle` (edge flag raised by the wheel's `activateSkill`).
- Wired in `apps/game/src/main.ts` and `apps/game/src/lab/boot.ts`.
- Checks: `check-eagle-rig`, `check-eagle-strike`, `check-sky-birds` (see `apps/game/package.json`).

## 4. Non-goals (v1)

- A bird enemy or any hostile flying unit.
- Ambient birds in the overworld landing page.
- Enemy knockdown from the blast beyond the existing reaction.

## 5. Model, flight and sound (update)

- **Model:** the user's simplified eagle, adopted with `apps/game/scripts/eagle/adopt_simplified_eagle.py`: ordered cleanup (merge, budget check, six flat colours, mirror, dissolve, smooth by angle), skinned to Body, WingL, WingR and Tail. The wings are raised in a V in the model, so the flight starts from a V pose, not a perched one.
- **Flight:** the beat is driven by `EAGLE_TUNING.model.flapAmpRad`. A glide holds the wings at `glideDihedralRad`. The body bobs on each downstroke (`flapBobShare`) and the tail sways (`tailSwayRad`).
- **Fold:** not a trident yet. Tested in the viewer: 0.5 rad gives a clean raised V; 1.0 rad crosses the wings over the back. A single rotation about the fold axis cannot make a trident. The fold stage uses `model.foldRad` 0.5. A trident needs a new wing pose in the source model or a head bone. The second sweep (`foldAxis2`, `foldRad2`) in the rig file is ignored by the runtime.
- **Sound:** `apps/game/src/audio/eagleSfx.ts` plays once per stage: cast, approach, circle screech, climb rush, fold tone, dive sweep, impact blast. Gains and sweeps are in `EAGLE_TUNING.audio`.
- **Birds:** the flock flies in the strip, the lab and the overworld landing (`apps/game/src/overworld/main.ts`). The overworld uses the strip's tuning; it has not been checked on screen.
- **Checks:** `check-eagle-rig` measures real skinned vertex positions and tip movement. It does not measure the beak direction, because the flying pose has a wider span on X.

## 6. Camera lift during the strike
- While the eagle is out, the follow camera eases its look-at height up toward `EAGLE_TUNING.camera.lookAtM` (rate `easeHz`). Without it the approach and circle sit above the top of the frame. Wired in the lab (`lab/boot.ts`) and the strip (`main.ts`).
