import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { billboardInstanced, softPuffTexture } from './softSprites';

/**
 * Support-action feedback: horn blast and buff aura, interact glow, and a fixed sparkle pool.
 * Visuals only. The caller decides when each event happens; every pool is fixed size and
 * the per-frame path writes into preallocated objects.
 */

export type SupportFx = {
  /** Horn: two sound-wave rings on the ground at the hero, plus a banner glow at standard height. `groundY` is the hero's feet. */
  hornBlast: (x: number, groundY: number, z: number) => void;
  /** Buff aura ring that follows `feet()` for `durationSec` (pass the buff length). */
  hornAura: (feet: () => { x: number; y: number; z: number }, durationSec: number) => void;
  /** Soft glow on the ground under the interact target. Call every frame while a target exists. */
  setInteractHint: (x: number, groundY: number, z: number) => void;
  clearInteractHint: () => void;
  update: (dt: number) => void;
  dispose: () => void;
};

const TAU = Math.PI * 2;
const GOLD = 0xffd27a;

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

/** Flat soft-additive material; `map` is optional. */
function additive(color: number, map: THREE.Texture | null = null): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    map,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

export function createSupportFx(scene: THREE.Scene): SupportFx {
  const C = CONFIG.visualSupport;

  const place = <T extends THREE.Object3D>(obj: T): T => {
    obj.raycast = () => {};
    obj.userData.skipCameraCollision = true;
    obj.visible = false;
    scene.add(obj);
    return obj;
  };

  // Sound-wave rings: two slots, the second starts `ringGapSec` later.
  const ringGeo = new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2);
  const rings = [0, 1].map(() => ({
    mesh: place(new THREE.Mesh(ringGeo, additive(0xffe3a0))),
    age: 0,
    delay: 0,
    active: false,
  }));

  // Banner glow: one upright sprite at standard height.
  const bannerMat = new THREE.SpriteMaterial({
    map: softPuffTexture(),
    color: GOLD,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const banner = place(new THREE.Sprite(bannerMat));
  let bannerAge = -1;
  let bannerBaseY = 0;

  // Buff aura: flat ring at the hero's feet, lives for the buff length.
  const auraGeo = new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2);
  const auraMat = additive(GOLD);
  const aura = place(new THREE.Mesh(auraGeo, auraMat));
  let auraFeet: (() => { x: number; y: number; z: number }) | null = null;
  let auraAge = 0;
  let auraLife = 0;

  // Interact hint: soft disc on the ground under the target.
  const hintMat = additive(GOLD, softPuffTexture());
  const hint = place(new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), hintMat));
  hint.scale.setScalar(C.interact.glowRadiusM * 2);
  let hintOn = false;
  let clock = 0;

  return {
    hornBlast(x, groundY, z) {
      rings[0]!.delay = 0;
      rings[1]!.delay = C.horn.ringGapSec;
      for (const r of rings) {
        r.age = 0;
        r.active = true;
        r.mesh.position.set(x, groundY + 0.05, z);
      }
      bannerAge = 0;
      bannerBaseY = groundY + C.horn.bannerHeightM;
      banner.position.set(x, bannerBaseY, z);
    },

    hornAura(feet, durationSec) {
      auraFeet = feet;
      auraAge = 0;
      auraLife = Math.max(0.1, durationSec);
    },

    setInteractHint(x, groundY, z) {
      hintOn = true;
      hint.visible = true;
      hint.position.set(x, groundY + 0.04, z);
    },

    clearInteractHint() {
      hintOn = false;
      hint.visible = false;
    },

    update(dt) {
      clock += dt;

      for (const r of rings) {
        if (!r.active) continue;
        r.age += dt;
        const t = (r.age - r.delay) / C.horn.ringLifeSec;
        if (t >= 1) {
          r.active = false;
          r.mesh.visible = false;
        } else if (t < 0) {
          r.mesh.visible = false;
        } else {
          r.mesh.visible = true;
          r.mesh.scale.setScalar(THREE.MathUtils.lerp(0.6, C.horn.ringMaxRadiusM, easeOutCubic(t)));
          (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - t);
        }
      }

      if (bannerAge >= 0) {
        bannerAge += dt;
        const t = bannerAge / C.horn.bannerLifeSec;
        if (t >= 1) {
          bannerAge = -1;
          banner.visible = false;
        } else {
          banner.visible = true;
          banner.position.y = bannerBaseY + 0.4 * t;
          banner.scale.set(1.4, 2.2, 1);
          bannerMat.opacity = 0.9 * Math.sin(Math.PI * t);
        }
      }

      if (auraFeet) {
        auraAge += dt;
        if (auraAge >= auraLife) {
          auraFeet = null;
          aura.visible = false;
        } else {
          const f = auraFeet();
          aura.visible = true;
          aura.position.set(f.x, f.y + 0.05, f.z);
          const fade = Math.min(1, auraAge / 0.25) * Math.min(1, (auraLife - auraAge) / 0.8);
          aura.scale.setScalar(C.horn.auraRadiusM * (1 + 0.06 * Math.sin(auraAge * 9)));
          auraMat.opacity = 0.6 * fade;
        }
      }

      if (hintOn) hintMat.opacity = C.interact.glowAlpha * (0.65 + 0.35 * Math.sin(clock * 5));
    },

    dispose() {
      for (const r of rings) scene.remove(r.mesh);
      scene.remove(banner);
      scene.remove(aura);
      scene.remove(hint);
      ringGeo.dispose();
      auraGeo.dispose();
      hint.geometry.dispose();
      for (const r of rings) (r.mesh.material as THREE.Material).dispose();
      bannerMat.dispose();
      auraMat.dispose();
      hintMat.dispose();
    },
  };
}

