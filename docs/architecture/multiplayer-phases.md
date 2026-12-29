# Co-op: phases to bring the full game online

## Purpose

Co-op today moves heroes and nothing else. This doc maps what each system needs to become shared, and orders the work into phases with an exit gate each. It is a plan, not a rule set. Rules stay in [future-multiplayer](future-multiplayer.md); status goes in the phase log once a phase starts.

## Where co-op stands

- Server (`apps/api/src/coopRoom.ts`) clamps each hero's pose and replicates it. No world state, no combat, no time.
- Client (`apps/game/src/net/`) publishes the local hero and draws remote heroes as visual-only stand-ins: idle, run, or airborne from the pose. Remote heroes have no attack, dash, stamina, or hit reaction.
- The lab turns off hostiles and dummies in co-op (`coopNoCombatants`, `coop ? [] : dummies` in `apps/game/src/lab/boot.ts`). Destruction, the cannon, kegs, the house and the gun post run locally on every client, and nothing is shared.
- Only `lab.html` joins co-op. The strip, the overworld and the title are not wired.

## What blocks it

1. **The simulation runs in the browser and needs three.js and Rapier.** The hero controller (`player/mainCharacterController.ts`, about 2000 lines), hostiles (`units/enemy.ts`, about 1170), allies and squads (`units/squad.ts`, `allyMelee.ts`), and the destruction code (`world/debrisPool.ts`, `collapseWall.ts`, `fellTree.ts`) all drive scene objects and bodies directly. The server cannot run them as they are.
2. **Randomness is unseeded.** `Math.random` appears in about 50 files, including hit-variant picks in `combat/melee.ts` and debris spread in `world/debrisPool.ts`. Two clients given the same event produce different results.
3. **No shared clock.** Action start times and hit frames need a common timeline. Colyseus does not provide one here, and the remote view is already 100 ms behind (`CONFIG.net.interpDelayMs`).
4. **Hits are not authoritative.** The client owns its movement, so a hit claimed by a client has to be checked against the server's pose history. There is no pose history yet.
5. **No server-side navigation.** Hostile AI uses the strip's height sampler and ray queries. The strip needs baked colliders as data (roadmap item 4 in [future-multiplayer](future-multiplayer.md)).
6. **Cosmetic physics is not repeatable.** Debris bounces, rubble and chips depend on float order and the frame. Two clients will never match exactly.

## Decisions to hold

- **No lockstep.** Do not make clients run the same physics and compare. Debris and chips stay local and cosmetic. Only outcomes are shared: which prop broke, which pieces released, who was hit, HP.
- **Shared outcomes come from the server.** A break, a hit or a death is decided once on the server and sent as an event with a seed. Each client plays its own visuals from that seed.
- **Pure logic moves to a shared package.** `world/supportGraph.ts` is already pure TypeScript and can run on the server. Combat and AI math should follow the same rule and move to a `packages/sim` with no three.js or Rapier imports.
- **Movement stays owner-authoritative** for the local hero ([future-multiplayer](future-multiplayer.md), Authority). Hits on other things are checked by the server.
- **Break state is already the right shape.** Locked decision 11 in [pilot](../destruction/pilot.md) uses `id, hp, state, fallDir, seed`, which is what a server needs to own.

## Ownership table

