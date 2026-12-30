/**
 * Dev-only pose viewer for the skinned eagle rig (not shipped). Fixed camera, on-demand render.
 * window.eagleView.setPose(flapPhase, amp, fold, yawRad) poses the rig and renders one frame.
 */
import * as THREE from 'three';
import { EAGLE_TUNING } from '@peak/game-config';
import { createEagleRig, type EagleRig } from '../src/life/eagleRig';

const W = 960;
const H = 720;

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb9bcc0);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(20, 20),
  new THREE.MeshStandardMaterial({ color: 0x9a9a92, roughness: 0.95 }),
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

scene.add(new THREE.HemisphereLight(0xdfe8f0, 0x6b6b5e, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(3, 5, 4);
scene.add(sun);

// About 3 m from the eagle, a little above, a three-quarter side view so the wings read against the sky.
const camera = new THREE.PerspectiveCamera(35, W / H, 0.05, 50);
camera.position.set(2.1, 1.1, 2.1);
camera.lookAt(0, EAGLE_TUNING.model.heightM * 1.3 * 0.5, 0);

let rig: EagleRig | undefined;

window.eagleViewReady = createEagleRig(1.3).then((r) => {
  rig = r;
  scene.add(r.root);
  r.setFlap(0, 0);
  r.setFold(0);
  renderer.render(scene, camera);
});

window.eagleView = {
  setPose(flapPhase: number, amp: number, fold: number, yawRad: number): void {
    if (!rig) throw new Error('eagle rig not loaded yet (await window.eagleViewReady)');
    rig.setFlap(flapPhase, amp);
    rig.setFold(fold);
    rig.root.rotation.y = yawRad;
    renderer.render(scene, camera);
  },
};
