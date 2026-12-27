import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import {
  sampleWeaponBladeWorld,
  type WeaponBlade,
} from '../units/weapon';

/**
 * Hero strike-window blade-tip smear.
 * Pooled ribbon from recent grip/tip samples; no texture, no ground sector.
 * Caller samples only the MainCharacter during the hit window.
 */

const SMEAR_POOL = 2;
const SMEAR_SAMPLES = 10;
const SMEAR_SAMPLE_M = 0.04;
const SMEAR_COLOR = 0xfff4e0;
const SMEAR_OPACITY = 0.72;
const SMEAR_TAIL = 0.28;
const VERTS = SMEAR_SAMPLES * 2;

export type BladeSmear = {
  setActive: (on: boolean) => void;
  /** Opacity multiplier, 0..1. Default 1; enemy tells ramp it with the windup. */
  setStrength: (k: number) => void;
  /** 0..1 finisher emphasis: brighter core, stronger opacity, longer fade. */
  setEmphasis: (k: number) => void;
  /** Record the current blade pose. Call each strike frame after the mixer. */
  sample: (blade: WeaponBlade | null) => void;
  update: (dt: number) => void;
  clear: () => void;
};

type SmearSlot = {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  pos: Float32Array;
  col: Float32Array;
  gx: Float32Array;
  gy: Float32Array;
  gz: Float32Array;
  tx: Float32Array;
  ty: Float32Array;
  tz: Float32Array;
  head: number;
  count: number;
  lastX: number;
  lastY: number;
  lastZ: number;
  fade: number;
  fadeLen: number;
  following: boolean;
  active: boolean;
};

const _grip = new THREE.Vector3();
const _tip = new THREE.Vector3();

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function tagVfx(obj: THREE.Object3D, renderOrder: number): void {
  // Left visible with an empty draw range, so frame one compiles the shader.
  obj.renderOrder = renderOrder;
  obj.raycast = () => {};
  obj.userData.skipCameraCollision = true;
}

function takeSlot(
  slots: SmearSlot[],
  cursor: number,
): { slot: SmearSlot; cursor: number } {
  const n = slots.length;
  for (let i = 0; i < n; i++) {
    const candidate = slots[(cursor + i) % n]!;
    if (!candidate.active) {
      return { slot: candidate, cursor: (cursor + i + 1) % n };
    }
  }
  for (let i = 0; i < n; i++) {
    const candidate = slots[(cursor + i) % n]!;
    if (!candidate.following) {
      return { slot: candidate, cursor: (cursor + i + 1) % n };
    }
  }
  return { slot: slots[cursor]!, cursor: (cursor + 1) % n };
}

