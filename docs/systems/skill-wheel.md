# Skill wheel and ritual dance

Skills (horn, Spirit of Revenge, beacon) are picked on a ring, then danced. Tunables, constellations and step sequences: `SKILL_WHEEL_TUNING` in `packages/game-config/src/SkillWheelConfig.ts`.

## Flow

1. **Hold Tab.** The ring opens with each skill's constellation. The mouse drives the ring. The game does not pause.
2. **Flick to a slice and release.** Releasing over the hub picks nothing. The chosen slice jellies: it stretches along its radius and wobbles back (`SKILL_WHEEL_TUNING.pick`), then the ring closes.
3. **Dance.** The constellation rises above the hero and the step keys show above the action bar. Press the steps with WASD or arrows. The hero does not walk, jump or attack.
4. **Right step:** more of the constellation links and lights; that tooltip turns transparent.
5. **Wrong step:** the dance ends at once and the hero gets control back (move, jump, attack). The skill is not fired; the player must cast it again with Tab and the ring.
6. **Last step:** the constellation collapses to the hand (lock-in, `SKILL_WHEEL_TUNING.visual.fireCollapseSec`), then the skill fires as the ring opens (`InputActions.activateSkill`). A knockdown during the lock-in cancels the cast.

There is no timer and the game never pauses. The dance is left by a wrong step, knockdown, death, or holding Tab again (release on the hub to just quit).

## Code

- `apps/game/src/ui/skillWheel.ts`, `skillWheelMath.ts`: the ring (game palette: ink, engraved gold rim, ember sun hub).
- `apps/game/src/ui/skillDance.ts`: the dance rules and the `DanceEvents` contract (no DOM or three.js).
- `apps/game/src/ui/skillDanceVisuals.ts`: constellation, sparks and light, in the main scene. A pulsing focus halo marks the next rune to dance; future runes shimmer faintly; each correct step fires a shockwave ring off the rune it lit (`SKILL_WHEEL_TUNING.visual.focus*`, `futureShimmer*`, `step*`).
- `apps/game/src/ui/skillDanceHint.ts`: step tooltips.
- `apps/game/src/audio/danceSfx.ts`: sounds.
- Wired in `apps/game/src/main.ts` and `apps/game/src/lab/boot.ts`. Debug hook `window.__labSkillWheel`.
- Checks: `pnpm --filter @peak/game check-skill-wheel`; browser passes `scripts/check-skill-wheel-play.mjs` and `check-skill-wheel-gear.mjs`.
