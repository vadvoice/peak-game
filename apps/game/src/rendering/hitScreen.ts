import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export type HitScreen = {
  /** Insert after bloom, before OutputPass (linear HDR colour). */
  pass: ShaderPass;
  /** Heavy hit: strength 0..1. Keeps the larger of the live and new strength. */
  kick: (strength: number) => void;
  /** Once per rendered frame. Disables the pass when idle. */
  update: (dt: number) => void;
  /** CSS px size, same values given to EffectComposer.setSize. */
  setSize: (width: number, height: number) => void;
};

/**
 * One fullscreen pass: radial chromatic split, a shockwave ring at screen centre
 * and a vignette pulse. All three scale with one strength that decays from kick().
 * shortcut: no per-channel motion blur or depth gating; one tap per channel, upgrade if the ring reads as aliased.
 */
const HitScreenShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uStrength: { value: 0 },
    uRing: { value: 0 },
    uChromaPx: { value: CONFIG.visualPass.hitChromaPx },
    uShockwave: { value: CONFIG.visualPass.hitShockwave },
    uVignette: { value: CONFIG.visualPass.hitVignette },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uStrength;
    uniform float uRing;
    uniform float uChromaPx;
    uniform float uShockwave;
    uniform float uVignette;
    varying vec2 vUv;

    void main() {
      vec2 c = vUv - 0.5;
      // Aspect-correct distance from centre, 0.5 at the screen edge.
      vec2 ap = vec2(c.x * uResolution.x / uResolution.y, c.y);
      float dist = length(ap);

      // Shockwave: UV pushed radially where the ring sits. Ring grows as strength fades.
      float ringR = mix(0.05, 0.65, uRing);
      float ring = exp(-pow((dist - ringR) * 14.0, 2.0));
      vec2 dir = c / max(length(c), 1e-4);
      vec2 uvW = vUv + dir * (uShockwave * uStrength * ring);

      // Radial chroma split: red outward, green half, blue stays. Offsets in CSS px.
      float k = 2.0 * uChromaPx * uStrength / uResolution.x;
      float r = texture2D(tDiffuse, uvW + c * k).r;
      float g = texture2D(tDiffuse, uvW + c * k * 0.5).g;
      float b = texture2D(tDiffuse, uvW).b;
      vec3 col = vec3(r, g, b);

      // Vignette pulse, edges only.
      float vig = smoothstep(0.3, 0.95, dist);
      col *= 1.0 - uVignette * uStrength * vig;

      gl_FragColor = vec4(col, texture2D(tDiffuse, uvW).a);
    }
  `,
};

export function createHitScreen(
  width: number,
  height: number,
  reduced: boolean,
): HitScreen {
  const pass = new ShaderPass(HitScreenShader);
  const u = pass.uniforms;
  const decaySec = Math.max(1e-3, CONFIG.visualPass.hitDurationSec);
  let level = 0;
  let age = 0;
  let strength = 0;
  pass.enabled = false;

  const setSize = (w: number, h: number): void => {
    (u.uResolution.value as THREE.Vector2).set(Math.max(1, w), Math.max(1, h));
  };
  setSize(width, height);

  const kick = (s: number): void => {
    if (reduced) return;
    const next = Math.min(1, Math.max(0, s));
    // A weaker kick during the decay is ignored: restarting would re-expand the ring from the centre.
    if (next <= strength) return;
    level = next;
    age = 0;
  };

  const update = (dt: number): void => {
    if (strength <= 0.001 && level === 0) {
      pass.enabled = false;
      return;
    }
    age += dt;
    const t = Math.min(1, age / decaySec);
    const fade = 1 - t;
    strength = level * fade * fade;
    u.uStrength.value = strength;
    u.uRing.value = t;
    if (t >= 1) {
      level = 0;
      strength = 0;
      u.uStrength.value = 0;
    }
    pass.enabled = strength > 0.001;
  };

  return { pass, kick, update, setSize };
}
