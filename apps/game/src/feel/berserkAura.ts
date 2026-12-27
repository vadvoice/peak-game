import * as THREE from 'three';
import { COMBAT_TUNING } from '@peak/game-config';
import { createAuraHalo, type AuraHalo } from './berserkGlow';

/**
 * Berserk spectral aura: additive fresnel shell over the hero.
 * Shares the hero's Skeleton (no SkeletonUtils clone) so it animates with the body.
 * Rim = silhouette via FrontSide + view-normal fresnel; interior stays ~12% of rim.
 * Renders after opaque (renderOrder above the body), depthWrite off, no sorting pass.
 *
 * Opt-in ghost options (createBerserkMaterial, used by the berserk spirit). Defaults are off,
 * so the hero aura's output is unchanged:
 *   opts.fade   { bottomY, height }  alpha ramps 0 -> 1 over bind-pose y in [bottomY, bottomY + height]
 *   opts.wobble number               silhouette flame flicker amplitude, scrolls upward (0 = off)
 * Uniforms: uFadeBottom, uFadeHeight (0 = off), uWobble. uTime must be advanced by the owner.
 */

const AURA_RENDER_ORDER = 10;
const AURA_INFLATE = 0.02; // shell offset along skinned normal, hero bind units
const AURA_INTERIOR = 0.12; // alpha floor relative to rim
const AURA_SHIMMER_HZ = 0.5;

const VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>

uniform float uInflate;
varying vec3 vViewNormal;
varying vec3 vViewDir;
varying float vBindY;

void main() {
	#include <beginnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <begin_vertex>
	#include <skinning_vertex>
	transformed += objectNormal * uInflate;
	vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
	gl_Position = projectionMatrix * mvPosition;
	vViewNormal = normalize(transformedNormal);
	vViewDir = -mvPosition.xyz;
	vBindY = position.y;
}
`;

const FRAG = /* glsl */ `
uniform float uActive;
uniform float uStrength;
uniform float uTime;
uniform float uShimmer;
uniform vec3 uTint;
uniform float uFadeBottom;
uniform float uFadeHeight;
uniform float uWobble;
varying vec3 vViewNormal;
varying vec3 vViewDir;
varying float vBindY;

