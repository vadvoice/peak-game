# Command wheel and ritual dance

The command wheel holds the squad orders (Form Up, Hold, Charge) and the skills (horn, Spirit of Revenge, beacon, eagle). Skills are danced; orders fire at once. Tunables, constellations and step sequences: `SKILL_WHEEL_TUNING` in `packages/game-config/src/SkillWheelConfig.ts`. Shared slot labels, icons and keys: `apps/game/src/ui/commandSlots.ts`, the same source the command bar reads.

## Flow

1. **Hold Tab.** The ring opens with every slice (`SKILL_WHEEL_TUNING.slices`, clockwise from the top). The mouse drives the ring. The game does not pause.
2. **Flick to a slice and release, or press its digit (1 to 7) while Tab is held.** Digits are the fast pick. Releasing over the hub picks nothing. The chosen slice jellies: it stretches along its radius and wobbles back (`SKILL_WHEEL_TUNING.pick`), then the ring closes.
2a. **Orders fire at once** through the same flags as the order keys (`InputActions.requestOrder`). Without a squad the order slices are greyed and refuse the pick.
2b. **Cooldown refuses the pick.** A skill on cooldown (horn, revenge) refuses the pick and the ring closes with a toast. The slice shows a liquid fill that rises as the cooldown runs down (`readiness` in `commandSlots.ts`).
3. **Dance.** The constellation rises above the hero and the step keys show above the action bar. Press the steps with WASD or arrows. The hero does not walk, jump or attack.
4. **Right step:** more of the constellation links and lights; that tooltip turns transparent.
5. **Wrong step:** the dance ends at once and the hero gets control back (move, jump, attack). The skill is not fired; the player must cast it again with Tab and the ring.
6. **Last step:** the constellation collapses to the hand (lock-in, `SKILL_WHEEL_TUNING.visual.fireCollapseSec`), then the skill is cast as the ring opens. Every spell casts the same way (`castSpell` in `ui/skillDance.ts`): the horn gesture plays and the cast sound (`playSpellCast`) sounds on completion. Horn and beacon fire at once (they bring their own gesture); eagle fires beside its gesture; revenge fires at the gesture's peak, since its summon is refused while a gesture is live. Each spell keeps its own effect sounds and animation. A knockdown during the lock-in cancels the cast.

There is no timer and the game never pauses. The dance is left by a wrong step, knockdown, death, or holding Tab again (release on the hub to just quit).

## Code

- `apps/game/src/ui/skillWheel.ts`, `skillWheelMath.ts`: the ring (game palette: ink, engraved gold rim, ember sun hub). Liquid look (experiment, the one exception to the matte rule): a wavy fill per slice (`SKILL_WHEEL_TUNING.liquid`), a wobbling rim on hover and a wobbling hub.
- `apps/game/src/ui/commandSlots.ts`: the squad order definitions, `readiness` and `refuseText`, shared by the wheel and the command bar.
- `apps/game/src/ui/actionBar.ts`: the command bar. One component in both scenes; the order slots show only with a squad. Dash and horn cooldowns are a liquid fill (`.action-slot-liquid` in `main.css`).
- `apps/game/src/ui/skillDance.ts`: the dance rules and the `DanceEvents` contract (no DOM or three.js).
- `apps/game/src/ui/skillDanceVisuals.ts`: constellation, sparks and light, in the main scene. A pulsing focus halo marks the next rune to dance; future runes shimmer faintly; each correct step fires a shockwave ring off the rune it lit (`SKILL_WHEEL_TUNING.visual.focus*`, `futureShimmer*`, `step*`).
- `apps/game/src/ui/skillDanceHint.ts`: step tooltips.
- `apps/game/src/audio/danceSfx.ts`: sounds.
- Wired in `apps/game/src/main.ts` and `apps/game/src/lab/boot.ts`. Debug hook `window.__labSkillWheel`.
- Checks: `pnpm --filter @peak/game check-skill-wheel`; browser passes `scripts/check-skill-wheel-play.mjs` and `check-skill-wheel-gear.mjs`.

## Diving Eagle slice

The fourth skill slice (`SKILL_WHEEL_TUNING.skills.eagle`) fires the Diving Eagle strike. Its rules, phases and tunables live in [eagle spell](eagle-spell.md).
