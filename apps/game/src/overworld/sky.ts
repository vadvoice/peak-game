import * as THREE from 'three';
import { OVERWORLD_TUNING } from '@peak/game-config';
import { NOISE_GLSL } from './shaders';

/** Stars on a far sphere. One Points draw; twinkle is computed in the vertex shader. */
export function createStarfield(): THREE.Points {
  const { count, radius } = OVERWORLD_TUNING.stars;
  const pos = new Float32Array(count * 3);
  const phase = new Float32Array(count);
  const size = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    // Uniform direction on the sphere, biased upward so the map sits under a dense sky.
    const u = Math.random() * 2 - 1;
    const t = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    const y = Math.abs(u) * 0.8 + 0.1;
    pos.set([r * Math.cos(t) * radius, y * radius, r * Math.sin(t) * radius], i * 3);
    phase[i] = Math.random() * Math.PI * 2;
    size[i] = 1.6 + Math.random() * Math.random() * 4.2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPixel: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aSize;
      uniform float uTime;
      uniform float uPixel;
      varying float vTw;
      void main() {
        vTw = 0.55 + 0.45 * sin(uTime * 1.7 + aPhase);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uPixel * vTw;
      }`,
    fragmentShader: /* glsl */ `
      varying float vTw;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d) * vTw;
        gl_FragColor = vec4(vec3(0.78, 0.86, 1.0) * a, a);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return points;
}

/**
 * Dark matter: a large disc under the map whose surface wobbles like jelly.
 * Fades to nothing at its rim so it reads as an endless dark expanse.
 */
export function createDarkMatter(): { mesh: THREE.Mesh; update: (t: number) => void } {
  const { radius, wobble } = OVERWORLD_TUNING.darkMatter;
  const geo = new THREE.CircleGeometry(radius, 160, 0, Math.PI * 2);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uWobble: { value: wobble }, uRadius: { value: radius } },
    vertexShader: /* glsl */ `
      ${NOISE_GLSL}
      uniform float uTime;
      uniform float uWobble;
      varying vec2 vXZ;
      varying float vWave;
      void main() {
        vec3 p = position;
        vec2 q = p.xz * 0.045 + vec2(uTime * 0.03, -uTime * 0.02);
        float w = fbm(q) * 2.0 - 1.0;
        p.y += w * uWobble;
        vWave = w;
        vXZ = p.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      uniform float uTime;
      uniform float uRadius;
      varying vec2 vXZ;
      varying float vWave;
      void main() {
        float veins = fbm(vXZ * 0.12 - vec2(uTime * 0.05, 0.0));
        float rim = smoothstep(0.55, 0.9, veins);
        vec3 base = mix(vec3(0.015, 0.012, 0.03), vec3(0.06, 0.03, 0.10), veins);
        // Faint violet light on the crests of the wobble.
        base += vec3(0.22, 0.12, 0.42) * rim * (0.25 + 0.5 * max(vWave, 0.0));
        float fade = 1.0 - smoothstep(uRadius * 0.55, uRadius, length(vXZ));
        gl_FragColor = vec4(base, fade);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -1.4;
  return {
    mesh,
    update: (t) => {
      mat.uniforms.uTime!.value = t;
    },
  };
}

/** Drifting motes around the map. Rise and wrap inside a column, all in the vertex shader. */
export function createMotes(count = 260, span = 36, height = 14): { points: THREE.Points; update: (t: number) => void } {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * span;
    pos.set([Math.cos(a) * r, Math.random() * height, Math.sin(a) * r], i * 3);
    seed[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPixel: { value: 1 }, uHeight: { value: height } },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      uniform float uPixel;
      uniform float uHeight;
      varying float vA;
      void main() {
        vec3 p = position;
        p.y = mod(p.y + uTime * (0.25 + aSeed * 0.35), uHeight);
        p.x += sin(uTime * 0.4 + aSeed * 40.0) * 0.6;
        p.z += cos(uTime * 0.35 + aSeed * 31.0) * 0.6;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (1.5 + aSeed * 2.5) * uPixel;
        vA = smoothstep(0.0, 2.0, p.y) * smoothstep(uHeight, uHeight - 3.0, p.y);
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d) * vA * 0.7;
        gl_FragColor = vec4(vec3(0.55, 1.0, 0.85) * a, a);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return {
    points,
    update: (t) => {
      mat.uniforms.uTime!.value = t;
    },
  };
}
