# Glossary

Canonical names. Use these words in docs, code comments and commits; do not invent synonyms.

| Term | Meaning | Where it lives |
| --- | --- | --- |
| **Hetman** | The player's leader character and the top brotherhood rank title. Not the runtime type name. | Runtime type `MainCharacter`; rank in `CossackRank` (`@peak/contracts`) |
| **Kozak** | The brotherhood's starting rank (`CossackRank` default). Also the alternate hero model used by `?body=kozak`. | `@peak/contracts`; `/models/lab/Kozak.glb` |
| **Brotherhood** | The player's group of fighters, archers and mages (the squad). | [design/game-design](design/game-design.md) §1–2 |
| **Party** | Hetman plus allies, max 10 total. | `CONFIG.party` in `@peak/game-config` |
| **Ally / squad member** | A recruited unit that follows and fights under orders. | [ally matrix](animation/ally-animation-matrix.md) |
| **Rogue** | A villager promoted into the squad with `E`. Keeps the sword and full 1H pool. | [stages](stages.md) §4.4e |
| **Fighter / archer / mage** | Starting squad roles. Fighter = Knight with sword and round shield; archer = Ranger with bow; mage = Mage with staff. | `CONFIG.party.startRoles` |
| **Orders** | Form Up (`1`), Hold (`2`), Charge (`3`), Horn. Toggle again or Esc to clear. | [stages](stages.md) §4.5, [phase log](log/phase-log.md) |
| **Hostile archetype** | `shieldGuard`, `twoHandBrute`, `lightRaider`. | [hostile archetypes](systems/hostile-archetype-matrix.md) |
| **Fort duty** | Peace-time hostile posts and patrols (`duty` / `alert`). | [hostile duty](systems/hostile-duty-rules.md) |
| **Strip** | The single authored play path from hub to fort. | [stages](stages.md) §4.4, [world-gen](architecture/world-gen-contract.md) |
| **Hub / hire clearing / khutir** | The village at the south end of the strip; khutir = its irregular lots. Villages carry no legacy house; the lab house is the only house. | [settlements](architecture/settlement-build-rules.md) |
| **Maidan** | The open square in the hub's camp-to-fort walk. | [stages](stages.md) §4.4e |
| **Stage** | A build milestone with acceptance criteria (Stage 1, 2, 2b, 2c, 3a …). | [stages](stages.md) |
| **Phase (P0–P4)** | A named pass on the strip (scale, dress, identity, hub). Not the same as main-hero "Phase A/B" animation work. | [stages](stages.md) §4.4–4.4e |
| **Chunk** | A slice of a feature's work, e.g. Combat Hopak Chunk 1–3. | [phase log](log/phase-log.md) |
| **Juice** | Feedback that makes an action read: hit-stop, trauma, squash, dust, numbers. | [feel](design/feel.md) §1.6 |
| **Hit-stop** | A brief freeze of attacker and target on impact, by `hit.weight`. | `COMBAT_TUNING.juice` |
| **Life ring** | The ground ring that shows a hostile's HP. | [hostile archetypes](systems/hostile-archetype-matrix.md) |
| **Quality lock** | A doc that fixes the bar for new work in its area. Runtime uplift may trail it. | [animation principles](animation/animation-principles.md), [ground](art/ground-and-vegetation.md) |
| **LAW / TARGET** | In physics rules: LAW is binding now; TARGET is the aim not yet met. | [physics](systems/physics-and-navigation-rules.md) |
| **Solid** | A prop that blocks the player and has a fixed collider seated on the heightfield. | [physics](systems/physics-and-navigation-rules.md) §2 |
| **Rubble / chips / chaos budget / keg** | Destruction terms: frozen batched debris, cosmetic splinters, the shared per-frame break budget, and the explosive red barrel. Lab only. | [destruction pilot](destruction/pilot.md) |
| **Host playtest** | A person playing the build on their own machine. "Pending" means not done yet. | [phase log](log/phase-log.md) |
| **ADR** | Architecture decision record, numbered `ADR-NNN`. | [decisions](decisions/) |
| **Locked decision** | A resolved choice that needs a new ADR to reopen. | [locked decisions](decisions/locked-decisions.md) |
