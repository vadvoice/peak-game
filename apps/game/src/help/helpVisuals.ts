import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { ignitionProgress, type HelpRequest, type Ritual } from './helpRequests';

/**
 * Help request visuals. Draws what helpRequests.ts decides; holds no gameplay state
 * and makes no timing decisions beyond presentation. Constants below are visual only.
 */

export type HelpVisuals = {
  showRequest: (req: HelpRequest) => void;
  showRitual: (ritual: Ritual) => void;
  markAnswer: (req: HelpRequest, responderId: string, responderMesh: THREE.Object3D) => void;
  update: (now: number, dt: number) => void;
  dispose: () => void;
};

/** Requests carry no height; they draw on this plane until a ground sampler is passed in. */
const GROUND_Y = 0;
const FADE_OUT_SEC = 4;
const TAU = Math.PI * 2;

/** fihury: warm flame column built from open cones, additive. */
const FIHURY_COLOR = 0xff8a2a;
const FIHURY_ALPHA = 0.85;
const FLICKER_SPEED = 4.5;
const FLAME_LAYERS = [
  { radius: 0.9, height: 6, phase: 0 },
  { radius: 0.6, height: 4.2, phase: 2.1 },
  { radius: 0.35, height: 2.6, phase: 4.2 },
] as const;
/** Ignition: flame starts at this fraction of full height and overshoots slightly as it catches. */
const FLAME_SPARK_SCALE = 0.05;
const FLAME_OVERSHOOT = 1.2;
const FLAME_SPARK_ALPHA = 0.3;

/** Ignition flash: one bright additive ring per beacon, expands and fades. */
const FLASH_COLOR = 0xffe2a0;
const FLASH_ALPHA = 0.9;
const FLASH_SEC = 0.9;
const FLASH_START_M = 0.6;
const FLASH_END_M = 6;

/** Kindling ritual: embers spiral inward, sigil draws in, core grows. */
const EMBER_COLOR = 0xffb040;
const EMBER_ALPHA = 0.95;
const EMBER_COUNT = 28;
const EMBER_SIZE_M = 0.12;
const EMBER_RING_M = 2.2;
const EMBER_LIFT_M = 1.2;
const EMBER_TURNS = 1.5;
/** Fraction of the ritual over which embers start staggered, so they do not move in lockstep. */
const EMBER_STAGGER = 0.5;
const SIGIL_COLOR = 0xffa040;
const SIGIL_ALPHA = 0.8;
const SIGIL_RADIUS_M = 1.8;
const SIGIL_START_SCALE = 2.2;
const SIGIL_SPIN = 0.6;
const CORE_COLOR = 0xffd080;
const CORE_ALPHA = 0.9;
const CORE_RADIUS_M = 0.45;
const CORE_HEIGHT_M = 0.5;

/** Light pillar and ground pulse: warm, additive, fade with the beacon. */
const BEAM_COLOR = 0xffd080;
const BEAM_ALPHA = 0.22;
const PULSE_ALPHA = 0.6;

/** answers: small ring hovering above the responder. */
const ANSWER_COLOR = 0xffd56a;
const ANSWER_ALPHA = 0.9;
const MARKER_HEIGHT_M = 2.4;
const MARKER_SPIN = 1.6;
const MARKER_BOB_M = 0.15;

type Flash = { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; startAt: number };

type Beacon = {
  req: HelpRequest;
  group: THREE.Group;
  flames: THREE.Mesh[];
  material: THREE.MeshBasicMaterial;
  beam: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  pulse: THREE.Mesh;
  pulseMat: THREE.MeshBasicMaterial;
  flashed: boolean;
  flash: Flash | null;
};

type Kindling = {
  startedAt: number;
  readyAt: number;
  duration: number;
  group: THREE.Group;
  embers: THREE.Points;
  emberAttr: THREE.BufferAttribute;
  emberMat: THREE.PointsMaterial;
  /** Per-ember start angle and start radius, fixed at creation. */
  emberAngle: Float32Array;
  emberRadius: Float32Array;
  sigil: THREE.Mesh;
  sigilMat: THREE.MeshBasicMaterial;
  core: THREE.Mesh;
  coreMat: THREE.MeshBasicMaterial;
};

