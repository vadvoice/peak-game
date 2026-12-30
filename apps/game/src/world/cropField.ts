// Mission crop stalks: one InstancedMesh per crop kind (batchByGeometry), so each stalk is an instance.
// Sway is a vertex-shader wobble driven by a shared clock; a melee cone cuts stalks, which fall to stubble.
import * as THREE from 'three';
import { CROP_FX } from '@peak/game-config';
import type { ConeQuery } from '../combat/melee';

export type CropStalk = {
  mesh: THREE.InstancedMesh;
  index: number;
  x: number;
  y: number;
  z: number;
  base: THREE.Matrix4;
  /** Clock time the stalk was cut, or -1 while standing. A cut stalk is never cut again. */
  cutAt: number;
  /** Unit fall direction on XZ. */
  fx: number;
  fz: number;
};

export type CropField = {
  /** Attach a crop InstancedMesh: adds the sway and the per-stalk sway flag. Call after batching. */
  attach: (mesh: THREE.InstancedMesh) => void;
  /** Cut every standing stalk inside the melee cone. Returns how many fell. */
  cutInCone: (q: ConeQuery, nowSec: number) => number;
  /** Advance the falls and the sway clock to `nowSec`. Also runs from each mesh's onBeforeRender. */
  advance: (nowSec: number) => void;
  stalks: readonly CropStalk[];
};

const _m = new THREE.Matrix4();
const _rot = new THREE.Matrix4();
const _pivot = new THREE.Matrix4();
const _back = new THREE.Matrix4();
const _axis = new THREE.Vector3();

/** Smoothstep on 0..1: a stalk tips slowly, then drops. */
const ease = (p: number) => p * p * (3 - 2 * p);

export function createCropField(): CropField {
  const stalks: CropStalk[] = [];
  const cutting: CropStalk[] = [];
  /** Per-stalk sway flag, one attribute per crop mesh: a cut stalk sets its flag to 0 and stops swaying. */
  const sways = new Map<THREE.InstancedMesh, THREE.InstancedBufferAttribute>();
  const timeU = { value: 0 };
  const ampU = { value: CROP_FX.swayAmpM };
  const hzU = { value: CROP_FX.swayHz * Math.PI * 2 };
  const waveU = { value: CROP_FX.swayWaveM };

  /** Tip the stalk about its base point, falling toward (fx, fz). */
  const writeFall = (s: CropStalk, angle: number) => {
    // Rotation axis that tips +Y toward the fall direction: (fz, 0, -fx).
    _axis.set(s.fz, 0, -s.fx);
    _rot.makeRotationAxis(_axis, angle);
    _pivot.makeTranslation(s.x, s.y, s.z);
    _back.makeTranslation(-s.x, -s.y, -s.z);
    _m.multiplyMatrices(_pivot, _rot).multiply(_back).multiply(s.base);
    s.mesh.setMatrixAt(s.index, _m);
  };

  const advance = (nowSec: number) => {
    timeU.value = nowSec;
    if (cutting.length === 0) return;
    for (let i = cutting.length - 1; i >= 0; i--) {
      const s = cutting[i]!;
      const p = Math.min(1, Math.max(0, (nowSec - s.cutAt) / CROP_FX.fallSec));
      writeFall(s, CROP_FX.fallRad * ease(p));
      s.mesh.instanceMatrix.needsUpdate = true;
      if (p >= 1) cutting.splice(i, 1);
    }
  };

  const attach = (mesh: THREE.InstancedMesh) => {
    const count = mesh.count;
    mesh.geometry = mesh.geometry.clone();
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox!;
    const baseY = { value: box.min.y };
    const spanU = { value: Math.max(box.max.y - box.min.y, 1e-4) };
    const sway = new THREE.InstancedBufferAttribute(new Float32Array(count).fill(1), 1);
    mesh.geometry.setAttribute('aCropSway', sway);
    mesh.material = (mesh.material as THREE.Material).clone();
    mesh.material.customProgramCacheKey = () => 'crop-sway';
    mesh.material.onBeforeCompile = (shader) => {
      shader.uniforms.uCropTime = timeU;
      shader.uniforms.uCropAmp = ampU;
      shader.uniforms.uCropHz = hzU;
      shader.uniforms.uCropWave = waveU;
      shader.uniforms.uCropBaseY = baseY;
      shader.uniforms.uCropSpan = spanU;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uCropTime;
uniform float uCropAmp;
uniform float uCropHz;
uniform float uCropWave;
uniform float uCropBaseY;
uniform float uCropSpan;
attribute float aCropSway;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
#ifdef USE_INSTANCING
  // Local-space offset: the amplitude is in metres, so divide out the instance scale.
  float cropScale = length(instanceMatrix[1].xyz);
  float cropH = clamp((position.y - uCropBaseY) / uCropSpan, 0.0, 1.0);
  float cropPhase = uCropTime * uCropHz + dot(instanceMatrix[3].xz, vec2(1.0, 0.7)) * 6.2831853 / uCropWave;
  transformed.x += sin(cropPhase) * cropH * uCropAmp * aCropSway / cropScale;
  transformed.z += sin(cropPhase * 0.7 + 1.3) * cropH * uCropAmp * 0.5 * aCropSway / cropScale;
#endif`,
        );
    };
    mesh.onBeforeRender = () => advance(performance.now() / 1000);

    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      mesh.getMatrixAt(i, m);
      const s: CropStalk = {
        mesh,
        index: i,
        x: m.elements[12]!,
        y: m.elements[13]!,
        z: m.elements[14]!,
        base: m.clone(),
        cutAt: -1,
        fx: 0,
        fz: 1,
      };
      stalks.push(s);
    }
    sways.set(mesh, sway);
  };

  const cutInCone = (q: ConeQuery, nowSec: number): number => {
    let n = 0;
    for (const s of stalks) {
      if (s.cutAt >= 0) continue;
      const dx = s.x - q.x;
      const dz = s.z - q.z;
      const dist = Math.hypot(dx, dz);
      if (dist > q.range || Math.abs(s.y - q.y) > q.maxDy) continue;
      if (dist > 1e-3 && (dx * q.facingX + dz * q.facingZ) / dist < q.coneDot) continue;
      s.cutAt = nowSec;
      if (dist > 1e-3) {
        s.fx = dx / dist;
        s.fz = dz / dist;
      } else {
        s.fx = q.facingX;
        s.fz = q.facingZ;
      }
      sways.get(s.mesh)!.setX(s.index, 0);
      sways.get(s.mesh)!.needsUpdate = true;
      cutting.push(s);
      n += 1;
    }
    return n;
  };

  return { attach, cutInCone, advance, stalks };
}
