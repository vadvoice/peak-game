import * as THREE from 'three';
import { OVERWORLD_TUNING } from '@peak/game-config';
import { BLACK_SEA, GREATER_UKRAINE, projectRing, type PlanePoint } from './geo';
import { NOISE_GLSL } from './shaders';

type Uniforms = Record<string, THREE.IUniform>;

/** World-space vertex shader: passes the world position to the fragment stage. */
const WORLD_VERT = /* glsl */ `
  varying vec3 vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

/** Shape in XY from plane points; rotating -90° about X maps shape y to world -z, so we feed -z. */
function ringShape(pts: readonly PlanePoint[]): THREE.Shape {
  const shape = new THREE.Shape();
  pts.forEach((p, i) => (i === 0 ? shape.moveTo(p.x, -p.z) : shape.lineTo(p.x, -p.z)));
  return shape;
}

function flatShape(pts: readonly PlanePoint[], y: number, mat: THREE.Material): THREE.Mesh {
  const geo = new THREE.ShapeGeometry(ringShape(pts));
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = y;
  return mesh;
}

/**
 * Ink stains painted once around Greater Ukraine: pooled blots on the border, short drips and
 * a few flecks. Drawn in the same plane coordinates as the surrounding lands, so the shader
 * samples it with (world x, world z). Uses a single canvas, so it costs nothing per frame.
 */
export function createInkTexture(): THREE.CanvasTexture {
  const S = 1024;
  const R = OVERWORLD_TUNING.map.surroundRadius;
  const k = S / (2 * R);
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.lineCap = 'round';
  // Plane (x, z) → canvas px: north (-z) is the top row, matching a texture with flipY = false.
  const toPx = (p: PlanePoint): [number, number] => [(p.x + R) * k, (R - p.z) * k];
  const blot = (x: number, y: number, r: number, a: number): void => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(0,0,0,${a})`);
    gr.addColorStop(0.6, `rgba(0,0,0,${a * 0.55})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  for (const ring of GREATER_UKRAINE) {
    const pts = projectRing(ring).map(toPx);
    const n = pts.length;
    // Faint wash that follows the whole outline.
    g.strokeStyle = 'rgba(0,0,0,0.12)';
    g.lineWidth = 1.6 * k;
    g.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
    g.closePath();
    g.stroke();
    for (let i = 0; i < n; i++) {
      const [ax, ay] = pts[i]!;
      const [bx, by] = pts[(i + 1) % n]!;
      const len = Math.hypot(bx - ax, by - ay);
      const steps = Math.max(1, Math.ceil(len / (0.45 * k)));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const x = ax + (bx - ax) * t;
        const y = ay + (by - ay) * t;
        const roll = Math.random();
        if (roll < 0.6) {
          const j = 0.6 * k;
          const bx = x + (Math.random() - 0.5) * j;
          const by = y + (Math.random() - 0.5) * j;
          const r = (0.35 + Math.random() * 0.6) * k;
          // Bleed: a wide, faint halo under a darker core, as wet ink soaks into paper.
          blot(bx, by, r * 1.9, 0.22);
          blot(bx, by, r, 0.5 + Math.random() * 0.3);
        } else if (roll < 0.7) {
          // Drip: a tapered stroke running away from the border.
          const ang = Math.random() * Math.PI * 2;
          const dl = (0.6 + Math.random() * 1.2) * k;
          g.strokeStyle = 'rgba(0,0,0,0.5)';
          g.lineWidth = (0.06 + Math.random() * 0.08) * k;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + Math.cos(ang) * dl, y + Math.sin(ang) * dl);
          g.stroke();
        }
      }
    }
  }
  // Flecks of spatter scattered in the lands around the border.
  for (let i = 0; i < 90; i++) {
    const ring = GREATER_UKRAINE[Math.floor(Math.random() * GREATER_UKRAINE.length)]!;
    const pts = projectRing(ring);
    const p = pts[Math.floor(Math.random() * pts.length)]!;
    const ang = Math.random() * Math.PI * 2;
    const d = 1.2 + Math.random() * 3.2;
    const [x, y] = toPx({ x: p.x + Math.cos(ang) * d, z: p.z + Math.sin(ang) * d });
    blot(x, y, (0.03 + Math.random() * 0.06) * k, 0.5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.flipY = false;
  return tex;
}

/** Textured surrounding lands: a disc of slate hatching that fades into the dark matter. */
function surroundingLands(ink: THREE.Texture): THREE.Mesh {
  const r = OVERWORLD_TUNING.map.surroundRadius;
  const geo = new THREE.CircleGeometry(r, 120);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uRadius: { value: r }, uInk: { value: ink }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      uniform float uRadius;
      uniform float uTime;
      uniform sampler2D uInk;
      varying vec3 vW;
      void main() {
        // Random black terrain in shades, with a slow ink churn drifting through it.
        float n = fbm(vW.xz * 0.3 + vec2(uTime * 0.05, -uTime * 0.03));
        float veins = fbm(vW.xz * 0.9 - vec2(uTime * 0.09, uTime * 0.07));
        vec3 col = mix(vec3(0.0, 0.0, 0.01), vec3(0.18, 0.18, 0.21), n * n);
        col += vec3(0.06) * smoothstep(0.55, 0.8, veins);
        // Ink stains around the border, painted in createInkTexture.
        vec2 iuv = vec2((vW.x + uRadius) / (2.0 * uRadius), (uRadius - vW.z) / (2.0 * uRadius));
        float ink = texture2D(uInk, iuv).a;
        col = mix(col, vec3(0.0, 0.0, 0.01), clamp(ink * 1.25, 0.0, 1.0));
        float fade = 1.0 - smoothstep(uRadius * 0.82, uRadius, length(vW.xz));
        gl_FragColor = vec4(col, fade);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0;
  return mesh;
}

/**
 * Inkblot land around Greater Ukraine: a mask of its outline, spread outward by stacked strokes,
 * then warped by drifting noise so the edge churns like wet ink on paper.
 */
function inkLands(): { mesh: THREE.Mesh; uniforms: Uniforms } {
  const pad = 16;
  const all = GREATER_UKRAINE.flatMap((ring) => projectRing(ring));
  const minX = Math.min(...all.map((p) => p.x)) - pad;
  const maxX = Math.max(...all.map((p) => p.x)) + pad;
  const minZ = Math.min(...all.map((p) => p.z)) - pad;
  const maxZ = Math.max(...all.map((p) => p.z)) + pad;
  const sx = maxX - minX;
  const sz = maxZ - minZ;

  const W = 512;
  const H = Math.round((W * sz) / sx);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  const toPx = (p: PlanePoint): [number, number] => [((p.x - minX) / sx) * W, ((p.z - minZ) / sz) * H];
  const traced = (ring: readonly PlanePoint[]): void => {
    g.beginPath();
    ring.forEach((p, i) => {
      const [x, y] = toPx(p);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    });
    g.closePath();
  };
  // Stacked strokes of growing width: alpha builds up near the border and falls away outward.
  for (const ring of GREATER_UKRAINE) {
    const pts = projectRing(ring);
    for (let k = 0; k < 8; k++) {
      g.strokeStyle = 'rgba(255,255,255,0.16)';
      g.lineWidth = 4 + k * 7;
      traced(pts);
      g.stroke();
    }
    g.fillStyle = '#fff';
    traced(pts);
    g.fill();
  }
  const mask = new THREE.CanvasTexture(c);
  mask.flipY = false;

  const uniforms: Uniforms = {
    uTime: { value: 0 },
    uMask: { value: mask },
    uMin: { value: new THREE.Vector2(minX, minZ) },
    uSize: { value: new THREE.Vector2(sx, sz) },
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader: WORLD_VERT,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      uniform float uTime;
      uniform sampler2D uMask;
      uniform vec2 uMin;
      uniform vec2 uSize;
      varying vec3 vW;
      void main() {
        vec2 p = vW.xz;
        float m = texture2D(uMask, (p - uMin) / uSize).r;
        // Domain warp: the edge swells, pinches and slides, always moving.
        vec2 q = p * 0.34 + vec2(uTime * 0.25, -uTime * 0.2);
        float w = fbm(q + fbm(q * 1.7 + uTime * 0.3) * 1.8) * 2.0 - 1.0;
        float field = m + w * 0.6;
        // Dense ink body with a crisp edge, grain inside it, and a fibrous bleed where it soaks into paper.
        float grain = vnoise(p * 4.0);
        float body = smoothstep(0.2, 0.23, field);
        float fibre = vnoise(p * vec2(9.0, 3.0) + uTime * 0.4);
        float bleed = smoothstep(0.08, 0.2, field) * (1.0 - body) * (0.4 + 0.6 * fibre);
        vec3 ink = vec3(0.0, 0.0, 0.01) + grain * 0.025;
        vec3 soak = vec3(0.12, 0.12, 0.16);
        vec3 col = mix(soak, ink, body / max(body + bleed, 0.001));
        gl_FragColor = vec4(col, clamp(body + bleed * 0.8, 0.0, 1.0));
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz).rotateX(-Math.PI / 2), mat);
  mesh.position.set((minX + maxX) / 2, 0.025, (minZ + maxZ) / 2);
  return { mesh, uniforms };
}

export type MapHandle = {
  group: THREE.Group;
  update: (t: number) => void;
};

/**
 * Builds the map: surrounding lands, Black Sea, the aurora-filled Greater Ukraine and its
 * glowing border. Geometry is built once; only uniforms change per frame.
 */
export function createMap(): MapHandle {
  const group = new THREE.Group();
  const timeUniforms: Uniforms[] = [];

  const surround = surroundingLands(createInkTexture());
  timeUniforms.push((surround.material as THREE.ShaderMaterial).uniforms);
  group.add(surround);

  // Black Sea: slow dotted swell, deeper than the land.
  const seaMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vW;
      void main() {
        float s = sin(vW.x * 2.4 + uTime * 0.8) * sin(vW.z * 2.9 - uTime * 0.6);
        float crest = smoothstep(0.7, 1.0, s);
        vec3 col = mix(vec3(0.03, 0.08, 0.13), vec3(0.12, 0.30, 0.38), crest);
        gl_FragColor = vec4(col, 0.96);
      }`,
  });
  timeUniforms.push(seaMat.uniforms);
  group.add(flatShape(projectRing(BLACK_SEA), 0.01, seaMat));

  // Aurora fill of Greater Ukraine: a dark land base with curtains of light drifting across it.
  const landMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      uniform float uTime;
      varying vec3 vW;
      void main() {
        vec2 p = vW.xz;
        float curtain = sin(p.x * 0.9 + fbm(p * 0.45 + vec2(uTime * 0.05, 0.0)) * 5.0 - uTime * 0.25);
        float band = smoothstep(0.55, 1.0, curtain * 0.5 + 0.5);
        float drift = fbm(p * 0.3 - vec2(0.0, uTime * 0.04));
        vec3 teal = vec3(0.24, 1.0, 0.72);
        vec3 violet = vec3(0.58, 0.42, 1.0);
        vec3 aur = mix(teal, violet, drift);
        vec3 base = vec3(0.035, 0.05, 0.075);
        gl_FragColor = vec4(base + aur * band * 0.42, 1.0);
      }`,
  });
  timeUniforms.push(landMat.uniforms);
  for (const ring of GREATER_UKRAINE) {
    group.add(flatShape(projectRing(ring), 0.03, landMat));
  }

  // Inkblot land hugging Ukraine's border, drawn above the realms and below the Ukrainian fill.
  const ink = inkLands();
  timeUniforms.push(ink.uniforms);
  group.add(ink.mesh);

  // Border: a bright thin core and a wide faint halo, both additive, colour cycling along length.
  const borderMat = (alpha: number): THREE.ShaderMaterial => {
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uAlpha: { value: alpha } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uAlpha;
        varying vec2 vUv;
        void main() {
          float s = fract(vUv.x * 4.0 - uTime * 0.05);
          vec3 a = vec3(0.35, 1.0, 0.75);
          vec3 b = vec3(0.45, 0.6, 1.0);
          vec3 c = vec3(0.72, 0.45, 1.0);
          vec3 col = mix(mix(a, b, smoothstep(0.0, 0.5, s)), c, smoothstep(0.5, 1.0, s));
          float pulse = 0.85 + 0.15 * sin(uTime * 1.6 + vUv.x * 30.0);
          gl_FragColor = vec4(col * pulse, uAlpha * pulse);
        }`,
    });
    timeUniforms.push(m.uniforms);
    return m;
  };
  const coreMat = borderMat(1);
  const haloMat = borderMat(0.22);
  for (const ring of GREATER_UKRAINE) {
    const curve = new THREE.CatmullRomCurve3(
      projectRing(ring).map((p) => new THREE.Vector3(p.x, 0.12, p.z)),
      true,
    );
    const segs = ring.length * 14;
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, segs, 0.07, 6, true), coreMat));
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, segs, 0.42, 8, true), haloMat));
  }

  return {
    group,
    update: (t) => {
      for (const u of timeUniforms) u.uTime!.value = t;
    },
  };
}
