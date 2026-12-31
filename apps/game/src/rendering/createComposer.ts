import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { createHitScreen, type HitScreen } from './hitScreen';
import { nearestLanternBulbs, syncLanternBulbs } from './lanternLights';

/** Who lifts the bloom. Each source keeps its own level; the composer shows the strongest. */
export type BloomPulseSource = 'dance' | 'revenge' | 'cannon' | 'eagle';

export type GameComposer = {
  render: () => void;
  setSize: (width: number, height: number) => void;
  /** Re-read split-tone + bloom from live `CONFIG.lights` (TOD swap). */
  applyLightsGrade: () => void;
  /** Bloom pulse k 0..1 lerps bloom toward the burst values; 0 = the lights grade. One level per source, so writers do not overwrite each other. */
  setBloomPulse: (source: BloomPulseSource, k: number) => void;
  /** Depth-masked radial streaks from the sky sun UV. */
  setSunScreenRays: (sunUv: THREE.Vector2, active: boolean) => void;
  /** Heavy-hit screen kick (chroma, shockwave, vignette). Advance with update(dt). */
  hitScreen: HitScreen;
  dispose: () => void;
};

/**
 * Directional screen streaks from the sky sun.
 * Depth is a sky mask only — never a framebuffer blur (banned smear pass).
 */
const LANTERN_MAX = 8;

/**
 * Depth-dependent screen effects in one pass: night lantern pools (warm falloff from each lit bulb,
 * world position rebuilt from depth) and depth-masked sun streaks on sky. Both read the scene depth
 * once, so this pass must run first after the scene pass, while that depth is still on the read buffer.
 */
const SunScreenRaysShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    sunUv: { value: new THREE.Vector2(0.5, 0.7) },
    sunColor: { value: new THREE.Color(0xffb060) },
    intensity: { value: 0.12 },
    aspect: { value: 1 },
    invProj: { value: new THREE.Matrix4() },
    camWorld: { value: new THREE.Matrix4() },
    lights: { value: [] as THREE.Vector3[] },
    weights: { value: new Float32Array(LANTERN_MAX) },
    count: { value: 0 },
    poolStrength: { value: 0 },
    poolRadius: { value: 4 },
    poolTint: { value: new THREE.Color(0xffa050) },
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
    uniform sampler2D tDepth;
    uniform vec2 sunUv;
    uniform vec3 sunColor;
    uniform float intensity;
    uniform float aspect;
    uniform mat4 invProj;
    uniform mat4 camWorld;
    uniform vec3 lights[${LANTERN_MAX}];
    uniform float weights[${LANTERN_MAX}];
    uniform int count;
    uniform float poolStrength;
    uniform float poolRadius;
    uniform vec3 poolTint;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      // Sky.js writes no depth; cleared far plane is 1.0. Distant hills sit ~0.999x with near 0.1 /
      // far 200, so the sky cutoff must stay tight + highp.
      float depth = texture2D(tDepth, vUv).r;
      bool surface = depth < 0.99999;
      vec3 col = texel.rgb;

      if (poolStrength > 0.0001 && count > 0 && surface) {
        vec4 view = invProj * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
        vec3 world = (camWorld * vec4(view.xyz / view.w, 1.0)).xyz;
        float pool = 0.0;
        for (int i = 0; i < ${LANTERN_MAX}; i++) {
          if (i >= count) break;
          float f = max(0.0, 1.0 - length(world - lights[i]) / poolRadius);
          pool += weights[i] * f * f;
        }
        col += poolTint * (pool * poolStrength);
      }

      if (intensity > 0.0001 && !surface) {
        vec2 p = vUv - sunUv;
        p.x *= aspect;
        float dist = length(p);
        float angle = atan(p.y, p.x);
        float streak = pow(max(0.0, cos(angle * 7.0 + dist * 11.0) * 0.5 + 0.5), 2.6);
        float falloff = exp(-dist * 2.4) * smoothstep(1.15, 0.05, dist);
        col += sunColor * streak * falloff * intensity;
      }
      gl_FragColor = vec4(col, texel.a);
    }
  `,
};

const SplitToneShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    shadowTint: { value: new THREE.Color(0x3a2418) },
    sunTint: { value: new THREE.Color(0xffc070) },
    shadowAmount: { value: 0.22 },
    highlightAmount: { value: 0.08 },
    contrast: { value: 0 },
    vignette: { value: 0 },
    saturation: { value: 1 },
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
    uniform float contrast;
    uniform float vignette;
    uniform float saturation;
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
      // S-curve on the graded colour; HDR overshoot above 1 passes through untouched.
      vec3 cc = clamp(c, 0.0, 1.0);
      c = c + (cc * cc * (3.0 - 2.0 * cc) - cc) * contrast;
      // Soft edge falloff; aspect-squashed so corners darken evenly on wide screens.
      float vd = length((vUv - 0.5) * vec2(1.0, 0.75));
      c *= 1.0 - vignette * smoothstep(0.25, 0.62, vd);
      // Pull colour toward luma; 1 = unchanged.
      c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, saturation);
      gl_FragColor = vec4(c, texel.a);
    }
  `,
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** MSAA on the scene pass only (canvas AA is moot once the final pass is a fullscreen quad). */
const SCENE_MSAA_SAMPLES = 4;

