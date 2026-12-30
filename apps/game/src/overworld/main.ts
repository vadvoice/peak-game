import '../styles/main.css';
import './overworld.css';
import * as THREE from 'three';
import { OVERWORLD_TUNING } from '@peak/game-config';
import { createBeacons, type BeaconHandle } from './beacons';
import { DISTRESS_SIGNALS, missionUrl } from './geo';
import { createHero, type HeroRig } from './hero';
import { readLiberated } from './liberation';
import { createMap } from './map';
import { playAnswerChime, playFrontClash, playMapStep, playSignalLaunch, playSignalOpen, preloadMapSfx, frontClashDelay, FRONT_CLASH_RANGE_M } from './mapSfx';
import { resumeAudio } from '../audio/context';
import { preloadMusic, setMusic } from '../audio/music';
import { updateSignalCall } from './signalCall';
import { createRipples } from './ripples';
import { createDarkMatter, createMotes, createStarfield } from './sky';
import { createInteractWorldPrompt } from '../ui/interactWorldPrompt';
import { createCoopPanel } from './coopPanel';
import { createSkyBirds, type SkyBirds } from '../life/skyBirds';

const app = document.getElementById('app')!;
preloadMapSfx();
const hud = document.createElement('div');
hud.id = 'overworld';
hud.innerHTML = `
  <header class="ow-brand">
    <h1>Volya</h1>
    <p>Greater Ukraine, the years of the Horde</p>
    <p class="ow-count" aria-live="polite"></p>
    <p class="ow-fronts" aria-live="polite"></p>
  </header>
  <section class="ow-dialog" role="dialog" aria-modal="true" aria-labelledby="ow-dialog-title" hidden>
    <h2 id="ow-dialog-title" class="ow-dialog-title"></h2>
    <p class="ow-dialog-call"></p>
    <p class="ow-dialog-status"></p>
    <p class="ow-dialog-keys">E start · Esc close</p>
  </section>
  <p class="ow-help">WASD move · Shift ride · drag orbit · wheel zoom · E open a signal</p>
  <p class="ow-loading">Raising the map…</p>
  <div class="ow-dive" aria-hidden="true"><p class="ow-dive-text"></p></div>
`;
app.appendChild(hud);
createCoopPanel(hud);
const dialogEl = hud.querySelector<HTMLElement>('.ow-dialog')!;
const dialogTitle = hud.querySelector<HTMLElement>('.ow-dialog-title')!;
const dialogCall = hud.querySelector<HTMLElement>('.ow-dialog-call')!;
const dialogStatus = hud.querySelector<HTMLElement>('.ow-dialog-status')!;
const countEl = hud.querySelector<HTMLElement>('.ow-count')!;
const frontsEl = hud.querySelector<HTMLElement>('.ow-fronts')!;
const loadingEl = hud.querySelector<HTMLElement>('.ow-loading')!;
const diveEl = hud.querySelector<HTMLElement>('.ow-dive')!;
const diveText = hud.querySelector<HTMLElement>('.ow-dive-text')!;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x03040b, 1);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
app.insertBefore(renderer.domElement, hud);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 700);

// Lights: a sky and sun that drift between aurora tints. No point light: the beacons carry the glow.
const hemi = new THREE.HemisphereLight(0x9fb8ff, 0x1a1020, 1.7);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xcfe4ff, 1.4);
sun.position.set(-8, 14, 6);
scene.add(sun);
const SKY_A = new THREE.Color(0x7fa6ff);
const SKY_B = new THREE.Color(0x9bffd9);
const SUN_A = new THREE.Color(0xb7a6ff);
const SUN_B = new THREE.Color(0xa8ffd8);
const tint = new THREE.Color();

const stars = createStarfield();
scene.add(stars);
const darkMatter = createDarkMatter();
scene.add(darkMatter.mesh);
const motes = createMotes();
scene.add(motes.points);

const map = createMap();
scene.add(map.group);

const liberated = readLiberated();
const beacons = createBeacons(scene);
for (const b of beacons.handles) {
  if (liberated.has(b.signal.id)) b.setState('liberated');
}
const ripples = createRipples();
scene.add(ripples.mesh);
/** Same E chip as the strip's interact prompt, floating above the nearest signal. */
const prompt = createInteractWorldPrompt(app);

const updatePixelRatio = (): void => {
  const pr = renderer.getPixelRatio();
  (stars.material as THREE.ShaderMaterial).uniforms.uPixel!.value = pr;
  (motes.points.material as THREE.ShaderMaterial).uniforms.uPixel!.value = pr;
};
updatePixelRatio();

