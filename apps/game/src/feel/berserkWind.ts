import * as THREE from 'three';
import { COMBAT_TUNING, CONFIG } from '@peak/game-config';

/**
 * Wind burst of the berserk giant. Charge: over the summon, a glowing sphere at chest height grows
 * and wind streaks spiral inward to it. Burst (at the saber slam): a core flash, two counter-rotating
 * HDR shells that expand to the burst radius, outward wind ribbons and sparks. Presentation only; the
 * push on enemies and props is the caller's job. Pooled, no allocation per frame.
 *
 * `y` in charge() and burst() is the hero's feet height. Effects sit at chest height
 * (COMBAT_TUNING.berserkRitual.coreHeightM) and the shells and ribbons are clipped at the feet.
 * Reduced motion: the burst is skipped entirely, the charge is a static sphere without streaks.
 */

export type BerserkWind = {
  /** p 0..1 over the summon. p = 0 hides it; it also hides itself if not called for a moment. */
  charge(p: number, x: number, y: number, z: number, reduced: boolean): void;
  /** Starts the burst at the slam; lasts CONFIG.visualBerserk.windBurstSec. */
  burst(x: number, y: number, z: number): void;
  update(dt: number): void;
  dispose(): void;
};

const TAU = Math.PI * 2;
const CHEST_M = COMBAT_TUNING.berserkRitual.coreHeightM;
const CHARGE_START_M = 2.4;
const CHARGE_HOLD_S = 0.2;
const FLASH_SEC = 0.3;
const SHELL_START_M = 0.5;
const SPARK_GRAVITY_MS2 = 6;
const SPARK_DRAG = 0.8;
const SPARK_SPEED_MS = 6;
const RIBBON_THICK_M = 0.07;
const FLOOR_EPS_M = 0.05;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

const SHELL_VERT = /* glsl */ `
  varying vec3 vLocal;
  varying vec3 vWorld;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vLocal = position;
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

// Fresnel rim, scrolling streaks, grainy edge dissolve; discarded and faded below the feet.
const SHELL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uFloor;
  uniform float uOpacity;
  uniform float uDissolve;
  uniform vec3 uHot;
  uniform vec3 uWhite;
  varying vec3 vLocal;
  varying vec3 vWorld;
  varying vec3 vN;
  varying vec3 vV;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  void main() {
    if (vWorld.y < uFloor) discard;
    float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
    float streak = smoothstep(0.55, 1.0, 0.5 + 0.5 * sin(vLocal.y * 16.0 + uTime * 10.0 + 2.0 * sin(vLocal.x * 5.0 - uTime * 3.0)));
    float grain = hash(floor(vLocal * 10.0 + vec3(0.0, uTime * 2.0, 0.0)));
    float a = uOpacity * (rim * 1.4 + streak * 0.25) * smoothstep(uDissolve, uDissolve + 0.25, grain);
    a *= smoothstep(uFloor, uFloor + 0.6, vWorld.y);
    vec3 col = mix(uHot, uWhite, rim) * (0.6 + 0.8 * streak);
    gl_FragColor = vec4(col, a);
  }
`;

