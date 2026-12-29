import * as THREE from 'three';
import { DISTRESS_SIGNALS, signalPlane, type DistressSignal } from './geo';

/** distress = call for help · hot = fighting now on a front · liberated = answered. */
export type BeaconState = 'distress' | 'hot' | 'liberated';

export type BeaconHandle = {
  signal: DistressSignal;
  position: THREE.Vector3;
  /** Tint of this beacon's light, for the map's point light. */
  color: THREE.Color;
  setState: (state: BeaconState) => void;
};

const BEAM_HEIGHT = 14;
const SPARKS = 40;

const TINT: Record<BeaconState, string> = {
  distress: '#ffa35c',
  hot: '#ff2b2b',
  liberated: '#ffd27a',
};
const PULSE_RATE: Record<BeaconState, number> = { distress: 2.2, hot: 5.5, liberated: 1.1 };

/** Soft radial sprite for the halo and the ground pool, drawn once on a canvas. */
function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/**
 * One beacon per signal: beam, halo, ground ring, a soft light pool on the map and rising
 * sparks. Every beacon shares one time uniform list advanced by `update`.
 */
export function createBeacons(parent: THREE.Object3D): {
  handles: BeaconHandle[];
  update: (t: number) => void;
} {
  const glow = glowTexture();
  const timeUniforms: Record<string, THREE.IUniform>[] = [];
  const handles: BeaconHandle[] = [];
  /** Per-beacon pulse: material, phase and rate (set by state). */
  const pulses: { mat: THREE.SpriteMaterial; phase: number; rate: number }[] = [];

  for (const signal of DISTRESS_SIGNALS) {
    const index = handles.length;
    const p = signalPlane(signal);
    const root = new THREE.Group();
    root.position.set(p.x, 0, p.z);
    parent.add(root);

    const beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uTint: { value: new THREE.Color() }, uPulse: { value: 1 } },
      vertexShader: /* glsl */ `
        varying float vY;
        void main() {
          vY = uv.y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uTint;
        uniform float uPulse;
        varying float vY;
        void main() {
          float fade = smoothstep(1.0, 0.0, vY) * smoothstep(0.0, 0.08, vY);
          float flicker = 0.85 + 0.15 * sin(uTime * 3.0 + vY * 6.0);
          gl_FragColor = vec4(uTint * fade * flicker * uPulse, fade * 0.3 * uPulse);
        }`,
    });
    timeUniforms.push(beamMat.uniforms);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.38, BEAM_HEIGHT, 12, 1, true), beamMat);
    beam.position.y = BEAM_HEIGHT / 2;
    root.add(beam);

    const spriteMat = new THREE.SpriteMaterial({
      map: glow,
      color: new THREE.Color(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.5,
    });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.setScalar(3.4);
    sprite.position.y = 1.2;
    root.add(sprite);

    // Light pool: a soft additive disc on the map under the beacon, so the beacon lights its ground.
    const poolMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTint: { value: new THREE.Color() }, uPulse: { value: 1 }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTint;
        uniform float uPulse;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float d = length(vUv);
          float pool = smoothstep(1.0, 0.0, d);
          pool *= pool;
          float breath = 0.9 + 0.1 * sin(uTime * 2.0);
          gl_FragColor = vec4(uTint * pool * breath * uPulse, pool * uPulse);
        }`,
    });
    timeUniforms.push(poolMat.uniforms);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(4.2, 48), poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.06;
    root.add(pool);

    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(),
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.35, 48), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.09;
    root.add(ring);

    // Sparks rise inside the beam column; the shader wraps them, so there is no CPU update.
    const sparkPos = new Float32Array(SPARKS * 3);
    const sparkSeed = new Float32Array(SPARKS);
    for (let i = 0; i < SPARKS; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.9;
      sparkPos.set([Math.cos(a) * r, 0, Math.sin(a) * r], i * 3);
      sparkSeed[i] = Math.random();
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    sparkGeo.setAttribute('aSeed', new THREE.BufferAttribute(sparkSeed, 1));
    const sparkMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uTint: { value: new THREE.Color() },
        uHeight: { value: BEAM_HEIGHT },
        uRise: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime;
        uniform float uHeight;
        uniform float uRise;
        varying float vA;
        void main() {
          vec3 q = position;
          q.y = mod(uTime * uRise * (1.2 + aSeed) + aSeed * uHeight, uHeight);
          vA = smoothstep(0.0, 1.0, q.y) * smoothstep(uHeight, uHeight * 0.6, q.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
          gl_PointSize = 2.0 + aSeed * 3.0;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uTint;
        varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d) * vA;
          gl_FragColor = vec4(uTint * a, a);
        }`,
    });
    timeUniforms.push(sparkMat.uniforms);
    const sparks = new THREE.Points(sparkGeo, sparkMat);
    sparks.frustumCulled = false;
    root.add(sparks);

    const color = new THREE.Color();
    const handle: BeaconHandle = {
      signal,
      position: new THREE.Vector3(p.x, 0, p.z),
      color,
      setState: (state) => {
        color.set(TINT[state]);
        beamMat.uniforms.uTint!.value.copy(color);
        sparkMat.uniforms.uTint!.value.copy(color);
        poolMat.uniforms.uTint!.value.copy(color);
        spriteMat.color.copy(color);
        ringMat.color.copy(color);
        beamMat.uniforms.uPulse!.value = state === 'liberated' ? 0.6 : 1;
        poolMat.uniforms.uPulse!.value = state === 'liberated' ? 0.3 : state === 'hot' ? 0.55 : 0.4;
        sparkMat.uniforms.uRise!.value = state === 'hot' ? 2.2 : 1;
        pulses[index]!.rate = PULSE_RATE[state];
      },
    };
    handles.push(handle);
    pulses.push({ mat: spriteMat, phase: index * 1.7, rate: PULSE_RATE.distress });
    handle.setState(signal.hot ? 'hot' : 'distress');
  }

  return {
    handles,
    update: (t) => {
      for (const u of timeUniforms) u.uTime!.value = t;
      for (const p of pulses) {
        const k = 0.5 + 0.5 * Math.sin(t * p.rate + p.phase);
        p.mat.opacity = 0.25 + 0.3 * k;
      }
    },
  };
}
