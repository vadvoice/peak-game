# Help requests

Status: practice wiring on `arena.html`, beacon only. Allies do not answer yet (see Open).

## Rules

The hero calls for help with a signal; allies answer. The signals are named after Zaporozhian Cossack practice:

| Signal | Key | Who answers | Rule |
| --- | --- | --- | --- |
| **Fihury** (beacon) | G | Allies within `CONFIG.help.fihury.radiusM`; sworn brothers from anywhere | G starts a kindling ritual of `CONFIG.help.fihury.ritualSec`: embers gather, the hero raises their arms. Then the flame grows from a spark over `CONFIG.help.fihury.ignitionSec`. The beacon burns out after `CONFIG.help.fihury.lifeSec` |
| **Pobratymstvo** (sworn brothers) | none (passive) | The first `CONFIG.help.answer.swornCount` allies by index | Answer delay is `CONFIG.help.answer.swornBaseSec` |
| **Toloka** (communal aid) | none (passive) | Any allies, once enough have arrived | After `CONFIG.help.toloka.minAnswers` answers, a boon of `CONFIG.help.toloka.damageMult` runs for `CONFIG.help.toloka.boonSec` |
| **Universal** (decree) | H | Parked, not in the code | See Parked |

One ritual at a time. Answers arrive after `CONFIG.help.answer.baseSec` plus distance times `CONFIG.help.answer.perMeterSec`. An answer is set once and never moves.

## Parked: H decree (universal)

Removed from the code for now. The idea was a formal Hetman decree: every ally answers regardless of distance, with a per-squad cooldown and a short open window. It was not a teleport. Allies would still walk in with the same delay rule. Open question: should the decree feel like a portal (allies appear at the hero's side) or a walk-in? Decide that before bringing H back.

## Where it lives

| Piece | Path |
| --- | --- |
| Pure rules (board, answers, toloka) | `apps/game/src/help/helpRequests.ts` |
| Glue: board, visuals, feedback, squad | `apps/game/src/help/helpController.ts` |
| World visuals (beacon flame, answer ring) | `apps/game/src/help/helpVisuals.ts` |
| Toast and sound | `apps/game/src/help/helpFeedback.ts` |
| Self-check | `pnpm --filter @peak/game check-help` |

Visuals and sounds reuse shipped assets (the order-hold bark and the UI click). No new audio is shipped with this feature.

## Open

- Allies do not walk to a beacon yet. The ally brain has no point-target order; it needs a rally order (see `ai/hostOrders.ts`).
- The arena has no squad, so nothing answers in practice. Spawn a squad in the arena first.
- The toloka boon is computed but not applied to damage yet.
- Visuals sit at ground height 0. The arena is flat, so this is fine here; hills need a height sampler.
- Answer rings do not distinguish sworn from non-sworn allies yet.
- Strings are English placeholders; Ukrainian copy goes in `HELP_STRINGS`.
