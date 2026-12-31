// Rocks and cliff pieces dressing the castle hill's foot band and the castle road (planned in castleSite/rocks.ts,
// through the lab site plan). This draws each planned stone: a kit model, stretched and leaned onto the slope,
// seated embedded in the ground. Reuses the rock kit the strip edge already ships.
import * as THREE from 'three';
import { CONFIG, Layers } from '@peak/game-config';
import type { RockPlan } from '@peak/scenarios';
import { loadGltf, temperStoneMaterials } from '../assets/loadGltf';
import type { PhysicsWorld } from '../physics/world';
import { addSeatedCollider, placeOnGround, seatOnHeightfield } from '../world/seatSolid';
import type { HeightSampler } from '../world/types';

/** Stone shapes from the existing rock kit, in the order the planner's `kit` index counts. No cube-like block: the lab's cliff block reads as a crate. */
const KITS = [
  '/models/nature/rock_largeA.glb',
  '/models/nature/rock_tallA.glb',
  '/models/nature/rock_tallC.glb',
  '/models/nature/rock_tallE.glb',
  '/models/nature/rock_tallG.glb',
  '/models/nature/rock_smallA.glb',
  '/models/nature/rock_smallB.glb',
  '/models/nature/cliff_large_rock.glb',
  '/models/nature/cliff_blockSlope_rock.glb',
];
const _up = new THREE.Vector3(0, 1, 0);

/** Ground normal at (x, z) from the sampler's slope over a 1.2 m span. */
function groundNormal(sampler: HeightSampler, x: number, z: number): THREE.Vector3 {
  const d = 0.6;
  const gx = (sampler.sampleHeight(x + d, z) - sampler.sampleHeight(x - d, z)) / (2 * d);
  const gz = (sampler.sampleHeight(x, z + d) - sampler.sampleHeight(x, z - d)) / (2 * d);
  return new THREE.Vector3(-gx, 1, -gz).normalize();
}

/** Adds the planned hill stones, standing on `sampler` (the lab site terrain). */
export async function addCastleHillRocks(
  physics: PhysicsWorld,
  scene: THREE.Scene,
  sampler: HeightSampler,
  rocks: readonly RockPlan[],
): Promise<THREE.Group> {
  const root = new THREE.Group();
  root.name = 'castleHillRocks';
  const gltfs = await Promise.all(KITS.map((url) => loadGltf(url)));

  for (const r of rocks) {
    const stone = gltfs[r.kit]!.scene.clone(true);
    // Wrapper takes the uniform height fit; the inner stone takes the stretch and lean, so neither undoes the other.
    const wrap = new THREE.Group();
    stone.scale.set(r.stretchX, 1, r.stretchZ);
    // Lean the stone onto the local ground normal, so its base follows the slope (short rocks are not pitched by
    // the seating code). The normal is taken in the wrapper frame, which turns by rotY below.
    const n = groundNormal(sampler, r.x, r.z);
    n.applyAxisAngle(_up, -r.rotY);
    stone.quaternion.setFromUnitVectors(_up, n);
    stone.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(_up, r.twist));
    wrap.add(stone);
    placeOnGround(wrap, root, { x: r.x, z: r.z, rotY: r.rotY, targetHeight: r.heightM });
    // Seat embedded on the slope, then sink a fraction of the stone's height, so no base hangs on the uphill side.
    seatOnHeightfield(wrap, sampler, 'embed');
    wrap.position.y -= CONFIG.castleSite.rockSinkFraction * r.heightM;
    wrap.updateMatrixWorld(true);
    addSeatedCollider(physics, wrap, Layers.GROUND, { colliderBounds: 'visible' });
  }
  temperStoneMaterials(root);
  scene.add(root);
  return root;
}
