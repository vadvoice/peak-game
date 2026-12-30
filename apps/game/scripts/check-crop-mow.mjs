// Self-check for mission crop mowing: `pnpm --filter @peak/game check-crop-mow`.
// Covers which stalks a melee cone cuts, that a cut stalk stays cut, and that a fallen stalk lies on the ground.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const THREE = await vite.ssrLoadModule('three');
  const { CROP_FX } = await vite.ssrLoadModule('@peak/game-config');
  const { createCropField } = await vite.ssrLoadModule('/src/world/cropField.ts');

  // Four stalks in a row on the ground: A and B in front of the hero, C far off, E above the hero's reach.
  const pts = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 0, 5],
    [0.2, 3, 0],
  ];
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 1, 0.1), new THREE.MeshStandardMaterial(), pts.length);
  const m = new THREE.Matrix4();
  pts.forEach(([x, y, z], i) => mesh.setMatrixAt(i, m.makeTranslation(x, y, z)));

  const field = createCropField();
  field.attach(mesh);
  assert.equal(field.stalks.length, pts.length);

  // Hero at (-0.5, 0) facing +X: A (0.5 ahead) and B (1.5 ahead) are in the cone; C is out of range; E is out of dy.
  const q = { x: -0.5, y: 0, z: 0, facingX: 1, facingZ: 0, range: 2, coneDot: 0.5, maxDy: 1 };
  const t0 = 10;
  assert.equal(field.cutInCone(q, t0), 2, 'cone hits A and B only');
  const [A, B, C, E] = field.stalks;
  assert.ok(A.cutAt >= 0 && B.cutAt >= 0, 'A and B cut');
  assert.equal(C.cutAt, -1, 'C out of range stays standing');
  assert.equal(E.cutAt, -1, 'E out of vertical reach stays standing');

  // A cut stalk stays cut: a second swing cuts nothing new there, and the fall stops once done.
  assert.equal(field.cutInCone(q, t0 + 0.05), 0, 'already-cut stalks are not cut again');
  field.advance(t0 + CROP_FX.fallSec + 0.5);
  const fallen = new THREE.Vector3(0, 1, 0).applyMatrix4(mesh.getMatrixAt(A.index, new THREE.Matrix4()));
  assert.ok(Math.abs(fallen.y) < 1e-3, `fallen tip lies on the ground (y=${fallen.y})`);
  assert.ok(Math.abs(fallen.x - 1) < 1e-3, `fallen tip falls toward the hero's swing (x=${fallen.x})`);
  field.advance(t0 + 5);
  const later = new THREE.Vector3(0, 1, 0).applyMatrix4(mesh.getMatrixAt(A.index, new THREE.Matrix4()));
  assert.ok(later.distanceTo(fallen) < 1e-6, 'stubble stays flat after the fall');
  assert.equal(A.cutAt, t0, 'cut time kept');

  // Standing stalk C is untouched by the falls.
  const standing = new THREE.Vector3(0, 1, 0).applyMatrix4(mesh.getMatrixAt(C.index, new THREE.Matrix4()));
  assert.ok(Math.abs(standing.y - 1) < 1e-6, 'standing stalk stays upright');

  console.log('check-crop-mow: ok');
} finally {
  await vite.close();
}
