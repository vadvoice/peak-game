import type { ObjectId } from '@peak/game-config';
import type { LabCastleKind, LabCastlePiece } from '@peak/scenarios';
import { placeObject, type PlaceObjectDeps, type PlacedObject } from '../objects/placeObject';

/** Castle kit unit per piece kind (library ids in structures.ts). */
const CASTLE_OBJECT = {
  straight: 'castle_wall_straight',
  corner: 'castle_wall_corner',
  gate: 'castle_wall_gate',
  tower: 'castle_tower_square',
} satisfies Record<LabCastleKind, ObjectId>;

/** Lab castle ring: non-breakable solids placed through the library (no debris, no breakage). */
export async function placeLabCastle(deps: PlaceObjectDeps, pieces: readonly LabCastlePiece[]): Promise<PlacedObject[]> {
  const out: PlacedObject[] = [];
  for (const p of pieces) {
    // A gate's jambs block; the passage between them stays open for the hero.
    out.push(await placeObject(deps, CASTLE_OBJECT[p.kind], p, { breakable: false, colliderBounds: p.kind === 'gate' ? 'doorway' : undefined }));
  }
  return out;
}
