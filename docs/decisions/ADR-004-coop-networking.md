# ADR-004: Co-op networking model

- **Status:** Accepted
- **Date:** 2026-12-24

## Decision

Invite-only Colyseus rooms on a Node server (`apps/api`). Each client owns its hero's movement; the server clamps and replicates it. Shared gameplay (hits, HP, hostiles) is server-authoritative when added. Versions are pinned in [ADR-001](./ADR-001-tech-stack.md); rules live in [future-multiplayer](../architecture/future-multiplayer.md).

## Consequences

- No input lag and no rewrite of the hero controller for co-op.
- A modified client can cheat its own position. PvP would need server-simulated movement.
- Server-side combat needs the simulation separated from the three.js visuals first.
