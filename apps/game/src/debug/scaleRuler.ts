import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

/**
 * Debug meter language: 1 m / 2 m posts + human silhouette at world.humanHeight.
 * Hidden by default; toggle with Backquote.
 */
export function createScaleRuler(
  scene: THREE.Scene,
  origin: THREE.Vector3 = new THREE.Vector3(2.5, 0, 8),
): THREE.Group {
  const root = new THREE.Group();
  root.name = 'scaleRuler';
  root.visible = false;
  root.position.copy(origin);
  root.userData.skipCameraCollision = true;

  const postMat = new THREE.MeshStandardMaterial({
    color: 0xe8dcc8,
    roughness: 0.7,
    metalness: 0.05,
  });
  const markMat = new THREE.MeshStandardMaterial({
    color: 0x8b1a1a,
    roughness: 0.6,
    metalness: 0.1,
  });
  const silhouetteMat = new THREE.MeshStandardMaterial({
    color: 0x3a342c,
    roughness: 0.85,
    metalness: 0,
  });

  for (const height of CONFIG.world.rulerPosts) {
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.05, height, 8),
      postMat,
    );
    post.position.set(height === 1 ? 0 : 0.45, height / 2, 0);
    post.castShadow = true;
    root.add(post);

    // Tick at top
    const tick = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.04, 0.04),
      markMat,
    );
    tick.position.set(post.position.x, height, 0);
    root.add(tick);
  }

  // Human silhouette: legs + torso + head at humanHeight
  const H = CONFIG.world.humanHeight;
  const sil = new THREE.Group();
  sil.position.set(1.1, 0, 0);

  const legH = H * 0.42;
  const torsoH = H * 0.38;
  const headR = H * 0.1;
  const legs = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, legH, 0.16),
    silhouetteMat,
  );
  legs.position.y = legH / 2;
  const torso = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, torsoH, 0.2),
    silhouetteMat,
  );
  torso.position.y = legH + torsoH / 2;
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(headR, 10, 8),
    silhouetteMat,
  );
  head.position.y = legH + torsoH + headR * 0.9;
  sil.add(legs, torso, head);
  root.add(sil);

  // Ground plate so the ruler is readable
  const plate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.9, 0.9, 0.04, 16),
    new THREE.MeshStandardMaterial({
      color: 0x5a4a32,
      roughness: 1,
      metalness: 0,
    }),
  );
  plate.position.y = 0.02;
  plate.receiveShadow = true;
  root.add(plate);

  scene.add(root);
  return root;
}
