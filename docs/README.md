# Docs — start here

Agents: read [../AGENTS.md](../AGENTS.md) first (current state and rules), then the doc for your area below. Terms: [GLOSSARY.md](GLOSSARY.md).

## Where each kind of fact lives

| Fact | Home |
| --- | --- |
| What a feature is and its status | [GDD.md](GDD.md) (index) |
| Design intent: loops, roster, lore | [design/game-design.md](design/game-design.md) |
| How actions should feel (juice, dash, locomotion) | [design/feel.md](design/feel.md) |
| Stack, performance budget, sources | [tech/stack-and-budgets.md](tech/stack-and-budgets.md) |
| Stage scope and acceptance criteria | [stages.md](stages.md) |
| Binding system rules (physics, fauna, hostiles, interact) | [systems/](systems/) |
| Animation rules and clip bindings | [animation/](animation/) |
| Art, audio, asset provenance | [art/](art/) (`asset-manifest.json` is the provenance file) |
| Destruction lab rules and results | [destruction/](destruction/) |
| Architecture, ports, world-gen, future plans | [architecture/](architecture/) |
| Binding technical choices (versions, layout) | [decisions/](decisions/) (ADR-NNN) |
| Locked product decisions | [decisions/locked-decisions.md](decisions/locked-decisions.md) |
| Dated history and pending playtests | [log/phase-log.md](log/phase-log.md) |
| Inspiration, not runtime | [references/](references/) |
| North star | [vision.md](vision.md) |

## Authoring rules

- **Rules and status never share a doc.** Rules, tunables and acceptance go in the system doc. "Playtest pending", "shipped on <date>" and results go in the phase log, and the status row in AGENTS.md is updated.
- **Never copy a tunable number into a doc.** Name the config key (`CONFIG.*`, `COMBAT_TUNING.*`) instead. Existing docs still carry some numbers; fold them into the config key as you touch each doc.
- **Section numbers (§) are stable.** Code comments cite them (`§1.6`, `§4.8c`). Keep the number when you rewrite a section, and move a section by its number.
- **One fact, one home.** Link to the home; do not restate it.
- **System doc template:**
  1. `Purpose`: one paragraph, what the system is for.
  2. `Rules`: binding statements. Mark binding rules LAW and targets TARGET where the system uses that split.
  3. `Tunables`: the config keys that drive it.
  4. `Status`: one line, linking to the phase log for detail.
  5. `Open questions`: what is still undecided.
- **Filenames:** `kebab-case.md`, except `ADR-NNN-*.md`.
- **Assets:** every shipped visual, audio or font gets a row in `art/asset-manifest.json`.
- **Inspiration** stays in `references/`. Nothing in `docs/` is imported by `apps/game/`.
