// Self-check for vault afterimages (pool, pose copy, fade, dispose): `node scripts/check-vault-ghosts.mjs`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const THREE = await import('three');
  const { createVaultGhosts } = await vite.ssrLoadModule('/src/feel/vaultGhosts.ts');

  // Fake hero: a root with a skinned mesh driven by a two-bone skeleton.
  const source = new THREE.Group();
  const hip = new THREE.Bone();
  const spine = new THREE.Bone();
  hip.add(spine);
  source.add(hip);
  const geo = new THREE.BoxGeometry(0.2, 1, 0.2);
  const skinned = new THREE.SkinnedMesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0x884422 }),
  );
  skinned.bind(new THREE.Skeleton([hip, spine]));
  source.add(skinned);
  source.updateMatrixWorld(true);

  const scene = new THREE.Scene();
  const fadeSec = 0.4;
  const opacity = 0.5;
  const ghosts = createVaultGhosts(scene, source, { fadeSec, opacity });
  const visibleCount = () => scene.children.filter((c) => c.visible).length;

  // Pool: default count 4, all hidden at creation.
  assert.equal(scene.children.length, 4);
  assert.equal(visibleCount(), 0);

  // Spawn shows one ghost at the requested spot with the source's pose.
  spine.rotation.z = 0.7;
  source.updateMatrixWorld(true);
  ghosts.spawn({ x: 3, y: 0, z: -2 }, 0);
  assert.equal(visibleCount(), 1);
  const ghost = scene.children.find((c) => c.visible);
  assert.deepEqual([ghost.position.x, ghost.position.y, ghost.position.z], [3, 0, -2]);
  const ghostBones = [];
  ghost.traverse((o) => o.isBone && ghostBones.push(o));
  assert.equal(ghostBones.length, 2);
  assert.ok(Math.abs(ghostBones[1].quaternion.z - spine.quaternion.z) < 1e-9);

  // Fade: half-way is half opacity; past fadeSec it is hidden.
  ghosts.update(fadeSec / 2);
  let mat = ghost.getObjectByProperty('type', 'SkinnedMesh').material;
  assert.ok(Math.abs(mat.opacity - opacity / 2) < 1e-9, `opacity ${mat.opacity}`);
  assert.equal(mat.transparent, true);
  assert.equal(mat.depthWrite, false);
  ghosts.update(fadeSec);
  assert.equal(visibleCount(), 0);
  assert.equal(mat.opacity, 0);

  // Round robin: 5 spawns into 4 slots keep all 4 visible (oldest recycled).
  for (let i = 0; i < 5; i += 1) ghosts.spawn({ x: i, y: 0, z: 0 }, 0);
  assert.equal(visibleCount(), 4);

  // Dispose removes every ghost from the scene.
  ghosts.dispose();
  assert.equal(scene.children.length, 0);

  console.log('check-vault-ghosts: ok');
} finally {
  await vite.close();
}