function makeGeometry(): {
  geo: THREE.BufferGeometry;
  pos: Float32Array;
  col: Float32Array;
} {
  const pos = new Float32Array(VERTS * 3);
  const col = new Float32Array(VERTS * 3);
  const idx = new Uint16Array((SMEAR_SAMPLES - 1) * 6);
  let w = 0;
  for (let i = 0; i < SMEAR_SAMPLES - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    idx[w++] = a;
    idx[w++] = b;
    idx[w++] = c;
    idx[w++] = b;
    idx[w++] = d;
    idx[w++] = c;
  }
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(col, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.setDrawRange(0, 0);
  return { geo, pos, col };
}

export function createBladeSmear(
  scene: THREE.Scene,
  color: number = SMEAR_COLOR,
): BladeSmear {
  const reduced = prefersReducedMotion();
  const fadeSec = CONFIG.juice.trailFadeMs / 1000;
  const cfg = CONFIG.visualMelee;
  const cream = new THREE.Color(color);

  const slots: SmearSlot[] = [];
  for (let i = 0; i < SMEAR_POOL; i++) {
    const { geo, pos, col } = makeGeometry();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
      transparent: true,
      opacity: SMEAR_OPACITY,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    tagVfx(mesh, 13);
    scene.add(mesh);
    slots.push({
      mesh,
      pos,
      col,
      gx: new Float32Array(SMEAR_SAMPLES),
      gy: new Float32Array(SMEAR_SAMPLES),
      gz: new Float32Array(SMEAR_SAMPLES),
      tx: new Float32Array(SMEAR_SAMPLES),
      ty: new Float32Array(SMEAR_SAMPLES),
      tz: new Float32Array(SMEAR_SAMPLES),
      head: 0,
      count: 0,
      lastX: 0,
      lastY: 0,
      lastZ: 0,
      fade: 0,
      fadeLen: fadeSec,
      following: false,
      active: false,
    });
  }

  let strength = 1;
  let emphasis = 0;
  let cursor = 0;
  let live: SmearSlot | null = null;

  const hideSlot = (slot: SmearSlot): void => {
    slot.active = false;
    slot.following = false;
    slot.head = 0;
    slot.count = 0;
    slot.lastX = 0;
    slot.lastY = 0;
    slot.lastZ = 0;
    slot.fade = 0;
    slot.fadeLen = fadeSec;
    slot.mesh.visible = false;
    slot.mesh.geometry.setDrawRange(0, 0);
    slot.mesh.material.opacity = SMEAR_OPACITY;
    if (live === slot) live = null;
  };

  const layout = (slot: SmearSlot, fadeMul: number): void => {
    if (slot.count < 2) {
      slot.mesh.visible = false;
      slot.mesh.geometry.setDrawRange(0, 0);
      return;
    }
    const start =
      (slot.head - slot.count + 1 + SMEAR_SAMPLES) % SMEAR_SAMPLES;
    const last = slot.count - 1;
    // Finisher: the core mixes toward white, so the blade reads brighter.
    const core = emphasis * cfg.finisher.coreWhite;
    const cr = cream.r + (1 - cream.r) * core;
    const cg = cream.g + (1 - cream.g) * core;
    const cb = cream.b + (1 - cream.b) * core;
    for (let i = 0; i < slot.count; i++) {
      const h = (start + i) % SMEAR_SAMPLES;
      const v = i * 2;
      const p = v * 3;
      slot.pos[p] = slot.gx[h]!;
      slot.pos[p + 1] = slot.gy[h]!;
      slot.pos[p + 2] = slot.gz[h]!;
      slot.pos[p + 3] = slot.tx[h]!;
      slot.pos[p + 4] = slot.ty[h]!;
      slot.pos[p + 5] = slot.tz[h]!;
      const t = last > 0 ? i / last : 1;
      const shade = SMEAR_TAIL + (1 - SMEAR_TAIL) * t;
      slot.col[p] = cr * shade;
      slot.col[p + 1] = cg * shade;
      slot.col[p + 2] = cb * shade;
      slot.col[p + 3] = cr * shade;
      slot.col[p + 4] = cg * shade;
      slot.col[p + 5] = cb * shade;
    }
    const posAttr = slot.mesh.geometry.getAttribute('position');
    const colAttr = slot.mesh.geometry.getAttribute('color');
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    slot.mesh.geometry.setDrawRange(0, last * 6);
    const boost = 1 + emphasis * cfg.finisher.smearBoost;
    slot.mesh.material.opacity = Math.min(1, SMEAR_OPACITY * boost * fadeMul * strength);
    slot.mesh.visible = fadeMul > 0.02;
  };

  const writeSample = (
    slot: SmearSlot,
    gx: number,
    gy: number,
    gz: number,
    tx: number,
    ty: number,
    tz: number,
    overwrite: boolean,
  ): void => {
    if (!overwrite) {
      slot.head = (slot.head + 1) % SMEAR_SAMPLES;
      if (slot.count < SMEAR_SAMPLES) slot.count += 1;
    } else if (slot.count === 0) {
      slot.count = 1;
    }
    const h = slot.head;
    slot.gx[h] = gx;
    slot.gy[h] = gy;
    slot.gz[h] = gz;
    slot.tx[h] = tx;
    slot.ty[h] = ty;
    slot.tz[h] = tz;
    slot.lastX = tx;
    slot.lastY = ty;
    slot.lastZ = tz;
  };

  const setActive = (on: boolean): void => {
    if (reduced) return;
    if (on) {
      if (live?.following) return;
      const taken = takeSlot(slots, cursor);
      cursor = taken.cursor;
      const slot = taken.slot;
      hideSlot(slot);
      slot.active = true;
      slot.following = true;
      slot.fade = 1;
      live = slot;
      return;
    }
    if (!live?.following) return;
    live.following = false;
    live.fadeLen = fadeSec * (1 + emphasis * (cfg.finisher.fadeMul - 1));
    live.fade = live.fadeLen;
    live = null;
  };

  const sample = (blade: WeaponBlade | null): void => {
    if (reduced || !blade || !live?.following) return;
    sampleWeaponBladeWorld(blade, _grip, _tip);
    const dx = _tip.x - live.lastX;
    const dy = _tip.y - live.lastY;
    const dz = _tip.z - live.lastZ;
    const dist = Math.hypot(dx, dy, dz);
    const overwrite = live.count > 0 && dist < SMEAR_SAMPLE_M;
    writeSample(
      live,
      _grip.x,
      _grip.y,
      _grip.z,
      _tip.x,
      _tip.y,
      _tip.z,
      overwrite,
    );
    layout(live, 1);
  };

  const update = (dt: number): void => {
    if (reduced) return;
    for (const slot of slots) {
      if (!slot.active || slot.following) continue;
      slot.fade -= dt;
      const mul = Math.max(0, slot.fade / slot.fadeLen);
      layout(slot, mul);
      if (slot.fade <= 0) hideSlot(slot);
    }
  };

  const clear = (): void => {
    for (const slot of slots) hideSlot(slot);
    live = null;
  };

  const setStrength = (k: number): void => {
    strength = k;
  };

  const setEmphasis = (k: number): void => {
    emphasis = Math.min(1, Math.max(0, k));
  };

  return { setActive, setStrength, setEmphasis, sample, update, clear };
}