function refreshCount(): void {
  const answered = DISTRESS_SIGNALS.filter((s) => liberated.has(s.id)).length;
  countEl.textContent = `Signals answered ${answered} / ${DISTRESS_SIGNALS.length}`;
  // Red spots are the hardest fronts, still burning on the north, east and south borders.
  const burning = DISTRESS_SIGNALS.filter((s) => s.hot && !liberated.has(s.id)).length;
  frontsEl.textContent = burning > 0 ? `Fronts burning: ${burning}` : '';
}
refreshCount();

// Hero starts at the map origin; loaded async so the sky and map show at once.
const hero: { rig: HeroRig | null } = { rig: null };
void createHero().then((rig) => {
  hero.rig = rig;
  scene.add(rig.root);
  loadingEl.hidden = true;
}).catch((err: unknown) => {
  loadingEl.textContent = 'The map could not load. Reload the page.';
  console.error(err);
});

// Input.
const keys = new Set<string>();
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
window.addEventListener('keydown', (e) => {
  // Typing in the co-op code field or using its buttons must not move the hero or open a signal.
  if (e.target instanceof Element && e.target.closest('.ow-coop')) return;
  resumeAudio();
  preloadMusic();
  setMusic('landing');
  if (MOVE_KEYS.has(e.code) || e.code === 'Space') e.preventDefault();
  if (dialogId) {
    if (e.code === 'Escape') closeDialog();
    else if (e.code === 'KeyE' && !e.repeat) answer(dialogId);
  } else if (e.code === 'KeyE' && !e.repeat && nearest) {
    openDialog(nearest.signal.id);
  }
  keys.add(e.code);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

let yaw = 0;
let dist: number = OVERWORLD_TUNING.camera.distance;
let dragging = false;
let lastX = 0;
renderer.domElement.addEventListener('pointerdown', (e) => {
  dragging = true;
  lastX = e.clientX;
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointerup', () => (dragging = false));
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  yaw -= (e.clientX - lastX) * OVERWORLD_TUNING.camera.orbitPerPx;
  lastX = e.clientX;
});
renderer.domElement.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const { minDistance, maxDistance, zoomPerPx } = OVERWORLD_TUNING.camera;
    dist = THREE.MathUtils.clamp(dist + e.deltaY * zoomPerPx, minDistance, maxDistance);
  },
  { passive: false },
);

// Hero state and the answer prompt.
const heroPos = new THREE.Vector3();
const heroVel = new THREE.Vector3();
// Sky birds circle the hero, as on the strip. The map is flat (y = 0), so the ground height is zero.
let skyBirds: SkyBirds | null = null;
createSkyBirds(
  scene,
  () => ({ x: heroPos.x, z: heroPos.z }),
  () => 0,
)
  .then((birds) => {
    skyBirds = birds;
  })
  .catch((err: unknown) => {
    console.warn('Sky birds could not load; the overworld runs without them.', err);
  });
let heroYaw = 0;
let stride = 0;
let footSide = 1;
type Nearest = { signal: BeaconHandle['signal']; distance: number; at: THREE.Vector3 };
let nearest: Nearest | null = null;
let leaving = false;
/** Mission dialog: the signal id it shows, or null when closed. Freezes movement while open. */
let dialogId: string | null = null;

function openDialog(id: string): void {
  const s = DISTRESS_SIGNALS.find((d) => d.id === id);
  if (!s) return;
  dialogId = id;
  dialogTitle.textContent = s.name;
  dialogCall.textContent = `${s.call}${s.hot ? ' The hardest fight on this front.' : ''}`;
  dialogStatus.textContent = liberated.has(id) ? 'Already free. Ride back into the battle.' : 'Not yet answered.';
  dialogEl.hidden = false;
  playSignalOpen();
}

function closeDialog(): void {
  dialogId = null;
  dialogEl.hidden = true;
}

/** Dive into a signal: the camera drops into its beacon, memory ink rises, then the battle loads. */
const dive = { active: false, t0: 0, dur: 0, url: '', name: '', rings: 0 };
const diveTo = new THREE.Vector3();
const diveFrom = new THREE.Vector3();