function createComposerTarget(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const depthTexture = new THREE.DepthTexture(size.x, size.y);
  depthTexture.format = THREE.DepthFormat;
  depthTexture.type = THREE.UnsignedIntType;
  return new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    depthTexture,
    samples: SCENE_MSAA_SAMPLES,
  });
}

/**
 * RenderPass → depth-masked sun streaks → split-tone → bloom → OutputPass (ACES/sRGB).
 * Radial luma/depth blur stays off; depth only gates streaks to sky.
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
    sunScreenRayIntensity,
  } = CONFIG.lights;

  const reduced = prefersReducedMotion();
  const composer = new EffectComposer(renderer, createComposerTarget(renderer));
  // Ping-pong buffer for the post passes stays single-sample (only the scene pass needs MSAA).
  composer.renderTarget2.samples = 0;
  composer.addPass(new RenderPass(scene, camera));


  const sunRays = new ShaderPass(SunScreenRaysShader);
  const lu = sunRays.uniforms;
  lu.lights.value = Array.from({ length: LANTERN_MAX }, () => new THREE.Vector3());
  sunRays.material.precision = 'highp';
  sunRays.uniforms.sunColor.value.set(sunColor);
  sunRays.uniforms.intensity.value = reduced ? 0 : sunScreenRayIntensity;
  sunRays.uniforms.aspect.value =
    window.innerWidth / Math.max(1, window.innerHeight);
  const sunRaysRender = sunRays.render.bind(sunRays);
  sunRays.render = (r, writeBuffer, readBuffer, deltaTime, maskActive) => {
    sunRays.uniforms.tDepth.value = readBuffer.depthTexture;
    sunRaysRender(r, writeBuffer, readBuffer, deltaTime, maskActive);
  };
  composer.addPass(sunRays);

  const lanternDist = new Float32Array(LANTERN_MAX);
  const camPos = new THREE.Vector3();
  /** Feed the pool pass this frame's camera matrices and the nearest bulbs. */
  const updateLanterns = (): void => {
    syncLanternBulbs();
    if (lu.poolStrength.value <= 0.0001) return;
    camera.updateMatrixWorld();
    camPos.setFromMatrixPosition(camera.matrixWorld);
    lu.invProj.value.copy(camera.projectionMatrixInverse);
    lu.camWorld.value.copy(camera.matrixWorld);
    lu.count.value = nearestLanternBulbs(camPos, lu.lights.value, lu.weights.value, lanternDist);
  };

  const grade = new ShaderPass(SplitToneShader);
  grade.uniforms.shadowTint.value.set(shadowTint);
  grade.uniforms.sunTint.value.set(sunColor);
  grade.uniforms.shadowAmount.value = reduced ? 0 : shadowTintAmount;
  grade.uniforms.highlightAmount.value = reduced ? 0 : highlightTintAmount;
  grade.uniforms.contrast.value = CONFIG.lights.contrastAmount;
  grade.uniforms.vignette.value = reduced ? 0 : CONFIG.lights.vignetteAmount;
  grade.uniforms.saturation.value = CONFIG.lights.saturationAmount;
  composer.addPass(grade);

  const bloom = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth / 2, window.innerHeight / 2),
    reduced ? 0 : bloomStrength,
    bloomRadius,
    bloomThreshold,
  );
  // EffectComposer.setSize calls pass.setSize(full); bloom runs its mip chain at half of
  // that already, so feed it half again. The glow is blurred anyway; cuts bloom fill ~4x.
  const bloomSetSize = bloom.setSize.bind(bloom);
  bloom.setSize = (width: number, height: number) => bloomSetSize(width / 2, height / 2);
  composer.addPass(bloom);

  // Heavy-hit feel on linear HDR, before OutputPass tone maps and sRGB-encodes.
  const hitScreen = createHitScreen(window.innerWidth, window.innerHeight, reduced);
  composer.addPass(hitScreen.pass);

  composer.addPass(new OutputPass());

  const setSize = (width: number, height: number): void => {
    composer.setSize(width, height);
    sunRays.uniforms.aspect.value = width / Math.max(1, height);
    hitScreen.setSize(width, height);
  };

  const onResize = (): void => {
    setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  // Bloom base values from the lights grade; the revenge pulse lerps from these, never the other way.
  let bloomBaseStrength = reduced ? 0 : bloomStrength;
  let bloomBaseThreshold = bloomThreshold;
  const pulseBySource: Record<BloomPulseSource, number> = { dance: 0, revenge: 0, cannon: 0, eagle: 0 };
  const applyBloom = (): void => {
    const cfg = CONFIG.visualRevenge;
    const k = Math.max(pulseBySource.dance, pulseBySource.revenge, pulseBySource.cannon, pulseBySource.eagle);
    bloom.strength = THREE.MathUtils.lerp(bloomBaseStrength, reduced ? 0 : cfg.burstBloomStrength, k);
    bloom.threshold = THREE.MathUtils.lerp(bloomBaseThreshold, cfg.burstBloomThreshold, k);
  };

  const setBloomPulse = (source: BloomPulseSource, k: number): void => {
    pulseBySource[source] = Math.min(1, Math.max(0, k));
    applyBloom();
  };

  const applyLightsGrade = (): void => {
    const L = CONFIG.lights;
    grade.uniforms.shadowTint.value.set(L.shadowTint);
    grade.uniforms.sunTint.value.set(L.sunColor);
    grade.uniforms.shadowAmount.value = reduced ? 0 : L.shadowTintAmount;
    grade.uniforms.highlightAmount.value = reduced ? 0 : L.highlightTintAmount;
    bloomBaseThreshold = L.bloomThreshold;
    bloomBaseStrength = reduced ? 0 : L.bloomStrength;
    applyBloom();
    bloom.radius = L.bloomRadius;
    sunRays.uniforms.sunColor.value.set(L.sunColor);
    sunRays.uniforms.intensity.value = reduced ? 0 : L.sunScreenRayIntensity;
    grade.uniforms.contrast.value = L.contrastAmount;
    lu.poolStrength.value = reduced ? 0 : L.lanternPoolStrength;
    lu.poolRadius.value = L.lanternPoolRadiusM;
  };

  const setSunScreenRays = (sunUv: THREE.Vector2, active: boolean): void => {
    sunRays.uniforms.sunUv.value.copy(sunUv);
    const live = CONFIG.lights.sunScreenRayIntensity;
    sunRays.uniforms.intensity.value = reduced || !active ? 0 : live;
  };

  return {
    render: () => {
      updateLanterns();
      composer.render();
    },
    setSize,
    applyLightsGrade,
    setBloomPulse,
    setSunScreenRays,
    hitScreen,
    dispose: () => {
      window.removeEventListener('resize', onResize);
      composer.dispose();
    },
  };
}
