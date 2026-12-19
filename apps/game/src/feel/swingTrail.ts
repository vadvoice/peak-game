import * as THREE from 'three';
import { CONFIG, type SaberComboSide } from '@peak/game-config';

/**
 * §1.6 melee swipe layers (fight-tips):
 * 1) ground sector — anticipation tell on swing
 * 2–5) live grip-to-tip ribbon: sample while committed, fade tail, slash×mask
 */
export type SwingTrailSystem = {
  /** Ground sector only (anticipation). */
  emitGround: (opts: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    range: number;
    side?: SaberComboSide;
  }) => void;
  /**
   * Sample the live weapon after the mixer pose.
   * Armed + windup/active grows the ribbon; recover holds then fades.
   */
  sampleBlade: (opts: {
    grip: THREE.Vector3;
    tip: THREE.Vector3;
    armed: boolean;
    committed: boolean;
    frozen: boolean;
  }) => void;
  update: (dt: number) => void;
  clear: () => void;
};

function sideMirror(side: SaberComboSide | undefined): number {
  return side === 'left' ? -1 : 1;
}

type GroundSlot = {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  active: boolean;
};

type BladeSample = {
  grip: THREE.Vector3;
  tip: THREE.Vector3;
};

const POOL = 6;
const GROUND_COLOR = new THREE.Color(0xd4a017);
const SLASH_COLOR = new THREE.Color(0xfff1c2);