function answer(id: string): void {
  if (leaving) return;
  leaving = true;
  closeDialog();
  playAnswerChime();
  playSignalLaunch();
  const handle = beacons.handles.find((h) => h.signal.id === id);
  const signal = DISTRESS_SIGNALS.find((s) => s.id === id);
  if (!handle || !signal) {
    window.location.assign(`/strip.html?mission=${encodeURIComponent(id)}`);
    return;
  }
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  dive.active = true;
  dive.t0 = elapsed;
  dive.dur = calm ? OVERWORLD_TUNING.dive.reducedDuration : OVERWORLD_TUNING.dive.duration;
  dive.url = missionUrl(signal);
  dive.name = signal.name;
  dive.rings = 0;
  diveFrom.copy(heroPos);
  diveTo.copy(handle.position);
  diveText.textContent = `Diving into the memory of ${signal.name}…`;
  document.body.classList.add('is-leaving');
}

/** Camera and overlay for the dive; returns true while it runs. */
function updateDive(t: number): boolean {
  if (!dive.active) return false;
  const p = THREE.MathUtils.clamp((t - dive.t0) / dive.dur, 0, 1);
  const e = p * p * p;
  // Fly the look target into the beacon and pull the lens wider, so the scene rushes past.
  const target = new THREE.Vector3().lerpVectors(diveFrom, diveTo, e);
  target.y = 1.2 + (2.4 - 1.2) * e;
  const off = THREE.MathUtils.lerp(dist, 1.4, e);
  const height = THREE.MathUtils.lerp(OVERWORLD_TUNING.camera.height, 0.6, e);
  camera.position.set(target.x + Math.sin(yaw) * off, target.y + height, target.z + Math.cos(yaw) * off);
  camera.lookAt(target);
  camera.fov = 50 + 45 * e;
  camera.updateProjectionMatrix();
  // Memory ink rises from the edges once the dive is under way.
  diveEl.style.opacity = String(THREE.MathUtils.smoothstep(p, 0.3, 1));
  // Ripples ring outward from the beacon as the dive deepens.
  if (dive.rings < 4 && p > 0.12 * (dive.rings + 1)) {
    ripples.spawn(diveTo.x, diveTo.z, t, 1);
    dive.rings += 1;
  }
  if (p >= 1) {
    dive.active = false;
    window.location.assign(dive.url);
  }
  return true;
}

function nearestSignal(): Nearest | null {
  let best: Nearest | null = null;
  for (const b of beacons.handles) {
    const d = Math.hypot(b.position.x - heroPos.x, b.position.z - heroPos.z);
    if (d <= OVERWORLD_TUNING.answerRange && (!best || d < best.distance)) {
      best = { signal: b.signal, distance: d, at: b.position };
    }
  }
  return best;
}

function updateHeroMotion(dt: number): void {
  if (dive.active) return;
  const { walkSpeed, sprintSpeed, turnRate } = OVERWORLD_TUNING.hero;
  // Camera-relative: forward points away from the camera, right is 90° clockwise on the map.
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  let ix = 0;
  let iz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) { ix += fx; iz += fz; }
  if (keys.has('KeyS') || keys.has('ArrowDown')) { ix -= fx; iz -= fz; }
  if (keys.has('KeyD') || keys.has('ArrowRight')) { ix += rx; iz += rz; }
  if (keys.has('KeyA') || keys.has('ArrowLeft')) { ix -= rx; iz -= rz; }
  // The mission dialog holds the hero still.
  const len = dialogId ? 0 : Math.hypot(ix, iz);
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const speed = len > 0 ? (sprint ? sprintSpeed : walkSpeed) : 0;
  if (len > 0) {
    heroVel.set((ix / len) * speed, 0, (iz / len) * speed);
    const target = Math.atan2(heroVel.x, heroVel.z);
    heroYaw += wrapAngle(target - heroYaw) * (1 - Math.exp(-turnRate * dt));
  } else {
    heroVel.set(0, 0, 0);
  }
  heroPos.addScaledVector(heroVel, dt);
  // Stay on the playable disc; the dark matter lies past it.
  const r = Math.hypot(heroPos.x, heroPos.z);
  const limit = OVERWORLD_TUNING.map.worldRadius;
  if (r > limit) heroPos.multiplyScalar(limit / r);
  // Footfalls: a ripple every step, alternating feet, stronger when running.
  if (speed > 0) {
    stride += speed * dt;
    if (stride >= OVERWORLD_TUNING.hero.stepLength) {
      stride -= OVERWORLD_TUNING.hero.stepLength;
      const side = footSide * 0.22;
      footSide = -footSide;
      const px = heroPos.x + Math.cos(heroYaw) * side;
      const pz = heroPos.z - Math.sin(heroYaw) * side;
      ripples.spawn(px, pz, elapsed, speed > walkSpeed ? 1 : 0.7);
      playMapStep(speed > walkSpeed ? 1 : 0.7);
    }
  } else {
    stride = OVERWORLD_TUNING.hero.stepLength * 0.5;
  }
  if (hero.rig) {
    hero.rig.root.position.x = heroPos.x;
    hero.rig.root.position.z = heroPos.z;
    hero.rig.root.rotation.y = heroYaw;
    hero.rig.update(dt, speed);
  }
}

