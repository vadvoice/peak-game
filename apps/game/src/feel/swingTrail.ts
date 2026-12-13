import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

/**
 * §1.6 melee swipe layers 1–2:
 * 1) dotted-ish ground sector matching the real hit cone
 * 2) raised arc fan with alpha fading toward the trail tail
 */
export type SwingTrailSystem = {
  emit: (opts: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    range: number;
    coneDot: number;
  }) => void;
  /** Parent pooled slash ribbons to the Hetman visualRoot (once). */
  attach: (visualRoot: THREE.Object3D) => void;
  /** Show a slash ribbon on the attached visualRoot (active strike). */
  beginStrike: () => void;
  update: (dt: number) => void;
  clear: () => void;
};

type Slot = {
  ground: THREE.Mesh;
  arc: THREE.Mesh;
  life: number;
  maxLife: number;
  active: boolean;
};

const POOL = 6;
const SLASH_POOL = 4;
const ARC_COLOR = new THREE.Color(0xffe2a0);
const GROUND_COLOR = new THREE.Color(0xd4a017);
const SLASH_COLOR = new THREE.Color(0xfff1c2);

type SlashSlot = {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  life: number;
  maxLife: number;
  active: boolean;
};

function makeSlashRibbon(): THREE.BufferGeometry {
  const positions: number[] = [];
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
      [x0, y0 - hw, z0],
      [x0, y0 + hw, z0],
      [x1, y1 + hw, z1],
      [x1, y1 - hw, z1],
    ] as const;
    for (const idx of [0, 1, 2, 0, 2, 3]) {
      const v = quad[idx]!;
      positions.push(v[0], v[1], v[2]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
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
    // Quad as two tris; alpha low at start of sweep (tail), high near blade tip angle mid.
    const alpha0 = t0;
    const alpha1 = t1;
    const y = 1.05;
    const ring = [
      [Math.sin(a0) * inner, y, Math.cos(a0) * inner, alpha0 * 0.35],
      [Math.sin(a0) * outer, y * 1.05, Math.cos(a0) * outer, alpha0],
      [Math.sin(a1) * outer, y * 1.05, Math.cos(a1) * outer, alpha1],
      [Math.sin(a1) * inner, y, Math.cos(a1) * inner, alpha1 * 0.35],
    ] as const;
    // tri 0
    for (const idx of [0, 1, 2]) {
      const v = ring[idx]!;
      positions.push(v[0], v[1], v[2]);
      alphas.push(v[3]);
    }
    // tri 1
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

export function createSwingTrailSystem(scene: THREE.Scene): SwingTrailSystem {
  const slots: Slot[] = [];
  // Shared geometries sized for Hetman saber; ally/enemy reuse visually.
  const groundGeo = makeSector(
    CONFIG.combat.saberRange,
    CONFIG.combat.saberConeDot,
  );
  const arcGeo = makeArcFan(
    CONFIG.combat.saberRange,
    CONFIG.combat.saberConeDot,
  );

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

    slots.push({ ground, arc, life: 0, maxLife: 0, active: false });
  }

  let cursor = 0;

  const slashGeo = makeSlashRibbon();
  const slashes: SlashSlot[] = [];
  for (let i = 0; i < SLASH_POOL; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: SLASH_COLOR,
      transparent: true,
      opacity: 0.85,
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
    beginStrike() {
      if (!slashParent) return;
      const slot = slashes[slashCursor]!;
      slashCursor = (slashCursor + 1) % SLASH_POOL;
      slot.active = true;
      slot.maxLife = CONFIG.juice.slashFadeMs / 1000;
      slot.life = slot.maxLife;
      slot.mesh.visible = true;
      slot.mesh.material.opacity = 0.9;
      slot.mesh.rotation.y = 0;
    },
    emit({ x, y, z, yaw, range, coneDot }) {
      const slot = slots[cursor]!;
      cursor = (cursor + 1) % POOL;
      slot.active = true;
      slot.maxLife = CONFIG.juice.trailFadeMs / 1000;
      slot.life = slot.maxLife;

      const scale = range / CONFIG.combat.saberRange;
      // coneDot differences are small enough that scaling the default fan reads fine.
      void coneDot;

      slot.ground.visible = true;
      slot.ground.position.set(x, 0.04, z);
      slot.ground.rotation.z = -yaw;
      slot.ground.scale.setScalar(scale);
      (slot.ground.material as THREE.MeshBasicMaterial).opacity = 0.45;

      slot.arc.visible = true;
      slot.arc.position.set(x, y - 0.55, z);
      slot.arc.rotation.y = yaw;
      slot.arc.scale.setScalar(scale);
      (slot.arc.material as THREE.ShaderMaterial).uniforms.uFade!.value = 1;
    },
    update(dt) {
      for (const s of slots) {
        if (!s.active) continue;
        s.life -= dt;
        const t = Math.max(0, s.life / s.maxLife);
        (s.ground.material as THREE.MeshBasicMaterial).opacity = t * 0.45;
        (s.arc.material as THREE.ShaderMaterial).uniforms.uFade!.value = t;
        if (s.life <= 0) {
          s.active = false;
          s.ground.visible = false;
          s.arc.visible = false;
        }
      }
      for (const s of slashes) {
        if (!s.active) continue;
        s.life -= dt;
        const t = Math.max(0, s.life / s.maxLife);
        s.mesh.material.opacity = t * 0.9;
        if (s.life <= 0) {
          s.active = false;
          s.mesh.visible = false;
        }
      }
    },
    clear() {
      for (const s of slots) {
        s.active = false;
        s.ground.visible = false;
        s.arc.visible = false;
      }
      for (const s of slashes) {
        s.active = false;
        s.mesh.visible = false;
      }
    },
  };
}
