import * as THREE from 'three';
import { temperPlasterMaterials } from '../assets/loadGltf';
import { tintPropClone } from '../assets/propTint';
import { sampleHeight } from '../world/landform';
import { placeObject, type PlaceObjectDeps, type PlacedObject } from '../objects/placeObject';
import { LAB_TOWN_BUILDING_OBJECT, LAB_TOWN_PROP_OBJECT } from '../objects/labKinds';
import type { LabTown } from './config';

/**
 * Library buildings and cover props for the lab town. Buildings seat on the ground and block;
 * cover props break per their def (the castle kit passes `breakable: false`). Each piece is tinted by its slot.
 */
export async function placeLabTown(
  deps: PlaceObjectDeps,
  town: LabTown,
  opts: { breakable?: boolean } = {},
): Promise<PlacedObject[]> {
  const root = new THREE.Group();
  root.name = 'labTown';
  deps.parent.add(root);
  const townDeps: PlaceObjectDeps = { ...deps, parent: root, sampler: deps.sampler ?? { sampleHeight } };

  let slot = 0;
  const dress = (plaster: boolean) => (model: THREE.Object3D) => {
    // Plaster walls match the fort's cabins and tower.
    if (plaster) temperPlasterMaterials(model);
    tintPropClone(model, slot++);
  };
  const out: PlacedObject[] = [];
  for (const b of town.buildings) {
    out.push(
      await placeObject(townDeps, LAB_TOWN_BUILDING_OBJECT[b.kind], b, {
        breakable: false,
        colliderBounds: b.kind === 'well' ? undefined : 'building',
        dress: dress(b.kind === 'well' || b.kind === 'watchtower'),
      }),
    );
  }
  for (const p of town.props) {
    out.push(await placeObject(townDeps, LAB_TOWN_PROP_OBJECT[p.kind], p, { breakable: opts.breakable, dress: dress(false) }));
  }
  return out;
}