export type SparkBurst = {
  /** Emit `count` sparks at a point; the oldest slots are recycled when the pool is full. */
  burst: (x: number, y: number, z: number, count: number, lifeSec: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
};

/**
 * One InstancedMesh of billboarded soft dots (same path as the juice sparks). Sparks rise,
 * fall under light gravity and shrink to nothing over their life. Writes only while alive.
 */
export function createSparkBurst(
  scene: THREE.Scene,
  capacity: number,
  color: number,
  sizeM: number,
): SparkBurst {
  const mat = new THREE.MeshBasicMaterial({
    color,
    map: softPuffTexture(),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  billboardInstanced(mat);
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.userData.skipCameraCollision = true;
  scene.add(mesh);

  const px = new Float32Array(capacity);
  const py = new Float32Array(capacity);
  const pz = new Float32Array(capacity);
  const vx = new Float32Array(capacity);
  const vy = new Float32Array(capacity);
  const vz = new Float32Array(capacity);
  const life = new Float32Array(capacity);
  const maxLife = new Float32Array(capacity);
  let cursor = 0;
  let dirty = false;

  const m = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const quat = new THREE.Quaternion();

  return {
    burst(x, y, z, count, lifeSec) {
      for (let k = 0; k < count; k++) {
        const i = cursor;
        cursor = (cursor + 1) % capacity;
        const a = Math.random() * TAU;
        const out = 0.4 + Math.random() * 1.2;
        px[i] = x;
        py[i] = y;
        pz[i] = z;
        vx[i] = Math.cos(a) * out;
        vy[i] = 0.8 + Math.random() * 1.6;
        vz[i] = Math.sin(a) * out;
        life[i] = lifeSec;
        maxLife[i] = lifeSec;
      }
      dirty = true;
    },

    update(dt) {
      if (!dirty) return;
      let live = false;
      for (let i = 0; i < capacity; i++) {
        let s = 0;
        if (life[i]! > 0) {
          life[i] = Math.max(0, life[i]! - dt);
          px[i] = px[i]! + vx[i]! * dt;
          py[i] = py[i]! + vy[i]! * dt;
          pz[i] = pz[i]! + vz[i]! * dt;
          vy[i] = vy[i]! - 2.5 * dt;
          if (life[i]! > 0) {
            s = sizeM * (life[i]! / maxLife[i]!);
            live = true;
          }
        }
        pos.set(px[i]!, py[i]!, pz[i]!);
        scl.set(s, s, s);
        m.compose(pos, quat, scl);
        mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate = true;
      dirty = live;
    },

    dispose() {
      scene.remove(mesh);
      mesh.dispose();
      mat.dispose();
    },
  };
}