export function createBerserkWind(scene: THREE.Scene): BerserkWind {
  const cfg = CONFIG.visualBerserk;
  const burstR = COMBAT_TUNING.berserk.burstRadiusM;
  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ribbonCount = cfg.windRibbons;
  const sparkCount = cfg.windSparks;

  const _m = new THREE.Matrix4();
  const _p = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const _c = new THREE.Color();

  // Core: the charge sphere, then the burst flash. One mesh.
  const coreGeo = new THREE.SphereGeometry(1, 16, 12);
  const coreMat = new THREE.MeshBasicMaterial({
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const core = new THREE.Mesh(coreGeo, coreMat);

  // Two counter-rotating shells (one geometry, one material each for their own uniforms).
  const shellGeo = new THREE.SphereGeometry(1, 40, 28);
  const makeShell = (): { mesh: THREE.Mesh; uniforms: Record<string, THREE.IUniform> } => {
    const uniforms = {
      uTime: { value: 0 },
      uFloor: { value: 0 },
      uOpacity: { value: 0 },
      uDissolve: { value: 0 },
      uHot: { value: new THREE.Vector3(2.4, 0.22, 0.12) },
      uWhite: { value: new THREE.Vector3(3.2, 2.8, 2.4) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: SHELL_VERT,
      fragmentShader: SHELL_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    return { mesh: new THREE.Mesh(shellGeo, mat), uniforms };
  };
  const shellA = makeShell();
  const shellB = makeShell();

  // Wind ribbons: thin quads, spiralling in while charging and out during the burst.
  const ribbonGeo = new THREE.PlaneGeometry(1, 1);
  const ribbonMat = new THREE.MeshBasicMaterial({
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ribbons = new THREE.InstancedMesh(ribbonGeo, ribbonMat, ribbonCount);
  const ribbonPhase = new Float32Array(ribbonCount);
  const ribbonLift = new Float32Array(ribbonCount);
  for (let i = 0; i < ribbonCount; i++) {
    const jitter = (i * 0.618034) % 1;
    ribbonPhase[i] = (i / ribbonCount) * TAU;
    ribbonLift[i] = (jitter - 0.5) * 1.6;
  }

  // Sparks: flung out from the slam with a little gravity.
  const sparkPos = new Float32Array(sparkCount * 3);
  const sparkVel = new Float32Array(sparkCount * 3);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkMat = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 0.12,
    sizeAttenuation: true,
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sparks = new THREE.Points(sparkGeo, sparkMat);

  const meshes: THREE.Object3D[] = [core, shellA.mesh, shellB.mesh, ribbons, sparks];
  for (const obj of meshes) {
    obj.raycast = () => {};
    obj.userData.skipCameraCollision = true;
    obj.frustumCulled = false;
    obj.visible = false;
    scene.add(obj);
  }
  // Ribbon instances start dark and zero-scale; setColorAt creates instanceColor.
  _m.makeScale(0, 0, 0);
  _c.setRGB(0, 0, 0);
  for (let i = 0; i < ribbonCount; i++) {
    ribbons.setMatrixAt(i, _m);
    ribbons.setColorAt(i, _c);
  }
  ribbons.instanceMatrix.needsUpdate = true;
  if (ribbons.instanceColor) ribbons.instanceColor.needsUpdate = true;

  let clock = 0;
  let chargeP = 0;
  let chargeAge = Infinity;
  let chargeReduced = false;
  const chargePos = new THREE.Vector3();
  const burstPos = new THREE.Vector3();
  let floorY = 0;
  let burstAge = -1; // < 0: no burst running

  const hideAll = (): void => {
    for (const obj of meshes) obj.visible = false;
  };

  const placeRibbon = (i: number, x: number, y: number, z: number, angle: number, len: number): void => {
    // Quad's X axis lies along the tangent of the circle it sits on.
    _p.set(x, Math.max(y, floorY + FLOOR_EPS_M), z);
    _e.set(0, -angle - Math.PI / 2, 0);
    _q.setFromEuler(_e);
    _s.set(len, RIBBON_THICK_M, 1);
    _m.compose(_p, _q, _s);
    ribbons.setMatrixAt(i, _m);
  };

  const setShellUniforms = (u: Record<string, THREE.IUniform>, opacity: number, q: number): void => {
    u.uTime!.value = clock;
    u.uFloor!.value = floorY;
    u.uOpacity!.value = opacity;
    u.uDissolve!.value = q * 0.6;
  };

  const stepCharge = (): void => {
    if (chargeP <= 0 || chargeAge > CHARGE_HOLD_S) {
      hideAll();
      return;
    }
    const p = chargeP;
    core.visible = true;
    core.position.copy(chargePos);
    core.scale.setScalar(cfg.windChargeRadiusM * THREE.MathUtils.lerp(0.3, 1, p));
    coreMat.color.setRGB(1.2 * p + 0.2, 0.6 * p + 0.1, 0.3 * p + 0.05);
    if (chargeReduced) {
      ribbons.visible = false;
      return;
    }
    ribbons.visible = true;
    const r = THREE.MathUtils.lerp(CHARGE_START_M, cfg.windChargeRadiusM, p);
    const spin = clock * 4 + p * TAU * 1.5;
    for (let i = 0; i < ribbonCount; i++) {
      const a = ribbonPhase[i]! + spin;
      placeRibbon(i, chargePos.x + Math.cos(a) * r, chargePos.y + ribbonLift[i]!, chargePos.z + Math.sin(a) * r, a, 0.7 * (0.5 + p));
      _c.setRGB(1.6 * p, 0.9 * p, 0.45 * p);
      ribbons.setColorAt(i, _c);
    }
    ribbons.instanceMatrix.needsUpdate = true;
    if (ribbons.instanceColor) ribbons.instanceColor.needsUpdate = true;
  };

  const endBurst = (): void => {
    burstAge = -1;
    hideAll();
  };

  const stepBurst = (dt: number): void => {
    burstAge += dt;
    const q = clamp01(burstAge / cfg.windBurstSec);
    if (q >= 1) {
      endBurst();
      return;
    }
    const ease = easeOutCubic(q);
    const R = THREE.MathUtils.lerp(SHELL_START_M, burstR, ease);

    // Shells: counter-rotating, expand, fade and dissolve.
    const shellOpacity = cfg.windShellOpacity * (1 - q * q);
    shellA.mesh.visible = true;
    shellA.mesh.position.copy(burstPos);
    shellA.mesh.scale.setScalar(R);
    shellA.mesh.rotation.set(0, burstAge * 4, 0);
    shellB.mesh.visible = true;
    shellB.mesh.position.copy(burstPos);
    shellB.mesh.scale.setScalar(R * 0.92);
    shellB.mesh.rotation.set(0, -burstAge * 3, burstAge * 1.5);
    setShellUniforms(shellA.uniforms, shellOpacity, q);
    setShellUniforms(shellB.uniforms, shellOpacity, q);

    // Core flash: hot, fast fade so bloom catches the first frames only.
    const flashQ = clamp01(burstAge / FLASH_SEC);
    const k = (1 - flashQ) ** 2 * 6;
    core.visible = true;
    core.position.copy(burstPos);
    core.scale.setScalar(THREE.MathUtils.lerp(0.6, 1.8, easeOutCubic(flashQ)));
    coreMat.color.setRGB(k, 0.82 * k, 0.6 * k);

    // Ribbons: spiral outward, fade.
    ribbons.visible = true;
    const len = 1.4 * (1 - 0.6 * q);
    const r = THREE.MathUtils.lerp(0.8, burstR * 0.9, ease);
    const fade = (1 - q) ** 1.2 * 2.2;
    for (let i = 0; i < ribbonCount; i++) {
      const a = ribbonPhase[i]! + q * TAU * 1.5;
      placeRibbon(i, burstPos.x + Math.cos(a) * r, burstPos.y + ribbonLift[i]! * (1 + q), burstPos.z + Math.sin(a) * r, a, len);
      _c.setRGB(fade * 1.2, fade * 0.6, fade * 0.35);
      ribbons.setColorAt(i, _c);
    }
    ribbons.instanceMatrix.needsUpdate = true;
    if (ribbons.instanceColor) ribbons.instanceColor.needsUpdate = true;

    // Sparks: ballistic with a little gravity, pinned above the feet.
    const drag = Math.exp(-SPARK_DRAG * dt);
    for (let i = 0; i < sparkCount; i++) {
      const o = i * 3;
      sparkVel[o + 1] = sparkVel[o + 1]! - SPARK_GRAVITY_MS2 * dt;
      sparkVel[o] = sparkVel[o]! * drag;
      sparkVel[o + 1] = sparkVel[o + 1]! * drag;
      sparkVel[o + 2] = sparkVel[o + 2]! * drag;
      sparkPos[o] = sparkPos[o]! + sparkVel[o]! * dt;
      sparkPos[o + 1] = Math.max(floorY + FLOOR_EPS_M, sparkPos[o + 1]! + sparkVel[o + 1]! * dt);
      sparkPos[o + 2] = sparkPos[o + 2]! + sparkVel[o + 2]! * dt;
    }
    (sparkGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    sparkMat.opacity = 1 - q;
    sparks.visible = true;
  };

  return {
    charge(p, x, y, z, reduced) {
      chargeP = clamp01(p);
      chargeAge = 0;
      chargeReduced = reduced;
      chargePos.set(x, y + CHEST_M, z);
    },
    burst(x, y, z) {
      if (reducedMotion) return;
      burstAge = 0;
      floorY = y;
      burstPos.set(x, y + CHEST_M, z);
      chargeP = 0;
      for (let i = 0; i < sparkCount; i++) {
        const o = i * 3;
        const a = Math.random() * TAU;
        const sp = SPARK_SPEED_MS * (0.4 + 0.6 * Math.random());
        sparkPos[o] = burstPos.x;
        sparkPos[o + 1] = burstPos.y;
        sparkPos[o + 2] = burstPos.z;
        sparkVel[o] = Math.cos(a) * sp;
        sparkVel[o + 1] = 2 + Math.random() * 4;
        sparkVel[o + 2] = Math.sin(a) * sp;
      }
      sparkMat.color.setRGB(3, 1.7, 0.9);
      sparkMat.opacity = 1;
    },
    update(dt) {
      clock += dt;
      chargeAge += dt;
      if (burstAge >= 0) stepBurst(dt);
      else stepCharge();
    },
    dispose() {
      for (const obj of meshes) obj.removeFromParent();
      coreGeo.dispose();
      coreMat.dispose();
      shellGeo.dispose();
      (shellA.mesh.material as THREE.ShaderMaterial).dispose();
      (shellB.mesh.material as THREE.ShaderMaterial).dispose();
      ribbonGeo.dispose();
      ribbonMat.dispose();
      ribbons.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
    },
  };
}
