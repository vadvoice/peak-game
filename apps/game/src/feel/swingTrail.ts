import * as THREE from 'three';
import { CONFIG, type SaberComboSide } from '@peak/game-config';

/**
 * §1.6 melee swipe layers (fight-tips):
 * 1) ground sector — anticipation tell on swing
 * 2–3) raised arc fan mesh + fade-tail — release on slashActive
 * 4–5) slash ribbon with procedural streak × mask pan (authored arc, not bone tip)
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
  /** Raised arc fan (release / active). */
  emitArc: (opts: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    range: number;
    side?: SaberComboSide;
  }) => void;
  /** Parent pooled slash ribbons to the MainCharacter visualRoot (once). */
  attach: (visualRoot: THREE.Object3D) => void;
  /** Show a slash ribbon on the attached visualRoot (active strike). */
  beginStrike: (side?: SaberComboSide) => void;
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

type ArcSlot = {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  active: boolean;
};

type SlashSlot = {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  life: number;
  maxLife: number;
  active: boolean;
};

const POOL = 6;
const SLASH_POOL = 4;
const ARC_COLOR = new THREE.Color(0xffe2a0);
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

function makeSlashRibbon(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const segments = 10;
  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const a0 = -0.7 + t0 * 1.55;
    const a1 = -0.7 + t1 * 1.55;
    const y0 = 0.55 + t0 * 0.85;
    const y1 = 0.55 + t1 * 0.85;
    const z0 = 0.35 + Math.sin(t0 * Math.PI) * 0.95;
    const z1 = 0.35 + Math.sin(t1 * Math.PI) * 0.95;
    const x0 = Math.sin(a0) * 0.85;
    const x1 = Math.sin(a1) * 0.85;
    const hw = 0.07;
    const quad = [
      [x0, y0 - hw, z0, t0, 0],
      [x0, y0 + hw, z0, t0, 1],
      [x1, y1 + hw, z1, t1, 1],
      [x1, y1 - hw, z1, t1, 0],
    ] as const;
    for (const idx of [0, 1, 2, 0, 2, 3]) {
      const v = quad[idx]!;
      positions.push(v[0], v[1], v[2]);
      uvs.push(v[3], v[4]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function makeSector(range: number, coneDot: number): THREE.BufferGeometry {
  const half = Math.acos(THREE.MathUtils.clamp(coneDot, -1, 1));
  return new THREE.CircleGeometry(range, 14, -half, half * 2);
}

function makeArcFan(range: number, coneDot: number): THREE.BufferGeometry {
  const half = Math.acos(THREE.MathUtils.clamp(coneDot, -1, 1));
  const inner = range * 0.35;
  const outer = range * 1.05;
  const segments = 12;
  const positions: number[] = [];
  const alphas: number[] = [];
  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const a0 = -half + t0 * half * 2;
    const a1 = -half + t1 * half * 2;
    // Alpha low at sweep start (tail), high toward blade leading edge.
    const alpha0 = t0;
    const alpha1 = t1;
    const y = 1.05;
    const ring = [
      [Math.sin(a0) * inner, y, Math.cos(a0) * inner, alpha0 * 0.35],
      [Math.sin(a0) * outer, y * 1.05, Math.cos(a0) * outer, alpha0],
      [Math.sin(a1) * outer, y * 1.05, Math.cos(a1) * outer, alpha1],
      [Math.sin(a1) * inner, y, Math.cos(a1) * inner, alpha1 * 0.35],
    ] as const;
    for (const idx of [0, 1, 2]) {
      const v = ring[idx]!;
      positions.push(v[0], v[1], v[2]);
      alphas.push(v[3]);
    }
    for (const idx of [0, 2, 3]) {
      const v = ring[idx]!;
      positions.push(v[0], v[1], v[2]);
      alphas.push(v[3]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aAlpha', new THREE.Float32BufferAttribute(alphas, 1));
  return geo;
}

const arcShader = {
  vertexShader: /* glsl */ `
    attribute float aAlpha;
    varying float vAlpha;
    void main() {
      vAlpha = aAlpha;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uColor;
    uniform float uFade;
    varying float vAlpha;
    void main() {
      float a = vAlpha * uFade * 0.85;
      if (a < 0.02) discard;
      gl_FragColor = vec4(uColor, a);
    }
  `,
};

const slashShader = {
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uMap;
    uniform vec3 uColor;
    uniform float uOpacity;
    uniform float uProgress;
    varying vec2 vUv;
    void main() {
      float mask = smoothstep(uProgress - 0.35, uProgress + 0.05, vUv.x)
        * (1.0 - smoothstep(uProgress + 0.15, uProgress + 0.55, vUv.x));
      vec4 streak = texture2D(uMap, vec2(vUv.x * 2.0 - uProgress, vUv.y));
      float a = streak.r * mask * uOpacity;
      if (a < 0.02) discard;
      gl_FragColor = vec4(uColor, a);
    }
  `,
};

export function createSwingTrailSystem(scene: THREE.Scene): SwingTrailSystem {
  const groundSlots: GroundSlot[] = [];
  const arcSlots: ArcSlot[] = [];
  const groundGeo = makeSector(
    CONFIG.combat.saberRange,
    CONFIG.combat.saberConeDot,
  );
  const arcGeo = makeArcFan(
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

    const arcMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: ARC_COLOR.clone() },
        uFade: { value: 1 },
      },
      vertexShader: arcShader.vertexShader,
      fragmentShader: arcShader.fragmentShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const arc = new THREE.Mesh(arcGeo, arcMat);
    arc.visible = false;
    arc.renderOrder = 8;
    arc.raycast = () => {};
    arc.userData.skipCameraCollision = true;
    scene.add(arc);
    arcSlots.push({ mesh: arc, life: 0, maxLife: 0, active: false });
  }

  let groundCursor = 0;
  let arcCursor = 0;

  const slashGeo = makeSlashRibbon();
  const slashes: SlashSlot[] = [];
  for (let i = 0; i < SLASH_POOL; i++) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: streakTex },
        uColor: { value: SLASH_COLOR.clone() },
        uOpacity: { value: 0 },
        uProgress: { value: 0 },
      },
      vertexShader: slashShader.vertexShader,
      fragmentShader: slashShader.fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(slashGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 13;
    mesh.raycast = () => {};
    mesh.userData.skipCameraCollision = true;
    slashes.push({ mesh, life: 0, maxLife: 0, active: false });
  }
  let slashCursor = 0;
  let slashParent: THREE.Object3D | null = null;

  return {
    attach(visualRoot) {
      slashParent = visualRoot;
      for (const s of slashes) {
        if (s.mesh.parent) s.mesh.parent.remove(s.mesh);
        visualRoot.add(s.mesh);
      }
    },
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
    emitArc({ x, y, z, yaw, range, side }) {
      const slot = arcSlots[arcCursor]!;
      arcCursor = (arcCursor + 1) % POOL;
      slot.active = true;
      slot.maxLife = CONFIG.juice.trailFadeMs / 1000;
      slot.life = slot.maxLife;
      const scale = range / CONFIG.combat.saberRange;
      const mirror = sideMirror(side);
      slot.mesh.visible = true;
      slot.mesh.position.set(x, y - 0.55, z);
      slot.mesh.rotation.y = yaw;
      slot.mesh.scale.set(scale * mirror, scale, scale);
      (slot.mesh.material as THREE.ShaderMaterial).uniforms.uFade!.value = 1;
    },
    beginStrike(side) {
      if (!slashParent) return;
      const slot = slashes[slashCursor]!;
      slashCursor = (slashCursor + 1) % SLASH_POOL;
      slot.active = true;
      slot.maxLife = CONFIG.juice.slashFadeMs / 1000;
      slot.life = slot.maxLife;
      slot.mesh.visible = true;
      slot.mesh.rotation.y = 0;
      slot.mesh.scale.set(sideMirror(side), 1, 1);
      const mat = slot.mesh.material;
      mat.uniforms.uOpacity!.value = 0;
      mat.uniforms.uProgress!.value = 0;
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
      for (const s of arcSlots) {
        if (!s.active) continue;
        s.life -= dt;
        const t = Math.max(0, s.life / s.maxLife);
        (s.mesh.material as THREE.ShaderMaterial).uniforms.uFade!.value = t;
        if (s.life <= 0) {
          s.active = false;
          s.mesh.visible = false;
        }
      }
      for (const s of slashes) {
        if (!s.active) continue;
        s.life -= dt;
        const t = Math.max(0, s.life / s.maxLife);
        // life t: 1→0; age 0→1 → opacity peaks mid-life (0→peak→0).
        const age = 1 - t;
        const envelope = Math.sin(Math.PI * age);
        const mat = s.mesh.material;
        mat.uniforms.uOpacity!.value = envelope * 0.95;
        mat.uniforms.uProgress!.value = age;
        if (s.life <= 0) {
          s.active = false;
          s.mesh.visible = false;
        }
      }
    },
    clear() {
      for (const s of groundSlots) {
        s.active = false;
        s.mesh.visible = false;
      }
      for (const s of arcSlots) {
        s.active = false;
        s.mesh.visible = false;
      }
      for (const s of slashes) {
        s.active = false;
        s.mesh.visible = false;
      }
    },
  };
}
