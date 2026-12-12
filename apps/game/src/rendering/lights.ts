import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

export function addLights(scene: THREE.Scene): THREE.DirectionalLight {
  const { hemiSky, hemiGround, hemiIntensity, sunColor, sunIntensity } =
    CONFIG.lights;

  const hemi = new THREE.HemisphereLight(hemiSky, hemiGround, hemiIntensity);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(sunColor, sunIntensity);
  sun.position.set(18, 32, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 140;
  // Cover elongated hub→fort strip (~80×160)
  const d = 55;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  scene.add(sun.target);

  return sun;
}
