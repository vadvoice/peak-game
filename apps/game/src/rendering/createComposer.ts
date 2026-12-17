import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

export type GameComposer = {
  render: () => void;
  setSize: (width: number, height: number) => void;
  /** Re-read split-tone + bloom from live `CONFIG.lights` (TOD swap). */
  applyLightsGrade: () => void;
  dispose: () => void;
};

const SplitToneShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    shadowTint: { value: new THREE.Color(0x3a2418) },
    sunTint: { value: new THREE.Color(0xffc070) },
    shadowAmount: { value: 0.22 },
    highlightAmount: { value: 0.08 },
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
    uniform vec3 shadowTint;
    uniform vec3 sunTint;
    uniform float shadowAmount;
    uniform float highlightAmount;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 c = texel.rgb;
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // Warm-dark shadows (never cold blue); soft sun pull on lights.
      float shadowW = shadowAmount * pow(1.0 - clamp(luma, 0.0, 1.0), 2.2);
      float hiW = highlightAmount * smoothstep(0.45, 1.0, luma);
      c = mix(c, c * shadowTint * 1.15, shadowW);
      c = mix(c, mix(c, sunTint, 0.55), hiW);
      gl_FragColor = vec4(c, texel.a);
    }
  `,
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * RenderPass → warm-dark split-tone → high-threshold bloom → OutputPass (ACES/sRGB).
 * No screen-space god rays — radial luma blur banded + smeared silhouettes.
 */
export function createComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): GameComposer {
  const {
    sunColor,
    shadowTint,
    shadowTintAmount,
    highlightTintAmount,
    bloomThreshold,
    bloomStrength,
    bloomRadius,
  } = CONFIG.lights;

  const reduced = prefersReducedMotion();
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const grade = new ShaderPass(SplitToneShader);
  grade.uniforms.shadowTint.value.set(shadowTint);
  grade.uniforms.sunTint.value.set(sunColor);
  grade.uniforms.shadowAmount.value = reduced ? 0 : shadowTintAmount;
  grade.uniforms.highlightAmount.value = reduced ? 0 : highlightTintAmount;
  composer.addPass(grade);

  const bloom = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    reduced ? 0 : bloomStrength,
    bloomRadius,
    bloomThreshold,
  );
  composer.addPass(bloom);

  composer.addPass(new OutputPass());

  const setSize = (width: number, height: number): void => {
    composer.setSize(width, height);
    bloom.resolution.set(width, height);
  };

  const onResize = (): void => {
    setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  const applyLightsGrade = (): void => {
    const L = CONFIG.lights;
    grade.uniforms.shadowTint.value.set(L.shadowTint);
    grade.uniforms.sunTint.value.set(L.sunColor);
    grade.uniforms.shadowAmount.value = reduced ? 0 : L.shadowTintAmount;
    grade.uniforms.highlightAmount.value = reduced ? 0 : L.highlightTintAmount;
    bloom.threshold = L.bloomThreshold;
    bloom.strength = reduced ? 0 : L.bloomStrength;
    bloom.radius = L.bloomRadius;
  };

  return {
    render: () => {
      composer.render();
    },
    setSize,
    applyLightsGrade,
    dispose: () => {
      window.removeEventListener('resize', onResize);
      composer.dispose();
    },
  };
}