void main() {
	float facing = abs(dot(normalize(vViewNormal), normalize(vViewDir)));
	float rim = pow(1.0 - facing, 2.5);
	vec3 deep = vec3(0.541, 0.059, 0.110); // #8a0f1c
	vec3 hot = vec3(1.0, 0.169, 0.227) * 2.2; // #ff2b3a pushed HDR on the rim
	float wave = 1.0 + uShimmer * 0.15 * sin(vViewDir.y * 18.0 - uTime * 3.0);
	float ghost = uFadeHeight > 0.0 ? smoothstep(uFadeBottom, uFadeBottom + uFadeHeight, vBindY) : 1.0;
	float flame = 1.0 + uWobble * rim * sin(vBindY * 14.0 - uTime * 2.5 + vViewDir.x * 9.0);
	float a = mix(${AURA_INTERIOR.toFixed(2)}, 1.0, rim) * uActive * uStrength * wave * ghost * flame;
	gl_FragColor = vec4(mix(deep, hot, rim) * uTint, a);
}
`;

export type BerserkMaterialOpts = {
  inflate?: number;
  tint?: THREE.Color;
  /** Ghost bottom fade in bind-pose y (see the file header). */
  fade?: { bottomY: number; height: number };
  /** Silhouette flame flicker amplitude (0 = off). Forced to 0 under reduced motion. */
  wobble?: number;
};

/**
 * Crimson fresnel ShaderMaterial shared by the hero aura and the berserk spirit.
 * Additive, depthWrite off, FrontSide. `inflate` offsets along the skinned normal (0 = none).
 * Uniforms: uActive (fade), uStrength (alpha ceiling), uTint (colour multiplier),
 * uFadeBottom / uFadeHeight (ghost fade, height 0 = off), uWobble (flicker, 0 = off).
 */
export function createBerserkMaterial(opts: BerserkMaterialOpts = {}): THREE.ShaderMaterial {
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uActive: { value: 0 },
      uStrength: { value: 1 },
      uTime: { value: 0 },
      uShimmer: { value: reduced ? 0 : 1 },
      uInflate: { value: opts.inflate ?? AURA_INFLATE },
      uTint: { value: opts.tint ?? new THREE.Color(1, 1, 1) },
      uFadeBottom: { value: opts.fade?.bottomY ?? 0 },
      uFadeHeight: { value: opts.fade?.height ?? 0 },
      uWobble: { value: reduced ? 0 : (opts.wobble ?? 0) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

export type BerserkAura = {
  /** Fades in or out over COMBAT_TUNING.berserk.auraFadeSec. */
  setActive(on: boolean): void;
  /** 0..1, clamped; scales alpha. */
  setStrength(k: number): void;
  update(dt: number): void;
  /** Removes the aura meshes and their materials. Shared geometry and skeleton are kept. */
  dispose(): void;
};

const HALO_COLOR = 0xff3040;

/** `scene` hosts the halo sprite (kept out of the hero's transform, so squash never scales it). */
export function createBerserkAura(opts: { hero: THREE.Object3D; scene?: THREE.Object3D }): BerserkAura {
  const fadeSec = COMBAT_TUNING.berserk.auraFadeSec;
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const material = createBerserkMaterial();
  const { uActive, uStrength, uTime } = material.uniforms;

  const meshes: THREE.SkinnedMesh[] = [];
  opts.hero.updateMatrixWorld(true);
  opts.hero.traverse((o) => {
    if (!(o as THREE.SkinnedMesh).isSkinnedMesh) return;
    const src = o as THREE.SkinnedMesh;
    const aura = new THREE.SkinnedMesh(src.geometry, material);
    aura.bindMode = src.bindMode;
    aura.bind(src.skeleton, src.bindMatrix);
    aura.position.copy(src.position);
    aura.quaternion.copy(src.quaternion);
    aura.scale.copy(src.scale);
    aura.renderOrder = AURA_RENDER_ORDER;
    aura.userData.skipCameraCollision = true;
    aura.visible = false;
    src.parent?.add(aura);
    meshes.push(aura);
  });

  let target = 0;
  let fade = 0;
  let clock = 0;
  const haloHost = opts.scene ?? opts.hero.parent;
  // One soft halo sprite behind the body; a single draw. Off under reduced motion (rim tint only).
  const halo: AuraHalo | null = haloHost && !reduced ? createAuraHalo(haloHost, HALO_COLOR) : null;

  const applyVisible = (): void => {
    const on = fade > 0 || target > 0;
    for (const m of meshes) m.visible = on;
  };

  return {
    setActive(on) {
      target = on ? 1 : 0;
      if (reduced) {
        fade = target;
        uActive.value = fade;
        applyVisible();
      }
    },
    setStrength(k) {
      uStrength.value = Math.min(1, Math.max(0, k));
    },
    update(dt) {
      if (!reduced) {
        const step = fadeSec > 0 ? dt / fadeSec : 1;
        fade = fade < target ? Math.min(target, fade + step) : Math.max(target, fade - step);
        uActive.value = fade;
        uTime.value += dt * AURA_SHIMMER_HZ * Math.PI * 2;
      }
      clock += dt;
      applyVisible();
      const p = opts.hero.position;
      // Hidden hero (the spirit's body during the summon) hides the halo too.
      halo?.update(p.x, p.y, p.z, opts.hero.visible ? fade : 0, clock, reduced);
    },
    dispose() {
      for (const m of meshes) m.removeFromParent();
      meshes.length = 0;
      material.dispose();
      halo?.dispose();
    },
  };
}
