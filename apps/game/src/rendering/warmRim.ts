import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

type RimUniforms = {
  uRimColor: { value: THREE.Color };
  uRimStrength: { value: number };
};

/** Live rim strength uniforms of every compiled rim material (night raises them). */
const rimStrengths = new Set<{ value: number }>();

/** Set the rim edge strength on every rim material, live (time-of-day swap). */
export function setWarmRimStrength(strength: number): void {
  for (const u of rimStrengths) u.value = strength;
}

/**
 * Warm amber Fresnel edge on MeshStandardMaterial — static grade, not a second light.
 * Stays on under prefers-reduced-motion (only animated effects gate).
 */
export function applyWarmRim(
  materials: readonly THREE.MeshStandardMaterial[],
): void {
  const strength = CONFIG.lights.characterRimStrength;
  if (!(strength > 0) || materials.length === 0) return;

  const rimColor = new THREE.Color(CONFIG.lights.characterRimColor);

  for (const material of materials) {
    if (material.userData.warmRimApplied) continue;
    material.userData.warmRimApplied = true;

    material.onBeforeCompile = (shader) => {
      const uniforms: RimUniforms = {
        uRimColor: { value: rimColor.clone() },
        uRimStrength: { value: strength },
      };
      shader.uniforms.uRimColor = uniforms.uRimColor;
      shader.uniforms.uRimStrength = uniforms.uRimStrength;
      rimStrengths.add(uniforms.uRimStrength);

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
uniform vec3 uRimColor;
uniform float uRimStrength;`,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  float rim = 1.0 - abs( dot( normalize( normal ), normalize( vViewPosition ) ) );
  rim = rim * rim;
  totalEmissiveRadiance += uRimColor * ( rim * uRimStrength );
}`,
      );
    };

    material.customProgramCacheKey = () => 'warm-rim';
    material.needsUpdate = true;
  }
}