Moved to the authority section of [future-multiplayer](future-multiplayer.md#ownership-by-system). Rules live there; this doc keeps the phases only.

## Phases

Each phase ends at a gate. Do not start the next one until the gate passes. Gate checks are proposed names; none exist yet.

### Phase 0: contracts and clock

- Write the ownership table into the rules doc (done: [future-multiplayer](future-multiplayer.md#ownership-by-system)), and move the protocol version rules into `packages/contracts`.
- Add a clock offset: the client pings the server and keeps a smoothed offset. Action start times and event times use the server timeline.
- Add a seeded random source for shared outcomes (one function, keyed by event id). Use it only for shared outcomes; leave cosmetic `Math.random` alone.
- Record the party cap. [future-multiplayer](future-multiplayer.md) asks whether it is 4 (`CONFIG.net.maxPlayers`) or 10 (`CONFIG.party`).
- **Gate 0:** protocol version bumps cleanly; a two-client test shows offset under a set bound; seeded source gives the same output for the same id on server and client.

### Phase 1: shared breakables (no server physics)

- Server owns the state of every breakable on the lab pad: trees, barrels, walls, house pieces, furniture, cannon body and gun post. State is the break record from decision 11.
- A client sends a hit on a prop as a request. The server checks range against the attacker's last known pose and applies the hit.
- On break, the server sends the event (id, direction, seed, start tick). Each client plays chunks and debris from the seed.
- Collapse: the server runs the pure support graph and releases the same islands for everyone.
- Late join and reconnect: the server sends the full set of break records, with elapsed time, so a new client shows the same wreck.
- Cosmetic debris, rubble and chips stay local.
- **Gate 1:** two clients see the same props break and the same walls fall; a third client joining late sees the same wreck; reset is shared.

### Phase 2: replicated actions and animation

- Send the hero's current action (attack string index, dash, block, sit, sprint) as an id plus a start tick, through the state so a late joiner sees it.
- Remote heroes play the same action machine as the local hero (`COMBO_MOVES`), so attacks look right on every screen.
- Remote hit reactions and knockdown use the same mechanism.
- Hit timing comes from the start tick, so the hit frame matches across clients within the interpolation delay.
- Stamina and berserk values are small fields on the player.
- **Gate 2:** remote heroes show attack strings, dash and sit with the right timing under the latency simulation (`COLYSEUS_LATENCY`). No remote hero stuck in a state.

### Phase 3: player combat authority

- Client hits on anything (props, dummies, hostiles, cannon) are requests checked by the server against a short pose history.
- Server keeps a rolling buffer of each hero's poses for the rewind window.
- Hero HP, downed, revive and death are server state. Hit-stop and vignette stay local.
- Friendly fire rule to decide with the owner: proposed none.
- **Gate 3:** a hit that lands on the attacker's screen is accepted or rejected the same way on the server; a downed hero is revived by a teammate; a modified client cannot hit from outside the clamp.

### Phase 4: hostiles on the server

This is the largest phase. The hostile AI and fight logic must run without three.js or Rapier.

- Move hostile logic (state machine, pack tactics, duty posts, patrol, melee timing) into `packages/sim`. Each step takes plain data: positions, states and collision queries. The client keeps the visuals.
- Start with the lab pad, where collision is a known layout of boxes. The strip waits for baked colliders as data (roadmap item 4).
- Server runs the hostile step on the fixed tick. Clients interpolate positions and play animation from the replicated state name and start tick.
- Hostile hits on heroes are server-decided and feed Phase 3 HP.
- **Gate 4:** on the lab pad, a fight with two heroes and a pack has the same outcome on both clients and the server; hostile counts and tick cost fit the budget at the room's full size.

### Phase 5: ballistics and chains

- Cannon state is server-owned (Phase 1). Each shot is a server event: origin, velocity, seed.
- Cannonball hits and keg chain blasts are resolved on the server. The server decides which kegs go and in what order.
- Visual trails and blasts stay local.
- **Gate 5:** a shot that hits a hero or a hostile has the same result on every client; keg chains run the same way for everyone.

### Phase 6: allies, Spirit of Revenge, and co-op UI

- Allies and squads follow the Phase 4 pattern: server runs orders and positions; clients show them.
- Spirit of Revenge: the owner summons; the server resolves the giant spirit's swings and wind hits. Its visuals stay local.
- Co-op panel and invite UI move to the title shell (roadmap item 5).
- **Gate 6:** an allied squad and a Spirit of Revenge fight work with four heroes present.

### Phase 7: hardening

- Load test at the room's full size, with hostiles and destruction running.
- Measure bandwidth per client per second and the server tick time against the fixed step.
- Run the latency simulation at several values. Test reconnect in the middle of a collapse.
- Decide what goes on the strip and the overworld, and when.
- **Gate 7:** the numbers are in the phase log; the host playtest on a LAN passes.

## Risks

- **Phase 4 is large and cuts across old code.** It touches the hostile AI, which has changed a lot. Keep the lab pad as the test bed and do not move the strip until Phase 4 passes its gate.
- **Hit validation with owner-authoritative movement.** A client can claim a hit from a short distance outside its real position. The pose-history check limits this to a small margin; PvP would need more.
- **Debris will look different on each screen.** That is accepted. If a player notices, the fix is to show the same event, not to sync physics.
- **Late join needs the full state.** Every system with a break, a cooldown or a fuse must be in the snapshot, or a late joiner sees a different world.
- **Party size is undecided.** Phase 4 cost depends on it.

## Open questions

- Party cap for co-op: `CONFIG.net.maxPlayers` (4) or the full party (`CONFIG.party`, 10).
- Friendly fire: none, or on for some attacks.
- Do fauna and livestock ever need to be shared? Proposed: no.
- Keep the owner-authoritative movement model through Phase 3, or move to server-simulated movement with prediction? Proposed: keep it; revisit only for PvP, which is out of scope.

## Status

Plan only. Nothing here is built. Start point: Phase 0.