/** Burning fronts clash now and then while the hero is near; the cooldown counts down only in range. */
const frontCooldown = new Map<string, number>();
function updateFrontSound(dt: number): void {
  for (const b of beacons.handles) {
    if (!b.signal.hot || liberated.has(b.signal.id)) continue;
    const d = Math.hypot(b.position.x - heroPos.x, b.position.z - heroPos.z);
    if (d > FRONT_CLASH_RANGE_M) continue;
    const left = (frontCooldown.get(b.signal.id) ?? Math.random() * 2) - dt;
    if (left <= 0) {
      playFrontClash(1 - d / FRONT_CLASH_RANGE_M);
      frontCooldown.set(b.signal.id, frontClashDelay());
    } else {
      frontCooldown.set(b.signal.id, left);
    }
  }
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Dev only: straight-down view for checking map shapes. */
let topDown = false;
function updateCamera(): void {
  const { height } = OVERWORLD_TUNING.camera;
  const target = new THREE.Vector3(heroPos.x, OVERWORLD_TUNING.camera.lookAtHeight, heroPos.z);
  if (topDown) {
    camera.position.set(heroPos.x, 260, heroPos.z + 0.001);
    camera.lookAt(heroPos.x, 0, heroPos.z);
    return;
  }
  camera.position.set(
    target.x + Math.sin(yaw) * dist,
    target.y + height,
    target.z + Math.cos(yaw) * dist,
  );
  camera.lookAt(target);
}

/** Metres to the nearest signal that is not yet answered, or null. Drives the whale call. */
function nearestUnansweredDistance(): number | null {
  let best: number | null = null;
  for (const b of beacons.handles) {
    if (liberated.has(b.signal.id)) continue;
    const d = Math.hypot(b.position.x - heroPos.x, b.position.z - heroPos.z);
    if (best === null || d < best) best = d;
  }
  return best;
}

/** Tooltip chip over the nearest signal; hidden while the dialog is open or a dive runs. */
function updatePrompt(): void {
  nearest = nearestSignal();
  updateSignalCall(leaving ? null : nearestUnansweredDistance());
  if (nearest && !dialogId && !leaving) prompt.setAnchor(nearest.at.x, 2.4, nearest.at.z);
  else prompt.clearAnchor();
}

/** Sky and sun drift between aurora tints. */
function updateLights(t: number): void {
  const drift = 0.5 + 0.5 * Math.sin(t * 0.05);
  hemi.color.copy(tint.copy(SKY_A).lerp(SKY_B, drift));
  sun.color.copy(tint.copy(SUN_A).lerp(SUN_B, 1 - drift));
  sun.intensity = 1.2 + 0.25 * Math.sin(t * 0.4);
}

// Frame loop.
const timer = new THREE.Timer();
timer.connect(document);
let elapsed = 0;
const tick = (timestamp?: number): void => {
  timer.update(timestamp);
  const dt = Math.min(timer.getDelta(), 0.05);
  const t = timer.getElapsed();
  elapsed = t;
  updateHeroMotion(dt);
  skyBirds?.update(dt, t);
  if (!updateDive(t)) updateCamera();
  updatePrompt();
  updateFrontSound(dt);
  updateLights(t);
  ripples.update(t);
  (stars.material as THREE.ShaderMaterial).uniforms.uTime!.value = t;
  darkMatter.update(t);
  motes.update(t);
  map.update(t);
  beacons.update(t);
  prompt.layout(camera, renderer.domElement);
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
};

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  updatePixelRatio();
});

heroPos.set(0, 0, 0);
updateCamera();
if (import.meta.env.DEV) {
  // Read/teleport hooks for scripts/check-overworld-walk.mjs. Absent in production builds.
  (window as unknown as { __overworld: unknown }).__overworld = {
    hero: () => ({ x: heroPos.x, z: heroPos.z }),
    place: (x: number, z: number) => heroPos.set(x, 0, z),
    top: (on: boolean) => {
      topDown = on;
    },
    signal: (id: string) => {
      const b = beacons.handles.find((h) => h.signal.id === id);
      return b ? { x: b.position.x, z: b.position.z } : null;
    },
  };
}
requestAnimationFrame(tick);
