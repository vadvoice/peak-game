# Kit placement rules

> **Owns:** how kit pieces (walls, gates, towers, trees) are placed, sized and turned, for the lab now and for world generation later.
> **Does not own:** the terrain under them ([world-gen-contract](./world-gen-contract.md)), the village roles ([settlement-build-rules](./settlement-build-rules.md)), or break behaviour ([destruction pilot](../destruction/pilot.md)).
> **Proof:** `apps/game/src/lab/placeLabCastle.test.ts` and `apps/game/src/lab/lab-layout.test.ts`.

## Size

1. **Footprint, not the point.** A piece's footprint is its native size times the `runtimeScale` of its scale-table row. Check spacing with footprints; a point check misses overlaps.
2. **Tower spans are exact.** The free span between two corner towers is the centre distance minus one tower footprint. Fill it with whole wall-piece footprints: `n` pieces need `n` × wall footprint.
3. **Clearance.** Keep at least one metre between any two placed objects and three metres inside the ground edge. Cannon piles and duty posts are exempt.

## Layout

4. **One ring, one kit family.** A ring uses one kit (Kenney Castle Kit for the castle units). Mixing families is a gap-filler only and is noted in the manifest.
5. **Ring sides.** Corners are towers, never wall pieces. Each side holds the pieces that fill its span. The gate takes the middle slot of its side.
6. **Gate side faces the hero.** In the lab, the gate is on the south (hero) side.
7. **Lane and bounds.** Nothing sits in the cannon lane, and every piece stays inside the lab ground.

## Facing

8. **Local front is −x.** A piece with `rotY` 0 faces −x. Its facing is `(−cos rotY, sin rotY)` on the x and z axes.
9. **Outward turn.** For an outward direction `(dx, dz)`, set `rotY = atan2(dz, −dx)`. Every wall on a side faces outward from the ring centre.
10. **Gate uses the same rule** as the walls on its side.

## Placement

11. **Library ids only.** Place every unit through `placeObject` by its library id, with the placement's `rotY`. Do not place model URLs directly.
12. **Non-breakable first.** Ring units start non-breakable. Breakable variants are a separate library entry, not a flag on the same one.

## When generating a world

- Generate the ring's centre and size first, from the footprints above, then the towers, then the pieces of each side.
- Pick the centre from free ground with the clearance in rule 3, not from a fixed grid.
- Apply the facing rules to every piece when placing it. Do not fix orientation after the fact.
