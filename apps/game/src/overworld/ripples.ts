import * as THREE from 'three';

/**
 * Footstep ripples on the map surface, like rings on still water. One instanced draw for the
 * whole pool. Each ring expands, fades, and leaves a fainter echo ring that trails behind it,
 * so the ground keeps a trace of where the hero has been.
 */
export type RippleHandle = {
  mesh: THREE.Mesh;
  spawn: (x: number, z: number, t: number, strength: number) => void;
  update: (t: number) => void;
};

const MAX = 32;
const LIFE = 4.2;
const SPEED = 0.9;
const RADIUS = 2.2;

export function createRipples(): RippleHandle {
  const quad = new THREE.PlaneGeometry(2, 2);
  quad.rotateX(-Math.PI / 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  geo.instanceCount = MAX;
  // Per ring: x, z, spawn time, strength. Idle slots have spawn time far in the past.
  const data = new Float32Array(MAX * 4);
  for (let i = 0; i < MAX; i++) data[i * 4 + 2] = -1e6;
  const attr = new THREE.InstancedBufferAttribute(data, 4);
  geo.setAttribute('aSpawn', attr);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: { uTime: { value: 0 }, uRadius: { value: RADIUS }, uLife: { value: LIFE }, uSpeed: { value: SPEED } },
    vertexShader: /* glsl */ `
      attribute vec4 aSpawn;
      uniform float uTime;
      uniform float uRadius;
      varying vec2 vLocal;
      varying float vAge;
      varying float vStrength;
      void main() {
        vAge = uTime - aSpawn.z;
        vStrength = aSpawn.w;
        vLocal = position.xz;
        vec3 p = vec3(aSpawn.x, 0.05, aSpawn.y) + vec3(position.x, 0.0, position.z) * uRadius;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uRadius;
      uniform float uLife;
      uniform float uSpeed;
      varying vec2 vLocal;
      varying float vAge;
      varying float vStrength;
      void main() {
        if (vAge < 0.0 || vAge > uLife) discard;
        float d = length(vLocal) * uRadius;   // distance from the footfall, world units
        float r = vAge * uSpeed;              // leading ring radius
        // Uneven edge, like a print pressed into soil: a few lobes and steps around the ring.
        float ang = atan(vLocal.y, vLocal.x);
        float lobe = 0.05 * sin(ang * 5.0 + vStrength * 6.0) + 0.025 * sin(ang * 11.0 - vAge * 4.0);
        float lead = smoothstep(0.14, 0.0, abs(d - r - lobe));
        float echo = smoothstep(0.09, 0.0, abs(d - r * 0.55 - lobe)) * 0.4;
        float fade = pow(1.0 - vAge / uLife, 2.0) * vStrength;
        // Dust and mud of the main world's footfalls, not a glow.
        vec3 dust = vec3(0.42, 0.33, 0.22);
        vec3 col = dust;
        float a = (lead + echo) * fade * 0.85;
        gl_FragColor = vec4(col, a);
      }`,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  let next = 0;

  return {
    mesh,
    spawn: (x, z, t, strength) => {
      data.set([x, z, t, strength], next * 4);
      next = (next + 1) % MAX;
      attr.needsUpdate = true;
    },
    update: (t) => {
      mat.uniforms.uTime!.value = t;
    },
  };
}
