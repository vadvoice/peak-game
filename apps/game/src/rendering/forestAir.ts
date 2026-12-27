import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

export type ForestAir = {
  update: (
    dt: number,
    playerZ: number,
    sun: THREE.DirectionalLight,
    camera: THREE.PerspectiveCamera,
  ) => void;
  /** TOD swap — night sets opacity 0; day restores shaft tint. */
  setTod: (shaftOpacity: number, sunColor: number) => void;
  dispose: () => void;
};

type MoteSlot = {
  index: number;
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
};

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _sunDir = new THREE.Vector3();
const _look = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _shaftPos = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _sunNeg = new THREE.Vector3();
/** Mote matrix upload cadence (s); see update(). */
const MOTE_WRITE_S = 1 / 30;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Mid-strip only: cheap sun-aligned shaft quads + amber dust motes.
 * No real volumetrics — art-brief “warm-rimmed haze you can see.”
 */
export function createForestAir(scene: THREE.Scene): ForestAir {
  const {
    shaftCount,
    shaftOpacity,
    motePoolSize,
    forestAirMinZ,
    forestAirMaxZ,
    sunColor,
  } = CONFIG.lights;

  const reduced = prefersReducedMotion();
  if (reduced || (shaftCount <= 0 && motePoolSize <= 0)) {
    return { update() {}, setTod() {}, dispose() {} };
  }

  let liveShaftOpacity: number = shaftOpacity;

  const root = new THREE.Group();
  root.name = 'forestAir';
  scene.add(root);

  // --- Shafts ---
  // Soft falloff so beams read as volume, not hard quads (128² for smoother edges).
  const shaftCanvas = document.createElement('canvas');
  shaftCanvas.width = 128;
  shaftCanvas.height = 256;
  {
    const ctx = shaftCanvas.getContext('2d')!;
    const img = ctx.createImageData(128, 256);
    for (let y = 0; y < 256; y++) {
      const v = y / 255;
      const along = Math.sin(Math.PI * v);
      for (let x = 0; x < 128; x++) {
        const u = (x - 64) / 64;
        const across = Math.max(0, 1 - u * u);
        const a = Math.round(255 * along * across * across * across);
        const i = (y * 128 + x) * 4;
        img.data[i] = 255;
        img.data[i + 1] = 255;
        img.data[i + 2] = 255;
        img.data[i + 3] = a;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const shaftTex = new THREE.CanvasTexture(shaftCanvas);
  shaftTex.colorSpace = THREE.SRGBColorSpace;

  const shaftGeo = new THREE.PlaneGeometry(5.5, 52);
  shaftGeo.translate(0, -18, 0);
  const shaftMat = new THREE.MeshBasicMaterial({
    map: shaftTex,
    color: sunColor,
    transparent: true,
    opacity: shaftOpacity,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    fog: true,
  });
  const shafts: THREE.Mesh[] = [];
  const count = Math.min(12, Math.max(0, shaftCount));
  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(shaftGeo, shaftMat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 6;
    mesh.frustumCulled = false;
    mesh.visible = false;
    root.add(mesh);
    shafts.push(mesh);
  }

  // Seed XZ along path corridor mid-strip
  const shaftSeeds = shafts.map((_, i) => {
    const t = (i + 0.5) / Math.max(1, count);
    return {
      x: (i % 2 === 0 ? -1 : 1) * (4 + (i % 3) * 3.5),
      z: THREE.MathUtils.lerp(forestAirMinZ + 4, forestAirMaxZ - 4, t),
    };
  });

  // --- Motes ---
  const pool = Math.min(256, Math.max(0, motePoolSize));
  let moteMesh: THREE.InstancedMesh | null = null;
  const slots: MoteSlot[] = [];
  let moteCursor = 0;
  let emitAcc = 0;
  let moteWriteAcc = 0;
  /** Last anchor + sun direction the shaft transforms were built for (NaN = never). */
  const shaftKey = new Float64Array(6).fill(NaN);
  let moteMat: THREE.MeshBasicMaterial | null = null;
  const moteBaseOpacity = 0.5;
  let liveMoteOpacity = 1;

  if (pool > 0) {
    const moteGeo = new THREE.PlaneGeometry(0.12, 0.12);
    moteMat = new THREE.MeshBasicMaterial({
      color: sunColor,
      transparent: true,
      opacity: moteBaseOpacity,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: true,
    });
    moteMesh = new THREE.InstancedMesh(moteGeo, moteMat, pool);
    moteMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    moteMesh.frustumCulled = false;
    moteMesh.raycast = () => {};
    moteMesh.renderOrder = 7;
    moteMesh.count = pool;
    root.add(moteMesh);
    for (let i = 0; i < pool; i++) {
      slots.push({
        index: i,
        active: false,
        life: 0,
        maxLife: 1,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 0.1,
      });
      moteMesh.setMatrixAt(i, _mat.makeScale(0, 0, 0));
    }
    moteMesh.instanceMatrix.needsUpdate = true;
  }

  const takeSlot = (): MoteSlot | null => {
    if (!moteMesh || slots.length === 0) return null;
    for (let i = 0; i < slots.length; i++) {
      const candidate = slots[(moteCursor + i) % slots.length]!;
      if (!candidate.active) {
        moteCursor = (moteCursor + i + 1) % slots.length;
        return candidate;
      }
    }
    return null;
  };

  const writeMote = (slot: MoteSlot, opacityScale: number): void => {
    if (!moteMesh) return;
    _pos.set(slot.x, slot.y, slot.z);
    // Billboard-ish flat to camera later via yaw-only; cheap: face +Y slightly.
    _quat.identity();
    const s = slot.scale * opacityScale;
    _scale.set(s, s, 1);
    _mat.compose(_pos, _quat, _scale);
    moteMesh.setMatrixAt(slot.index, _mat);
  };

  const inForestBand = (z: number): boolean =>
    z >= forestAirMinZ && z <= forestAirMaxZ;

  return {
    update(dt, playerZ, sun, camera) {
      const active = inForestBand(playerZ);
      root.visible = active;
      if (!active) return;

      _sunDir.copy(sun.position).sub(sun.target.position);
      if (_sunDir.lengthSq() < 1e-8) {
        _sunDir.set(0.3, 0.8, 0.4);
      } else {
        _sunDir.normalize();
      }

      camera.getWorldDirection(_look);
      // Fade shafts when looking away (look · sunDir high when facing the disc).
      const towardSun = THREE.MathUtils.clamp(_look.dot(_sunDir), 0, 1);
      shaftMat.opacity = liveShaftOpacity * (0.2 + 0.8 * towardSun);

      _right.crossVectors(_sunDir, _up);
      if (_right.lengthSq() < 1e-8) _right.set(1, 0, 0);
      else _right.normalize();

      // Anchor shafts near the player so overlook / wander still get god-light.
      const px = sun.target.position.x;
      const pz = sun.target.position.z;
      const py = sun.target.position.y;
      // Transforms depend only on anchor + sun direction; recompute when those move.
      const poseChanged =
        px !== shaftKey[0] || py !== shaftKey[1] || pz !== shaftKey[2] ||
        _sunDir.x !== shaftKey[3] || _sunDir.y !== shaftKey[4] || _sunDir.z !== shaftKey[5];
      if (poseChanged) {
        shaftKey.set([px, py, pz, _sunDir.x, _sunDir.y, _sunDir.z]);
      }
      for (let i = 0; i < shafts.length; i++) {
        const mesh = shafts[i]!;
        if (poseChanged) {
          const seed = shaftSeeds[i]!;
          _shaftPos.set(px + seed.x, py + 12 + (i % 3) * 2.5, pz + seed.z * 0.35);
          mesh.position.copy(_shaftPos);
          // Align plane long axis with sun direction (hang from above).
          _sunNeg.copy(_sunDir).negate();
          mesh.quaternion.setFromUnitVectors(_down, _sunNeg);
          mesh.rotateOnAxis(_sunDir, (i * 0.7) % Math.PI);
        }
        mesh.visible = towardSun > 0.08;
      }

      if (!moteMesh || liveMoteOpacity <= 0.02) return;

      if (moteMat) moteMat.opacity = moteBaseOpacity * liveMoteOpacity;

      emitAcc += dt;
      while (emitAcc >= 0.08) {
        emitAcc -= 0.08;
        const slot = takeSlot();
        if (!slot) break;
        const seed = shaftSeeds[Math.floor(Math.random() * shaftSeeds.length)];
        const sx = seed?.x ?? 0;
        const sz = seed?.z ?? playerZ;
        slot.active = true;
        slot.maxLife = 2.2 + Math.random() * 2.4;
        slot.life = slot.maxLife;
        slot.x = sx + (Math.random() - 0.5) * 6;
        slot.z = sz + (Math.random() - 0.5) * 8;
        slot.y = sun.target.position.y + 1.2 + Math.random() * 6;
        slot.vx = _sunDir.x * 0.15 + (Math.random() - 0.5) * 0.08;
        slot.vy = -0.05 + Math.random() * 0.12;
        slot.vz = _sunDir.z * 0.15 + (Math.random() - 0.5) * 0.08;
        slot.scale = 0.08 + Math.random() * 0.14;
      }

      // Motes integrate every frame (CPU-cheap), but their matrices are only
      // written and uploaded at MOTE_WRITE_S: they drift ~0.15 m/s, so 30 Hz is invisible.
      moteWriteAcc += dt;
      const writeDue = moteWriteAcc >= MOTE_WRITE_S;
      if (writeDue) moteWriteAcc = 0;
      let dirty = false;
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i]!;
        if (!slot.active) continue;
        slot.life -= dt;
        if (slot.life <= 0) {
          slot.active = false;
          moteMesh.setMatrixAt(i, _mat.makeScale(0, 0, 0));
          dirty = true;
          continue;
        }
        const u = 1 - slot.life / slot.maxLife;
        slot.x += slot.vx * dt;
        slot.y += slot.vy * dt;
        slot.z += slot.vz * dt;
        if (writeDue) {
          const fade = u < 0.15 ? u / 0.15 : u > 0.75 ? (1 - u) / 0.25 : 1;
          writeMote(slot, fade * liveMoteOpacity);
          dirty = true;
        }
      }
      if (dirty) moteMesh.instanceMatrix.needsUpdate = true;
    },
    setTod(nextOpacity: number, nextSunColor: number) {
      liveShaftOpacity = nextOpacity;
      // Night zeros shafts; also hide amber dust.
      liveMoteOpacity = nextOpacity <= 0.02 ? 0 : 1;
      shaftMat.color.set(nextSunColor);
      shaftMat.opacity = nextOpacity;
      if (moteMat) {
        moteMat.color.set(nextSunColor);
        moteMat.opacity = moteBaseOpacity * liveMoteOpacity;
      }
    },
    dispose() {
      scene.remove(root);
      shaftGeo.dispose();
      shaftMat.dispose();
      shaftTex.dispose();
      if (moteMesh) {
        moteMesh.geometry.dispose();
        (moteMesh.material as THREE.Material).dispose();
      }
    },
  };
}
