import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { captureRestScale } from '../assets/loadGltf';
import { Spring1D } from '../feel/springUtils';
import { shareTintedMaterial } from '../units/weapon';

/** Hue offset every prop flash has always used (lab and destructible props). */
const SHARED_FLASH_HUE = 0.1;

const _wobbleEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _wobbleQuat = new THREE.Quaternion();
const _blow = new THREE.Vector3();
const _invRest = new THREE.Quaternion();
const _dirty = new THREE.Color();

/**
 * Flash and tint materials for a prop root. `distinct` clones each standard material once,
 * so canopy and bark flash apart; otherwise every mesh shares one tinted clone.
 */
export function collectFlashMaterials(
  root: THREE.Object3D,
  opts: { distinct?: boolean } = {},
): THREE.MeshStandardMaterial[] {
  if (opts.distinct) return collectDistinctMaterials(root);

  let mats = shareTintedMaterial(root, SHARED_FLASH_HUE);
  if (mats.length > 0) return mats;

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const src = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const color =
      src && 'color' in src && src.color instanceof THREE.Color
        ? src.color.clone()
        : new THREE.Color(0x8b6914);
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05 });
    mat.emissive = new THREE.Color(0x000000);
    obj.material = mat;
  });
  mats = shareTintedMaterial(root, SHARED_FLASH_HUE);
  return mats.length > 0 ? mats : [new THREE.MeshStandardMaterial({ color: 0x8b6914 })];
}

function collectDistinctMaterials(root: THREE.Object3D): THREE.MeshStandardMaterial[] {
  const map = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  const out: THREE.MeshStandardMaterial[] = [];
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const srcList = Array.isArray(obj.material) ? obj.material : [obj.material];
    const next: THREE.Material[] = [];
    for (const src of srcList) {
      if (!(src instanceof THREE.MeshStandardMaterial)) {
        next.push(src);
        continue;
      }
      let clone = map.get(src);
      if (!clone) {
        clone = src.clone();
        clone.emissive = clone.emissive?.clone?.() ?? new THREE.Color(0x000000);
        map.set(src, clone);
        out.push(clone);
      }
      next.push(clone);
    }
    obj.material = next.length === 1 ? next[0]! : next;
  });
  return out;
}

export type HitInput = {
  dirX: number;
  dirZ: number;
  /** HP after the blow; the caller only sends non-fatal hits (hp > 0). */
  hp: number;
  maxHp: number;
};

export type HitPresentation = {
  /** Non-fatal hit: squash on the blow axis, wobble, damage tint. */
  hit: (input: HitInput) => void;
  /** Squash to the break pose over `sec`, then call `onDone` once. */
  breakSquash: (sec: number, onDone: () => void) => void;
  /** Advance the spring and timers. Cheap no-op while idle. */
  update: (dt: number) => void;
  isActive: () => boolean;
  /** Cancel wobble and break, restore rest scale (and rotation when wobbling). */
  reset: () => void;
};

export type HitPresentationOptions = {
  root: THREE.Object3D;
  /** Materials that take the damage tint (from `collectFlashMaterials`). Colour is captured at creation. */
  flashMaterials: THREE.MeshStandardMaterial[];
  /**
   * Tilt wobble on hits. Off where another system already owns the root's rotation
   * (lab barrels: PropRock), so two writers do not fight over it.
   */
  wobble: boolean;
};

/** Per-prop hit feedback: directional squash, wobble, HP damage tint, break squash. */
export function createHitPresentation(opts: HitPresentationOptions): HitPresentation {
  const { root, flashMaterials, wobble } = opts;
  const cfg = CONFIG.destructibles;
  const restScale = captureRestScale(root);
  const restQuat = root.quaternion.clone();
  const baseColors = flashMaterials.map((m) => m.color.clone());
  const squash = new Spring1D(0, cfg.hitSettleOmega);
  let axis: 'x' | 'z' = 'x';
  let wobbleLeft = 0;
  let breakLeft = 0;
  let onBreakDone: (() => void) | null = null;

  /** Blow axis in the rest frame: the dominant local X or Z. */
  const blowAxis = (dirX: number, dirZ: number): 'x' | 'z' => {
    _blow.set(dirX, 0, dirZ).applyQuaternion(_invRest.copy(restQuat).invert());
    return Math.abs(_blow.x) >= Math.abs(_blow.z) ? 'x' : 'z';
  };

  const tint = (hp: number, maxHp: number): void => {
    const mix = cfg.damageTintMix * (1 - hp / Math.max(1e-3, maxHp));
    _dirty.set(cfg.damageTintColor);
    for (let i = 0; i < flashMaterials.length; i++) {
      flashMaterials[i]!.color.copy(baseColors[i]!).lerp(_dirty, mix);
    }
  };

  const squashing = (): boolean => squash.value !== 0 || squash.velocity !== 0;

  return {
    hit({ dirX, dirZ, hp, maxHp }) {
      wobbleLeft = cfg.hitWobbleSec;
      // Impulse: start fully squashed, spring back to rest along the blow axis.
      squash.snap(1);
      squash.setTarget(0);
      axis = blowAxis(dirX, dirZ);
      tint(hp, maxHp);
    },

    breakSquash(sec, onDone) {
      breakLeft = sec;
      onBreakDone = onDone;
    },

    update(dt) {
      if (onBreakDone) {
        breakLeft -= dt;
        const u = Math.max(0, breakLeft / Math.max(1e-3, cfg.breakSquashMs / 1000));
        const s = 1 - u;
        const xz = 1 + (cfg.breakSquashXz - 1) * s;
        root.scale.set(
          restScale.x * xz,
          restScale.y * (1 + (cfg.breakSquashY - 1) * s),
          restScale.z * xz,
        );
        if (breakLeft <= 0) {
          const done = onBreakDone;
          onBreakDone = null;
          done();
        }
        return;
      }

      if (wobbleLeft <= 0 && !squashing()) return;

      wobbleLeft = Math.max(0, wobbleLeft - dt);
      if (wobble) {
        root.quaternion.copy(restQuat);
        if (wobbleLeft > 0) {
          const fade = wobbleLeft / cfg.hitWobbleSec;
          const phase = performance.now() * 0.001 * 42;
          _wobbleEuler.set(
            Math.sin(phase) * cfg.hitWobbleAmp * fade,
            0,
            Math.cos(phase * 1.3) * cfg.hitWobbleAmp * 0.85 * fade,
          );
          _wobbleQuat.setFromEuler(_wobbleEuler);
          root.quaternion.copy(restQuat).multiply(_wobbleQuat);
        }
      }

      if (squashing()) {
        squash.omega = cfg.hitSettleOmega;
        squash.update(dt);
        if (Math.abs(squash.value) < 1e-3 && Math.abs(squash.velocity) < 1e-3) {
          squash.snap(0);
          root.scale.copy(restScale);
        } else {
          // Push squash: shorten the blow axis, bulge the other horizontal axis; Y untouched.
          const along = 1 - cfg.hitSquashShare * squash.value;
          const across = 1 + cfg.hitSquashShare * cfg.hitBulgeShare * squash.value;
          root.scale.set(
            restScale.x * (axis === 'x' ? along : across),
            restScale.y,
            restScale.z * (axis === 'z' ? along : across),
          );
        }
      }
    },

    isActive: () => onBreakDone !== null || wobbleLeft > 0 || squashing(),

    reset() {
      onBreakDone = null;
      breakLeft = 0;
      wobbleLeft = 0;
      squash.snap(0);
      root.scale.copy(restScale);
      if (wobble) root.quaternion.copy(restQuat);
    },
  };
}