function makeStreakTexture(): THREE.DataTexture {
  const w = 64;
  const h = 16;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const vEdge = Math.sin((y / Math.max(h - 1, 1)) * Math.PI);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const streak =
        0.35 +
        0.45 * Math.sin(x * 0.55 + y * 0.15) * Math.sin(x * 0.2) +
        0.2 * Math.sin(x * 1.1);
      const v = Math.floor(255 * Math.max(0, Math.min(1, streak * vEdge)));
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = v;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

function makeSector(range: number, coneDot: number): THREE.BufferGeometry {
  const half = Math.acos(THREE.MathUtils.clamp(coneDot, -1, 1));
  return new THREE.CircleGeometry(range, 14, -half, half * 2);
}

/** Tail alpha 0 → leading 1. Exported for the boot self-check. */
export function slashSampleAlpha(index: number, count: number): number {
  if (count <= 1) return 1;
  return index / (count - 1);
}

/**
 * Fill grip-to-tip quads. UV.x along the path, UV.y across the blade.
 * Returns the vertex count written.
 */
export function fillSlashStrip(
  samples: readonly BladeSample[],
  positions: Float32Array,
  uvs: Float32Array,
  alphas: Float32Array,
): number {
  const n = samples.length;
  if (n < 2) return 0;
  let v = 0;
  const write = (
    p: THREE.Vector3,
    u: number,
    vv: number,
    a: number,
  ): void => {
    const i3 = v * 3;
    const i2 = v * 2;
    positions[i3] = p.x;
    positions[i3 + 1] = p.y;
    positions[i3 + 2] = p.z;
    uvs[i2] = u;
    uvs[i2 + 1] = vv;
    alphas[v] = a;
    v += 1;
  };
  for (let i = 0; i < n - 1; i++) {
    const a0 = slashSampleAlpha(i, n);
    const a1 = slashSampleAlpha(i + 1, n);
    const u0 = i / (n - 1);
    const u1 = (i + 1) / (n - 1);
    const s0 = samples[i]!;
    const s1 = samples[i + 1]!;
    write(s0.grip, u0, 0, a0);
    write(s0.tip, u0, 1, a0);
    write(s1.tip, u1, 1, a1);
    write(s0.grip, u0, 0, a0);
    write(s1.tip, u1, 1, a1);
    write(s1.grip, u1, 0, a1);
  }
  return v;
}

function assertSlashStripContract(): void {
  const samples: BladeSample[] = [
    { grip: new THREE.Vector3(0, 0, 0), tip: new THREE.Vector3(0, 1, 0) },
    { grip: new THREE.Vector3(0.2, 0, 0), tip: new THREE.Vector3(0.2, 1, 0) },
    { grip: new THREE.Vector3(0.4, 0, 0), tip: new THREE.Vector3(0.4, 1, 0) },
  ];
  const positions = new Float32Array(6 * 2 * 3);
  const uvs = new Float32Array(6 * 2 * 2);
  const alphas = new Float32Array(6 * 2);
  const written = fillSlashStrip(samples, positions, uvs, alphas);
  if (written !== 12) {
    throw new Error(`slash strip vertex count ${written}, expected 12`);
  }
  if (alphas[0] !== 0 || alphas[written - 1] !== 1) {
    throw new Error('slash strip tail alpha must run 0 → 1');
  }
}

const slashShader = {
  vertexShader: /* glsl */ `
    attribute float aAlpha;
    varying vec2 vUv;
    varying float vAlpha;
    void main() {
      vUv = uv;
      vAlpha = aAlpha;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uMap;
    uniform vec3 uColor;
    uniform float uOpacity;
    uniform float uProgress;
    varying vec2 vUv;
    varying float vAlpha;
    void main() {
      float mask = smoothstep(uProgress - 0.35, uProgress + 0.05, vUv.x)
        * (1.0 - smoothstep(uProgress + 0.15, uProgress + 0.55, vUv.x));
      vec4 streak = texture2D(uMap, vec2(vUv.x * 2.0 - uProgress, vUv.y));
      float a = streak.r * mask * uOpacity * vAlpha;
      if (a < 0.02) discard;
      gl_FragColor = vec4(uColor, a);
    }
  `,
};

export function createSwingTrailSystem(scene: THREE.Scene): SwingTrailSystem {
  assertSlashStripContract();

  const groundSlots: GroundSlot[] = [];
  const groundGeo = makeSector(
    CONFIG.combat.saberRange,
    CONFIG.combat.saberConeDot,
  );
  const streakTex = makeStreakTexture();

  for (let i = 0; i < POOL; i++) {
    const groundMat = new THREE.MeshBasicMaterial({
      color: GROUND_COLOR,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.visible = false;
    ground.renderOrder = 7;
    ground.raycast = () => {};
    ground.userData.skipCameraCollision = true;
    scene.add(ground);
    groundSlots.push({ mesh: ground, life: 0, maxLife: 0, active: false });
  }

  let groundCursor = 0;

  const historyCap = CONFIG.juice.slashHistory;
  const maxVerts = (historyCap - 1) * 6;
  const positions = new Float32Array(maxVerts * 3);
  const uvs = new Float32Array(maxVerts * 2);
  const alphas = new Float32Array(maxVerts);
  const slashGeo = new THREE.BufferGeometry();
  slashGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage),
  );
  slashGeo.setAttribute(
    'uv',
    new THREE.BufferAttribute(uvs, 2).setUsage(THREE.DynamicDrawUsage),
  );
  slashGeo.setAttribute(
    'aAlpha',
    new THREE.BufferAttribute(alphas, 1).setUsage(THREE.DynamicDrawUsage),
  );
  const slashMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: streakTex },
      uColor: { value: SLASH_COLOR.clone() },
      uOpacity: { value: 0 },
      uProgress: { value: 1 },
    },
    vertexShader: slashShader.vertexShader,
    fragmentShader: slashShader.fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const slashMesh = new THREE.Mesh(slashGeo, slashMat);
  slashMesh.visible = false;
  slashMesh.frustumCulled = false;
  slashMesh.renderOrder = 13;
  slashMesh.raycast = () => {};
  slashMesh.userData.skipCameraCollision = true;
  scene.add(slashMesh);

  const history: BladeSample[] = [];
  const samplePool: BladeSample[] = [];
  for (let i = 0; i < historyCap; i++) {
    samplePool.push({
      grip: new THREE.Vector3(),
      tip: new THREE.Vector3(),
    });
  }
  let sampling = false;
  let fadeLife = 0;
  let fadeMax = 0;

  const takeSample = (grip: THREE.Vector3, tip: THREE.Vector3): BladeSample => {
    const slot = samplePool.pop() ?? {
      grip: new THREE.Vector3(),
      tip: new THREE.Vector3(),
    };
    slot.grip.copy(grip);
    slot.tip.copy(tip);
    return slot;
  };

  const recycleHistory = (): void => {
    while (history.length > 0) samplePool.push(history.pop()!);
  };

  const rebuildRibbon = (): void => {
    const written = fillSlashStrip(history, positions, uvs, alphas);
    slashGeo.setDrawRange(0, written);
    slashGeo.getAttribute('position').needsUpdate = true;
    slashGeo.getAttribute('uv').needsUpdate = true;
    slashGeo.getAttribute('aAlpha').needsUpdate = true;
    slashMesh.visible = written > 0;
  };

  const clearRibbon = (): void => {
    recycleHistory();
    sampling = false;
    fadeLife = 0;
    fadeMax = 0;
    slashMesh.visible = false;
    slashMat.uniforms.uOpacity!.value = 0;
    slashGeo.setDrawRange(0, 0);
  };

  return {
    emitGround({ x, z, yaw, range, side }) {
      const slot = groundSlots[groundCursor]!;
      groundCursor = (groundCursor + 1) % POOL;
      slot.active = true;
      slot.maxLife = CONFIG.juice.trailFadeMs / 1000;
      slot.life = slot.maxLife;
      const scale = range / CONFIG.combat.saberRange;
      const mirror = sideMirror(side);
      slot.mesh.visible = true;
      slot.mesh.position.set(x, 0.04, z);
      slot.mesh.rotation.z = -yaw;
      slot.mesh.scale.set(scale * mirror, scale, scale);
      (slot.mesh.material as THREE.MeshBasicMaterial).opacity = 0.45;
    },
    sampleBlade({ grip, tip, armed, committed, frozen }) {
      const live = armed && committed;
      if (!live) {
        if (sampling && history.length >= 2) {
          sampling = false;
          fadeMax = CONFIG.juice.slashFadeMs / 1000;
          fadeLife = fadeMax;
        } else if (sampling) {
          clearRibbon();
        }
        return;
      }
      if (!sampling) {
        recycleHistory();
        sampling = true;
        fadeLife = 0;
        fadeMax = 0;
      }
      if (frozen) {
        rebuildRibbon();
        slashMat.uniforms.uOpacity!.value = 0.95;
        slashMat.uniforms.uProgress!.value = 1;
        return;
      }
      const last = history[history.length - 1];
      if (
        last &&
        last.tip.distanceTo(tip) < CONFIG.juice.slashMinTravelM &&
        last.grip.distanceTo(grip) < CONFIG.juice.slashMinTravelM
      ) {
        rebuildRibbon();
        slashMat.uniforms.uOpacity!.value = 0.95;
        slashMat.uniforms.uProgress!.value = 1;
        return;
      }
      if (history.length >= historyCap) {
        samplePool.push(history.shift()!);
      }
      history.push(takeSample(grip, tip));
      rebuildRibbon();
      slashMat.uniforms.uOpacity!.value = 0.95;
      slashMat.uniforms.uProgress!.value = 1;
    },
    update(dt) {
      for (const s of groundSlots) {
        if (!s.active) continue;
        s.life -= dt;
        const t = Math.max(0, s.life / s.maxLife);
        (s.mesh.material as THREE.MeshBasicMaterial).opacity = t * 0.45;
        if (s.life <= 0) {
          s.active = false;
          s.mesh.visible = false;
        }
      }
      if (sampling || fadeLife <= 0) return;
      fadeLife -= dt;
      const t = Math.max(0, fadeLife / Math.max(fadeMax, 1e-4));
      slashMat.uniforms.uOpacity!.value = t * 0.95;
      slashMat.uniforms.uProgress!.value = 1 - t;
      if (fadeLife <= 0) clearRibbon();
    },
    clear() {
      for (const s of groundSlots) {
        s.active = false;
        s.mesh.visible = false;
      }
      clearRibbon();
    },
  };
}
