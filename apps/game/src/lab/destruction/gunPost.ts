import * as THREE from 'three';
import { BALL_GEOM, BALL_MAT, BALL_R, ironMaterial, markNoCollide, woodMaterial } from './cannonModel';

/**
 * Gun post emplacement. Built in cannon-local space: the cannon's home is the origin, the barrel
 * points along +Z. The returned group sits at `at` with rotation `yaw`, so pass the cannon's home
 * x/z and yaw 0 from the wiring. Keep the rear stand point (0, 0, -1.5) clear: nothing within
 * 1.2 m of it, and the muzzle lane (|x| < 1.2 at z > 0) open.
 */

export type GunPostCollider = { halfExtents: THREE.Vector3; center: THREE.Vector3 };

let wickerMat: THREE.MeshStandardMaterial | null = null;

/** Plain-weave wattle: diagonal strands alternate over/under per cell. Baked once. */
function wickerMaterial(): THREE.MeshStandardMaterial {
  if (wickerMat) return wickerMat;
  const size = 128;
  const n = 8;
  const cell = size / n;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#4e3a22';
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = 'round';
  ctx.lineWidth = cell * 0.42;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x0 = i * cell;
      const y0 = j * cell;
      const x1 = x0 + cell;
      const y1 = y0 + cell;
      const even = (i + j) % 2 === 0;
      // Pass 0 draws the under strands, pass 1 the over strands, so each crossing reads as woven.
      for (const pass of [0, 1]) {
        for (const s of [0, 1]) {
          const over = (s === 0) === even;
          if ((pass === 1) !== over) continue;
          ctx.strokeStyle = over ? '#a7834f' : '#6a4a2a';
          ctx.beginPath();
          if (s === 0) {
            ctx.moveTo(x0, y1);
            ctx.lineTo(x1, y0);
          } else {
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
          }
          ctx.stroke();
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  wickerMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 });
  return wickerMat;
}

function mesh(geom: THREE.BufferGeometry, mat: THREE.Material, pos: [number, number, number]): THREE.Mesh {
  const m = new THREE.Mesh(geom, mat);
  m.position.set(pos[0], pos[1], pos[2]);
  return m;
}

export function buildGunPost(
  at: { x: number; z: number },
  yaw: number,
): { group: THREE.Group; colliders: GunPostCollider[] } {
  const group = new THREE.Group();
  group.name = 'lab-gun-post';
  group.position.set(at.x, 0, at.z);
  group.rotation.y = yaw;

  const wicker = wickerMaterial();
  const wood = woodMaterial();
  const iron = ironMaterial();
  const colliders: GunPostCollider[] = [];

  // Solid gabions: side flanks (open embrasure at the front) and rear corner blocks.
  const gabions: { c: [number, number, number]; s: [number, number, number] }[] = [
    { c: [-1.5, 0.5, 0.2], s: [0.5, 1.0, 2.2] },
    { c: [1.5, 0.5, 0.2], s: [0.5, 1.0, 2.2] },
    { c: [-2.3, 0.35, -2.3], s: [0.9, 0.7, 0.9] },
    { c: [2.3, 0.35, -2.3], s: [0.9, 0.7, 0.9] },
  ];
  for (const g of gabions) {
    const geom = new THREE.BoxGeometry(g.s[0], g.s[1], g.s[2]);
    group.add(mesh(geom, wicker, g.c));
    colliders.push({
      halfExtents: new THREE.Vector3(g.s[0] / 2, g.s[1] / 2, g.s[2] / 2),
      center: new THREE.Vector3(g.c[0], g.c[1], g.c[2]),
    });
  }
  // Corner stakes on the flank ends, poking above the weave.
  const stakeGeom = new THREE.CylinderGeometry(0.05, 0.05, 1.2, 6);
  for (const sx of [-1.5, 1.5]) {
    for (const sz of [-0.9, 1.3]) group.add(mesh(stakeGeom, wood, [sx, 0.6, sz]));
  }

  // Ball stack: a triangle of three with one on top, reusing the cannonball look.
  const ballBase: [number, number, number] = [2.2, 0, -0.3];
  for (const [dx, dy, dz] of [
    [0, BALL_R, 0],
    [0.32, BALL_R, 0],
    [0.16, BALL_R, 0.277],
    [0.16, BALL_R + 0.26, 0.092],
  ] as const) {
    group.add(mesh(BALL_GEOM, BALL_MAT, [ballBase[0] + dx, dy, ballBase[2] + dz]));
  }

  // Powder keg with two iron hoops.
  const kegX = -2.2;
  const kegZ = 0.9;
  group.add(mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.6, 12), wood, [kegX, 0.3, kegZ]));
  const hoopGeom = new THREE.TorusGeometry(0.295, 0.02, 6, 16);
  for (const hy of [0.12, 0.48]) {
    const hoop = mesh(hoopGeom, iron, [kegX, hy, kegZ]);
    hoop.rotation.x = Math.PI / 2;
    group.add(hoop);
  }

  // Wooden bucket with an iron hoop.
  const bucketX = 2.2;
  const bucketZ = 0.8;
  group.add(mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.3, 12), wood, [bucketX, 0.15, bucketZ]));
  const bucketHoop = mesh(new THREE.TorusGeometry(0.19, 0.012, 6, 14), iron, [bucketX, 0.26, bucketZ]);
  bucketHoop.rotation.x = Math.PI / 2;
  group.add(bucketHoop);

  // Rammer leaning against the left flank's outer face: base on the ground, head at the top.
  const rammer = new THREE.Group();
  rammer.name = 'lab-gun-rammer';
  rammer.position.set(-2.2, 0, -0.3);
  rammer.rotation.z = -0.25;
  rammer.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6), wood, [0, 0.8, 0]));
  rammer.add(mesh(new THREE.BoxGeometry(0.16, 0.14, 0.2), wood, [0, 1.6, 0]));
  group.add(rammer);

  markNoCollide(group);
  return { group, colliders };
}
