import * as THREE from 'three';
import { COMBAT_TUNING } from '@peak/game-config';

/**
 * Ground impact of each spirit swing: a pooled crimson ring on the floor, grown to the move's radius
 * (a 7 m slash reads as a wide ring). Dust and shake are the caller's job (berserkFx).
 */

export type BerserkStrikeFx = {
  spawn(x: number, y: number, z: number, radiusM: number): void;
  update(dt: number): void;
  dispose(): void;
};

const POOL = 6;
const RING_COLOR = 0xff3a1a;

type Ring = { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number; radius: number };

export function createBerserkStrikeFx(scene: THREE.Scene): BerserkStrikeFx {
  const tune = COMBAT_TUNING.berserkSpirit;
  const geo = new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2);
  const rings: Ring[] = [];
  for (let i = 0; i < POOL; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: RING_COLOR,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.raycast = () => {};
    scene.add(mesh);
    rings.push({ mesh, mat, life: 0, radius: 0 });
  }
  let next = 0;

  return {
    spawn(x, y, z, radiusM) {
      const r = rings[next]!;
      next = (next + 1) % POOL;
      r.life = 1;
      r.radius = radiusM;
      r.mesh.position.set(x, y + 0.03, z);
      r.mesh.visible = true;
    },
    update(dt) {
      for (const r of rings) {
        if (r.life <= 0) continue;
        r.life = Math.max(0, r.life - dt / tune.strikeRingSec);
        const grow = 1 - r.life;
        r.mesh.scale.setScalar(0.2 + (r.radius - 0.2) * (1 - (1 - grow) ** 3));
        r.mat.opacity = 0.9 * r.life;
        if (r.life === 0) r.mesh.visible = false;
      }
    },
    dispose() {
      for (const r of rings) {
        r.mesh.removeFromParent();
        r.mat.dispose();
      }
      geo.dispose();
    },
  };
}
