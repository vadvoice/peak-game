// Standalone world page entry (world.html). Free-look camera over a seeded landscape.
import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import { buildStandaloneWorld, type StandaloneWorld } from './worldScene';

const cfg = CONFIG.standaloneWorld;

function seedFromUrl(): number {
  const raw = new URLSearchParams(location.search).get('seed');
  return raw !== null && /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : cfg.defaultSeed;
}

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, cfg.maxPixelRatio));
document.getElementById('app')!.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(cfg.cameraFovDeg, 1, cfg.cameraNearM, cfg.cameraFarM);
camera.position.set(0, cfg.cameraHeightM, cfg.cameraStartZ);
let yaw = 0;
let pitch = 0;
const keys = new Set<string>();
let dragging = false;

let seed = seedFromUrl();
let world: StandaloneWorld = buildStandaloneWorld(seed);
// Expose draw-call and triangle counts for the screenshot script.
(window as unknown as Record<string, unknown>).__standaloneWorld = () => ({
  seed,
  calls: renderer.info.render.calls,
  triangles: renderer.info.render.triangles,
});

/** Rebuild the landscape when the URL seed changes (back/forward or a pushState by a tool). */
function onPopState(): void {
  const next = seedFromUrl();
  if (next === seed) return;
  seed = next;
  world.dispose();
  world = buildStandaloneWorld(seed);
}

function resize(): void {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}

let last = -1;
function frame(t: number): void {
  if (last < 0) last = t;
  const dt = Math.min((t - last) / 1000, cfg.maxStepSec);
  last = t;

  const look = cfg.cameraLookRadPerSec * dt;
  if (keys.has('ArrowLeft')) yaw += look;
  if (keys.has('ArrowRight')) yaw -= look;
  if (keys.has('ArrowUp')) pitch += look;
  if (keys.has('ArrowDown')) pitch -= look;
  pitch = Math.max(-cfg.cameraPitchLimitRad, Math.min(cfg.cameraPitchLimitRad, pitch));

  const fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  const side = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  if (fwd !== 0 || side !== 0) {
    const norm = Math.hypot(fwd, side);
    const step = (cfg.cameraSpeedMps * dt) / norm;
    // Forward on XZ is (-sin yaw, -cos yaw); right is (cos yaw, -sin yaw).
    camera.position.x += (-Math.sin(yaw) * fwd + Math.cos(yaw) * side) * step;
    camera.position.z += (-Math.cos(yaw) * fwd - Math.sin(yaw) * side) * step;
  }
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  renderer.render(world.scene, camera);
}

window.addEventListener('keydown', (e) => keys.add(e.code));
window.addEventListener('keyup', (e) => keys.delete(e.code));
renderer.domElement.addEventListener('pointerdown', (e) => {
  dragging = true;
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointerup', () => (dragging = false));
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  yaw -= e.movementX * cfg.cameraMouseRadPerPx;
  pitch = Math.max(
    -cfg.cameraPitchLimitRad,
    Math.min(cfg.cameraPitchLimitRad, pitch - e.movementY * cfg.cameraMouseRadPerPx),
  );
});
window.addEventListener('resize', resize);
window.addEventListener('popstate', onPopState);
resize();
renderer.setAnimationLoop(frame);

window.addEventListener('pagehide', () => {
  renderer.setAnimationLoop(null);
  window.removeEventListener('resize', resize);
  window.removeEventListener('popstate', onPopState);
  world.dispose();
  renderer.dispose();
  renderer.domElement.remove();
});