type Marker = {
  requestId: number;
  responderId: string;
  expiresAt: number;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
};

/** Smoke-style helpers: these meshes never block the camera or get picked. */
function quiet<T extends THREE.Mesh | THREE.Points>(obj: T): T {
  obj.raycast = () => {};
  obj.userData.skipCameraCollision = true;
  return obj;
}

function fadeOf(expiresAt: number, now: number): number {
  return THREE.MathUtils.clamp((expiresAt - now) / FADE_OUT_SEC, 0, 1);
}

/** Overshoot ease: 0 -> 1, peaks slightly above 1 near the end. */
function easeOutBack(t: number): number {
  const c3 = FLAME_OVERSHOOT + 1;
  const u = t - 1;
  return 1 + c3 * u * u * u + FLAME_OVERSHOOT * u * u;
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

export function createHelpVisuals(scene: THREE.Scene): HelpVisuals {
  const flameGeos = FLAME_LAYERS.map(({ radius, height }) =>
    new THREE.ConeGeometry(radius, height, 10, 1, true).translate(0, height / 2, 0),
  );
  const markerGeo = new THREE.RingGeometry(0.26, 0.34, 24).rotateX(-Math.PI / 2);
  const flashGeo = new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2);
  const sigilGeo = new THREE.RingGeometry(0.94, 1, 64).rotateX(-Math.PI / 2);
  const coreGeo = new THREE.SphereGeometry(1, 12, 8);
  // Light pillar: open tapered cylinder, base at the ground. Readable from afar, one shared geometry.
  const B = CONFIG.visualSupport.beacon;
  const beamGeo = new THREE.CylinderGeometry(B.beamRadiusM * 0.35, B.beamRadiusM, B.beamHeightM, 14, 1, true).translate(
    0,
    B.beamHeightM / 2,
    0,
  );
  const pulseGeo = new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2);

  const beacons: Beacon[] = [];
  const kindlings: Kindling[] = [];
  const markers: Marker[] = [];

  const makeBeacon = (req: HelpRequest): Beacon => {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(FIHURY_COLOR).multiplyScalar(B.flameHdr),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const group = new THREE.Group();
    group.position.set(req.x, GROUND_Y, req.z);
    const flames = flameGeos.map((geo) => {
      const mesh = quiet(new THREE.Mesh(geo, material));
      group.add(mesh);
      return mesh;
    });
    const beamMat = new THREE.MeshBasicMaterial({
      color: BEAM_COLOR,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam = quiet(new THREE.Mesh(beamGeo, beamMat));
    beam.scale.set(1, 0, 1);
    group.add(beam);
    const pulseMat = new THREE.MeshBasicMaterial({
      color: BEAM_COLOR,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const pulse = quiet(new THREE.Mesh(pulseGeo, pulseMat));
    pulse.position.y = GROUND_Y + 0.04;
    group.add(pulse);
    scene.add(group);
    return { req, group, flames, material, beam, beamMat, pulse, pulseMat, flashed: false, flash: null };
  };

  const retireFlash = (b: Beacon): void => {
    if (!b.flash) return;
    b.flash.mesh.removeFromParent();
    b.flash.material.dispose();
    b.flash = null;
  };

  const retireBeacon = (b: Beacon): void => {
    retireFlash(b);
    scene.remove(b.group);
    b.material.dispose();
    b.beamMat.dispose();
    b.pulseMat.dispose();
  };

  const retireMarker = (m: Marker): void => {
    m.mesh.removeFromParent();
    m.material.dispose();
  };

  const retireKindling = (k: Kindling): void => {
    scene.remove(k.group);
    k.embers.geometry.dispose();
    k.emberMat.dispose();
    k.sigilMat.dispose();
    k.coreMat.dispose();
  };

  const makeKindling = (ritual: Ritual): Kindling => {
    const emberAngle = new Float32Array(EMBER_COUNT);
    const emberRadius = new Float32Array(EMBER_COUNT);
    for (let i = 0; i < EMBER_COUNT; i++) {
      // Golden-ratio jitter keeps the spread deterministic without a random source.
      const jitter = (i * 0.618034) % 1;
      emberAngle[i] = (i / EMBER_COUNT) * TAU + jitter * 0.5;
      emberRadius[i] = EMBER_RING_M * (0.65 + 0.35 * jitter);
    }
    const emberAttr = new THREE.BufferAttribute(new Float32Array(EMBER_COUNT * 3), 3);
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', emberAttr);
    const emberMat = new THREE.PointsMaterial({
      color: EMBER_COLOR,
      size: EMBER_SIZE_M,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const embers = quiet(new THREE.Points(emberGeo, emberMat));
    embers.frustumCulled = false;

    const sigilMat = new THREE.MeshBasicMaterial({
      color: SIGIL_COLOR,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const sigil = quiet(new THREE.Mesh(sigilGeo, sigilMat));
    sigil.position.y = GROUND_Y + 0.02;

    const coreMat = new THREE.MeshBasicMaterial({
      color: CORE_COLOR,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const core = quiet(new THREE.Mesh(coreGeo, coreMat));
    core.position.y = CORE_HEIGHT_M;

    const group = new THREE.Group();
    group.position.set(ritual.x, GROUND_Y, ritual.z);
    group.add(embers, sigil, core);
    scene.add(group);

    return {
      startedAt: ritual.startedAt,
      readyAt: ritual.readyAt,
      duration: Math.max(1e-6, ritual.readyAt - ritual.startedAt),
      group,
      embers,
      emberAttr,
      emberMat,
      emberAngle,
      emberRadius,
      sigil,
      sigilMat,
      core,
      coreMat,
    };
  };

  const makeFlash = (b: Beacon, startAt: number): Flash => {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(FLASH_COLOR).multiplyScalar(B.flashHdr),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = quiet(new THREE.Mesh(flashGeo, material));
    mesh.position.y = GROUND_Y + 0.03;
    b.group.add(mesh);
    return { mesh, material, startAt };
  };

  const updateBeacon = (b: Beacon, now: number): void => {
    const fade = fadeOf(b.req.expiresAt, now);
    const growth = ignitionProgress(b.req, now);
    const scale = FLAME_SPARK_SCALE + (1 - FLAME_SPARK_SCALE) * easeOutBack(growth);
    const alpha = FLAME_SPARK_ALPHA + (1 - FLAME_SPARK_ALPHA) * growth;
    b.material.opacity =
      FIHURY_ALPHA * fade * alpha * (0.8 + 0.2 * Math.sin(now * FLICKER_SPEED * 2));
    for (let f = 0; f < b.flames.length; f++) {
      const wob = now * FLICKER_SPEED + FLAME_LAYERS[f]!.phase;
      b.flames[f]!.scale.set(
        scale * (1 + 0.1 * Math.sin(wob)),
        scale * (1 + 0.15 * Math.sin(wob * 1.3)),
        scale * (1 + 0.1 * Math.cos(wob)),
      );
    }

    // Pillar rises with the ignition and flickers gently; the ground ring pulses outward.
    b.beam.scale.y = easeOutCubic(growth);
    b.beamMat.opacity = BEAM_ALPHA * fade * growth * (0.85 + 0.15 * Math.sin(now * FLICKER_SPEED));
    const cycle = ((now - b.req.raisedAt) / B.pulseSec) % 1;
    const ringT = cycle < 0 ? cycle + 1 : cycle;
    b.pulse.scale.setScalar(THREE.MathUtils.lerp(0.8, B.pulseRingMaxM, ringT));
    b.pulseMat.opacity = PULSE_ALPHA * fade * growth * (1 - ringT);

    if (!b.flashed && now >= b.req.raisedAt) {
      b.flashed = true;
      b.flash = makeFlash(b, b.req.raisedAt);
    }
    if (b.flash) {
      const t = (now - b.flash.startAt) / FLASH_SEC;
      if (t >= 1) {
        retireFlash(b);
      } else {
        const clamped = THREE.MathUtils.clamp(t, 0, 1);
        b.flash.mesh.scale.setScalar(
          THREE.MathUtils.lerp(FLASH_START_M, FLASH_END_M, easeOutCubic(clamped)),
        );
        b.flash.material.opacity = FLASH_ALPHA * (1 - clamped);
      }
    }
  };

  const updateKindling = (k: Kindling, now: number): void => {
    const p = THREE.MathUtils.clamp((now - k.startedAt) / k.duration, 0, 1);
    const arr = k.emberAttr.array as Float32Array;
    for (let i = 0; i < EMBER_COUNT; i++) {
      const stagger = (i / EMBER_COUNT) * EMBER_STAGGER;
      const e = THREE.MathUtils.clamp((p - stagger) / (1 - EMBER_STAGGER), 0, 1);
      const angle = k.emberAngle[i]! + e * EMBER_TURNS * TAU;
      const r = k.emberRadius[i]! * (1 - e);
      arr[i * 3] = Math.cos(angle) * r;
      arr[i * 3 + 1] = EMBER_LIFT_M * e;
      arr[i * 3 + 2] = Math.sin(angle) * r;
    }
    k.emberAttr.needsUpdate = true;
    k.emberMat.opacity = EMBER_ALPHA * p;

    k.sigil.rotation.y = now * SIGIL_SPIN;
    k.sigil.scale.setScalar(
      SIGIL_RADIUS_M * THREE.MathUtils.lerp(SIGIL_START_SCALE, 1, easeOutCubic(p)),
    );
    k.sigilMat.opacity = SIGIL_ALPHA * p;

    k.core.scale.setScalar(CORE_RADIUS_M * p);
    k.coreMat.opacity = CORE_ALPHA * p;
  };

  const updateMarker = (m: Marker, now: number): void => {
    m.material.opacity = ANSWER_ALPHA * fadeOf(m.expiresAt, now);
    m.mesh.rotation.y = now * MARKER_SPIN;
    m.mesh.position.y = MARKER_HEIGHT_M + MARKER_BOB_M * Math.sin(now * 2);
  };

  return {
    showRequest(req) {
      if (beacons.some((b) => b.req.id === req.id)) return;
      // Cap: when too many beacons burn at once, the oldest visual drops (gameplay is unaffected).
      while (beacons.length >= B.maxVisible) retireBeacon(beacons.shift()!);
      beacons.push(makeBeacon(req));
    },

    showRitual(ritual) {
      if (kindlings.some((k) => k.startedAt === ritual.startedAt)) return;
      kindlings.push(makeKindling(ritual));
    },

    markAnswer(req, responderId, responderMesh) {
      if (markers.some((m) => m.requestId === req.id && m.responderId === responderId)) return;
      const material = new THREE.MeshBasicMaterial({
        color: ANSWER_COLOR,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = quiet(new THREE.Mesh(markerGeo, material));
      mesh.position.y = MARKER_HEIGHT_M;
      responderMesh.add(mesh);
      markers.push({ requestId: req.id, responderId, expiresAt: req.expiresAt, mesh, material });
    },

    update(now, _dt) {
      // Allocation-free: the ember buffer, sigil and core are written in place.
      for (let i = kindlings.length - 1; i >= 0; i--) {
        const k = kindlings[i]!;
        if (now >= k.readyAt) {
          retireKindling(k);
          kindlings.splice(i, 1);
        } else {
          updateKindling(k, now);
        }
      }
      for (let i = beacons.length - 1; i >= 0; i--) {
        const b = beacons[i]!;
        if (now >= b.req.expiresAt) {
          retireBeacon(b);
          beacons.splice(i, 1);
        } else {
          updateBeacon(b, now);
        }
      }
      for (let i = markers.length - 1; i >= 0; i--) {
        const m = markers[i]!;
        if (now >= m.expiresAt) {
          retireMarker(m);
          markers.splice(i, 1);
        } else {
          updateMarker(m, now);
        }
      }
    },

    dispose() {
      for (const k of kindlings) retireKindling(k);
      for (const b of beacons) retireBeacon(b);
      for (const m of markers) retireMarker(m);
      kindlings.length = 0;
      beacons.length = 0;
      markers.length = 0;
      for (const geo of flameGeos) geo.dispose();
      markerGeo.dispose();
      flashGeo.dispose();
      sigilGeo.dispose();
      coreGeo.dispose();
      beamGeo.dispose();
      pulseGeo.dispose();
    },
  };
}
