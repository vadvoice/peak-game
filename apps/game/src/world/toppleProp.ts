/**
 * Topple archetype: a rigid prop struck until its HP is gone, then it swings about
 * a base hinge away from the hitter and rests. No chunks, no runtime slicing.
 */
import * as THREE from 'three';
import { CONFIG, SCALE_TABLE } from '@peak/game-config';
import { NO_HIT, type Damageable, type HitResult, type MeleeHit, type SmashBounds } from '../combat/melee';
import { hingeAxisFromFallDir, normalizeFallDir } from './fellTree';
import { collectFlashMaterials } from './hitPresentation';

export type ToppleState = 'intact' | 'damaged' | 'falling' | 'settled';

/** Largest step integrated at once, so a long frame cannot blow the spring up. */
const MAX_STEP_SEC = 1 / 30;

const _box = new THREE.Box3();
const _centre = new THREE.Vector3();

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function maxHpFor(rowId: string): number {
  const entry = SCALE_TABLE.colliders[rowId];
  if (!entry?.destructible || !(entry.hp! > 0)) {
    throw new Error(`toppleProp: bad scale-table row ${rowId}`);
  }
  return entry.hp!;
}

export type CreateToppleOptions = {
  id: string;
  /** The prop, already placed in `parent` space. Reparented under the hinge pivot. */
  root: THREE.Object3D;
  parent: THREE.Object3D;
  /** scale-table.json collider row with `destructible: true` and `hp`. */
  rowId: string;
  /** World-space hinge. Default: bottom centre of the root's bounds. */
  hinge?: THREE.Vector3;
};

export type ToppleProp = Damageable & {
  readonly id: string;
  readonly pivot: THREE.Group;
  readonly maxHp: number;
  readonly state: ToppleState;
  update: (dt: number) => void;
  reset: () => void;
};

export function createToppleProp(opts: CreateToppleOptions): ToppleProp {
  const { id, root, parent, rowId } = opts;
  const maxHp = maxHpFor(rowId);

  let hinge = opts.hinge;
  if (!hinge) {
    _box.setFromObject(root);
    _box.getCenter(_centre);
    hinge = new THREE.Vector3(_centre.x, _box.min.y, _centre.z);
  }
  const pivot = new THREE.Group();
  pivot.name = `topple-${id}`;
  parent.add(pivot);
  pivot.position.copy(parent.worldToLocal(hinge.clone()));
  pivot.updateMatrixWorld(true);
  pivot.attach(root);

  _box.setFromObject(root);
  const smash: SmashBounds = {
    minX: _box.min.x,
    maxX: _box.max.x,
    minY: _box.min.y,
    maxY: _box.max.y,
    minZ: _box.min.z,
    maxZ: _box.max.z,
  };
  const centre = { x: (smash.minX + smash.maxX) * 0.5, y: (smash.minY + smash.maxY) * 0.5, z: (smash.minZ + smash.maxZ) * 0.5 };
  const flashMaterials = collectFlashMaterials(root, { distinct: true });

  let hp = maxHp;
  let state: ToppleState = 'intact';
  let theta = 0;
  let omega = 0;
  const axis = new THREE.Vector3(0, 0, 1);

  const finishSettle = (): void => {
    theta = CONFIG.destructionPilot.topple.limitRad;
    omega = 0;
    state = 'settled';
    pivot.quaternion.setFromAxisAngle(axis, theta);
  };

  const startFall = (hit: MeleeHit): void => {
    const [dx, dz] = normalizeFallDir(hit.dirX, hit.dirZ);
    axis.copy(hingeAxisFromFallDir(dx, dz));
    state = 'falling';
    theta = 0;
    omega = CONFIG.destructionPilot.collapseDrop.toppleRadS;
    if (prefersReducedMotion()) finishSettle();
  };

  return {
    id,
    pivot,
    maxHp,
    team: 'neutral',
    flashMaterials,
    get state() {
      return state;
    },
    get alive() {
      return state === 'intact' || state === 'damaged';
    },
    position: () => ({ ...centre }),
    smashBounds: () => (state === 'intact' || state === 'damaged' ? smash : null),
    takeHit(hit: MeleeHit): HitResult {
      if (hit.damage <= 0) return NO_HIT;
      if (state !== 'intact' && state !== 'damaged') return NO_HIT;
      hp = Math.max(0, hp - hit.damage);
      if (hp > 0) {
        state = 'damaged';
        return { hit: true, killed: false };
      }
      startFall(hit);
      return { hit: true, killed: true, propBreak: true };
    },
    update(dt: number) {
      if (state !== 'falling') return;
      // Semi-implicit Euler: spin first, then angle, so the spring stays stable.
      const h = Math.min(dt, MAX_STEP_SEC);
      const T = CONFIG.destructionPilot.topple;
      omega += (-T.stiffness * (theta - T.limitRad) - T.damping * omega) * h;
      theta += omega * h;
      if (theta >= T.limitRad) {
        // Hard stop at the limit: the prop lies on the ground.
        theta = T.limitRad;
        omega = 0;
      }
      pivot.quaternion.setFromAxisAngle(axis, theta);
      if (Math.abs(theta - T.limitRad) < T.sleepRad && Math.abs(omega) < T.sleepRadS) {
        finishSettle();
      }
    },
    reset() {
      hp = maxHp;
      state = 'intact';
      theta = 0;
      omega = 0;
      pivot.quaternion.identity();
    },
  };
}
