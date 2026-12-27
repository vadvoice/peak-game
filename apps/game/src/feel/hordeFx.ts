import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { createParticlePool } from './CombatJuice';
import { FRAMES, makeArcTexture, type Shape } from './slashArc';

/** Enemy swings use the two shapes that read as a blade sweep (no spin). */
type StrikeShape = Exclude<Shape, 'spin'>;
import { softPuffTexture } from './softSprites';
import { sampleWeaponBladeWorld, type WeaponBlade } from '../units/weapon';

/**
 * Horde feedback: hostile death (dust ring and blood flecks), the alert marker when a hostile
 * notices the party, the red lunge streak, the steel strike arc on a hostile blade, and the ally
 * downed puff. Every effect is a slot in a
 * fixed pool created at boot; nothing allocates per hit. One shared cap (`maxLiveFx`) decides
 * what gets skipped in a big fight: alert markers go first, then flecks, then the death ring.
 */
export type HordeFx = {
  /** Hostile killed: `y` is the feet. `dirX/dirZ` is the blow direction (unit XZ). */
  death: (x: number, y: number, z: number, dirX: number, dirZ: number) => void;
  /** Hostile went duty → alert (the party was noticed). `y` is the feet. */
  alert: (x: number, y: number, z: number) => void;
  /** Ally went down (feet position). */
  allyDown: (x: number, y: number, z: number) => void;
  /** Call every frame while a hostile lunges (on = true), and once with on = false when it stops. */
  lunge: (id: number, x: number, y: number, z: number, fx: number, fz: number, on: boolean) => void;
  /** Hostile blade sweep: a steel crescent that follows the blade for `strikeArcLifeSec`. */
  strike: (shape: StrikeShape, mirror: boolean, blade: WeaponBlade) => void;
  /** Advances every pool. `facing` is the camera quaternion so quads face the viewer. */
  update: (dt: number, facing: THREE.Quaternion) => void;
  clear: () => void;
  dispose: () => void;
};

const DUST = new THREE.Color(0xb8a68a);
const BLOOD_DARK = new THREE.Color(0x6e0c0c);
const BLOOD_BRIGHT = new THREE.Color(0xa61b1b);
const ALERT = new THREE.Color(0xffb84a);

const PUFF_DRAG = 3;
const FLECK_DRAG = 1.2;
const FLECK_GRAVITY = 9;
const MARK_DRAG = 4;

// Scratch for the strike arcs: no allocation per frame.
const _grip = new THREE.Vector3();
const _tip = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _roll = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);

type StrikeSlot = {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  texes: Record<StrikeShape, THREE.Texture>;
  shape: StrikeShape;
  mirror: boolean;
  blade: WeaponBlade | null;
  /** Seconds since the sweep started; < 0 when idle. */
  t: number;
};

let current: HordeFx | null = null;

/** The live horde FX, or null before bootstrap / after dispose. Call sites use `?.`. */
export function currentHordeFx(): HordeFx | null {
  return current;
}

/** White "!" with a dark outline, drawn once. The pool tints it. */
function alertTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  // Outline pass first (wider), then the white glyph on top.
  const glyph = (stroke: boolean): void => {
    ctx.fillStyle = stroke ? 'rgba(40,12,0,0.9)' : '#ffffff';
    const w = stroke ? 14 : 8;
    const top = stroke ? 6 : 10;
    ctx.fillRect(32 - w / 2, top, w, stroke ? 40 : 36);
    ctx.beginPath();
    ctx.arc(32, 52, stroke ? 7 : 5, 0, Math.PI * 2);
    ctx.fill();
  };
  glyph(true);
  glyph(false);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Red streak: transparent at the back (v=1), strongest at the front (v=0), soft at the sides. */
function streakTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const along = ctx.createLinearGradient(0, 0, 0, 64);
  along.addColorStop(0, 'rgba(255,255,255,0)');
  along.addColorStop(1, 'rgba(255,255,255,1)');
  ctx.fillStyle = along;
  ctx.fillRect(0, 0, 32, 64);
  ctx.globalCompositeOperation = 'destination-in';
  const side = ctx.createLinearGradient(0, 0, 32, 0);
  side.addColorStop(0, 'rgba(0,0,0,0)');
  side.addColorStop(0.5, 'rgba(0,0,0,1)');
  side.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = side;
  ctx.fillRect(0, 0, 32, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const reducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  !!window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function createHordeFx(scene: THREE.Scene): HordeFx {
  const cfg = CONFIG.visualHorde;
  const cap = cfg.maxLiveFx;
  const off = reducedMotion();
  const quad = new THREE.PlaneGeometry(1, 1);

  const puffMat = new THREE.MeshBasicMaterial({
    map: softPuffTexture(),
    transparent: true,
    depthWrite: false,
  });
  const fleckMat = new THREE.MeshBasicMaterial({
    map: softPuffTexture(),
    transparent: true,
    depthWrite: false,
  });
  const markMat = new THREE.MeshBasicMaterial({
    map: alertTexture(),
    transparent: true,
    depthWrite: false,
  });
  const puffs = createParticlePool(quad, puffMat, cap, true);
  const flecks = createParticlePool(quad, fleckMat, cap, true);
  const marks = createParticlePool(quad, markMat, cap, true);
  for (const p of [puffs, flecks, marks]) {
    p.mesh.renderOrder = 2;
    scene.add(p.mesh);
  }

  // Lunge streaks: one flat quad per lunging hostile, up to chargeStreakMax.
  const streakGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const streakMat = new THREE.MeshBasicMaterial({
    color: cfg.chargeStreakColor,
    map: streakTexture(),
    transparent: true,
    opacity: cfg.chargeStreakOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const streaks: THREE.Mesh[] = [];
  const streakUsed: boolean[] = [];
  const streakAge: number[] = [];
  for (let i = 0; i < cfg.chargeStreakMax; i++) {
    const m = new THREE.Mesh(streakGeo, streakMat);
    m.visible = false;
    m.castShadow = false;
    m.receiveShadow = false;
    m.userData.skipCameraCollision = true;
    m.scale.x = cfg.chargeStreakWidthM;
    scene.add(m);
    streaks.push(m);
    streakUsed.push(false);
    streakAge.push(0);
  }
  const streakOwner = new Map<number, number>();

  // Strike arcs: a fixed pool, oldest one reused when all are busy. No DOM (headless) means no arcs.
  const strikeGeo = new THREE.PlaneGeometry(1, 1);
  const baseTex: Record<StrikeShape, THREE.CanvasTexture | null> = {
    slash: makeArcTexture('slash'),
    chop: makeArcTexture('chop'),
  };
  const strikes: StrikeSlot[] = [];
  if (baseTex.slash && baseTex.chop) {
    for (let i = 0; i < cfg.strikeArcPool; i++) {
      const texes: Record<StrikeShape, THREE.Texture> = {
        slash: baseTex.slash.clone(),
        chop: baseTex.chop.clone(),
      };
      const mat = new THREE.MeshBasicMaterial({
        color: cfg.strikeArcColor,
        map: texes.slash,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(strikeGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 14;
      mesh.raycast = () => {};
      mesh.userData.skipCameraCollision = true;
      scene.add(mesh);
      strikes.push({ mesh, texes, shape: 'slash', mirror: false, blade: null, t: -1 });
    }
  }
  const hideStrike = (s: StrikeSlot): void => {
    s.t = -1;
    s.blade = null;
    s.mesh.visible = false;
  };

  const total = (): number => puffs.live() + flecks.live() + marks.live();

  const api: HordeFx = {
    death(x, y, z, dirX, dirZ) {
      if (off) return;
      const n = cfg.deathPuffs;
      // Death ring: the most important piece, so it only yields at the hard cap.
      if (total() < cap) {
        for (let i = 0; i < n && total() < cap; i++) {
          const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
          const c = Math.cos(a);
          const s = Math.sin(a);
          const p = puffs.take();
          p.x = x + c * 0.2;
          p.y = y + 0.12;
          p.z = z + s * 0.2;
          const push = 1.4 + Math.random() * 0.8;
          p.vx = c * push + dirX * 0.6;
          p.vy = 0.35 + Math.random() * 0.35;
          p.vz = s * push + dirZ * 0.6;
          p.spin = Math.random() * Math.PI;
          p.spinRate = (Math.random() - 0.5) * 2;
          p.size = cfg.deathPuffSizeM * (0.8 + Math.random() * 0.4);
          p.age = 0;
          p.life = cfg.deathPuffLifeSec * (0.8 + Math.random() * 0.4);
          p.color.copy(DUST);
        }
      }
      if (total() >= cap * cfg.fleckShareOfCap) return;
      for (let i = 0; i < cfg.deathFlecks; i++) {
        const p = flecks.take();
        p.x = x;
        p.y = y + 0.9;
        p.z = z;
        const side = (Math.random() - 0.5) * 2.4;
        p.vx = dirX * (1.8 + Math.random() * 1.6) - dirZ * side;
        p.vy = 1.6 + Math.random() * 1.8;
        p.vz = dirZ * (1.8 + Math.random() * 1.6) + dirX * side;
        p.spin = Math.random() * Math.PI;
        p.spinRate = (Math.random() - 0.5) * 12;
        p.size = cfg.fleckSizeM * (0.7 + Math.random() * 0.6);
        p.age = 0;
        p.life = cfg.fleckLifeSec * (0.8 + Math.random() * 0.4);
        p.color.copy(Math.random() < 0.5 ? BLOOD_DARK : BLOOD_BRIGHT);
      }
    },
    alert(x, y, z) {
      if (off || total() >= cap * cfg.alertShareOfCap) return;
      const p = marks.take();
      p.x = x;
      p.y = y + cfg.alertHeightM;
      p.z = z;
      p.vx = 0;
      p.vy = 0.5;
      p.vz = 0;
      p.spin = 0;
      p.spinRate = 0;
      p.size = cfg.alertSizeM;
      p.age = 0;
      p.life = cfg.alertLifeSec;
      p.color.copy(ALERT);
    },
    allyDown(x, y, z) {
      if (off || total() >= cap) return;
      for (let i = 0; i < cfg.allyDownPuffs; i++) {
        const a = Math.random() * Math.PI * 2;
        const p = puffs.take();
        p.x = x + Math.cos(a) * 0.25;
        p.y = y + 0.15;
        p.z = z + Math.sin(a) * 0.25;
        p.vx = Math.cos(a) * 0.7;
        p.vy = 0.3 + Math.random() * 0.2;
        p.vz = Math.sin(a) * 0.7;
        p.spin = 0;
        p.spinRate = 0;
        p.size = cfg.deathPuffSizeM * 0.75;
        p.age = 0;
        p.life = cfg.deathPuffLifeSec;
        p.color.copy(DUST);
      }
    },
    lunge(id, x, y, z, fx, fz, on) {
      const slot = streakOwner.get(id);
      if (!on || off) {
        if (slot === undefined) return;
        streaks[slot]!.visible = false;
        streakUsed[slot] = false;
        streakOwner.delete(id);
        return;
      }
      let i = slot;
      if (i === undefined) {
        i = streakUsed.indexOf(false);
        if (i < 0) return;
        streakUsed[i] = true;
        streakAge[i] = 0;
        streakOwner.set(id, i);
      }
      // shortcut: flat streak, floats on steep slopes (same as groundDecals); upgrade with a terrain-following mesh.
      const m = streaks[i]!;
      const len = cfg.chargeStreakLenM;
      m.visible = true;
      m.position.set(x + fx * (0.3 + len / 2), y + 0.03, z + fz * (0.3 + len / 2));
      m.rotation.y = Math.atan2(fx, fz);
    },
    strike(shape, mirror, blade) {
      if (off || strikes.length === 0) return;
      const s =
        strikes.find((x) => x.t < 0) ?? strikes.reduce((a, b) => (b.t > a.t ? b : a));
      s.t = 0;
      s.shape = shape;
      s.mirror = mirror;
      s.blade = blade;
      s.mesh.material.map = s.texes[shape];
      s.mesh.visible = true;
    },
    update(dt, facing) {
      for (const s of strikes) {
        if (s.t < 0) continue;
        s.t += dt;
        const life = cfg.strikeArcLifeSec;
        if (s.t >= life || !s.blade) {
          hideStrike(s);
          continue;
        }
        const k = s.t / life;
        const tex = s.texes[s.shape];
        tex.offset.x = Math.min(FRAMES - 1, Math.floor(k * FRAMES)) / FRAMES;
        s.mesh.material.opacity = cfg.strikeArcOpacity * (1 - k);
        // Same placement as the hero arc: centred on the blade, rolled to its screen direction.
        sampleWeaponBladeWorld(s.blade, _grip, _tip);
        _mid.addVectors(_grip, _tip).multiplyScalar(0.5);
        s.mesh.position.copy(_mid);
        s.mesh.quaternion.copy(facing);
        _right.set(1, 0, 0).applyQuaternion(facing);
        _up.set(0, 1, 0).applyQuaternion(facing);
        _dir.subVectors(_tip, _grip);
        const roll = Math.atan2(_dir.dot(_up), _dir.dot(_right));
        s.mesh.quaternion.multiply(_roll.setFromAxisAngle(_zAxis, roll));
        const size = cfg.strikeArcSizeM;
        s.mesh.scale.set(s.mirror ? -size : size, size, 1);
      }
      puffs.update(dt, PUFF_DRAG, 0, facing);
      flecks.update(dt, FLECK_DRAG, FLECK_GRAVITY, facing);
      marks.update(dt, MARK_DRAG, 0, facing);
      // The streak sweeps out from the hostile, then holds full length while the lunge lasts.
      for (let i = 0; i < streaks.length; i++) {
        if (!streakUsed[i]) continue;
        streakAge[i] += dt;
        const grow = cfg.chargeStreakGrowSec;
        const k = grow > 0 ? Math.min(1, streakAge[i] / grow) : 1;
        streaks[i]!.scale.z = cfg.chargeStreakLenM * k;
      }
    },
    clear() {
      puffs.clear();
      flecks.clear();
      marks.clear();
      for (const m of streaks) m.visible = false;
      streakUsed.fill(false);
      streakOwner.clear();
      for (const s of strikes) hideStrike(s);
    },
    dispose() {
      for (const p of [puffs, flecks, marks]) {
        scene.remove(p.mesh);
        p.mesh.dispose();
      }
      for (const m of streaks) scene.remove(m);
      for (const s of strikes) {
        scene.remove(s.mesh);
        s.mesh.material.dispose();
        for (const t of Object.values(s.texes)) t.dispose();
      }
      strikeGeo.dispose();
      baseTex.slash?.dispose();
      baseTex.chop?.dispose();
      quad.dispose();
      streakGeo.dispose();
      // The soft puff texture is shared with other effects; only our own canvases are freed.
      puffMat.dispose();
      fleckMat.dispose();
      markMat.map?.dispose();
      markMat.dispose();
      streakMat.map?.dispose();
      streakMat.dispose();
      if (current === api) current = null;
    },
  };
  current = api;
  return api;
}
