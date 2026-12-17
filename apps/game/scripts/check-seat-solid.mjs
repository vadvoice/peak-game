/**
 * Pure checks for solid seating + KayKit collider filters.
 *
 * Usage (from repo root):
 *   node apps/game/scripts/check-seat-solid.mjs
 */
import { createServer } from 'vite';
import * as THREE from 'three';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

function close(a, b, eps = 1e-3) {
  return Math.abs(a - b) <= eps;
}

function namedMat(name, color = 0xffffff) {
  const m = new THREE.MeshStandardMaterial({ color });
  m.name = name;
  return m;
}

const server = await createServer({
  root: appRoot,
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
});

try {
  const bounds = await server.ssrLoadModule('/src/world/seatBounds.ts');
  const {
    bodySpaceBounds,
    collectBodySpaceMeshBoxes,
    clampRailHalfThickness,
    railCapBox,
    meshPassesSolidFilter,
    stripKayKitYardRails,
    supportContact,
    uprightLift,
    embedLift,
    SOLID_CLEARANCE_M,
    EMBED_CLEARANCE_M,
    EMBED_SAMPLE_RADIUS_M,
  } = bounds;

  const parent = new THREE.Group();
  parent.position.set(10, 3, -5);
  parent.rotation.y = 0.2;
  const root = new THREE.Group();
  root.scale.setScalar(4);
  root.rotation.y = 0.7;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.5));
  mesh.position.set(0.2, 1, -0.1);
  root.add(mesh);
  parent.add(root);
  parent.updateWorldMatrix(true, true);

  const local = bodySpaceBounds(root);
  const size = local.getSize(new THREE.Vector3());
  assert(close(size.x, 4) && close(size.y, 8) && close(size.z, 2), `scaled body size ${size.toArray()} expected 4, 8, 2`);

  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  root.getWorldPosition(pos);
  root.getWorldQuaternion(quat);
  const body = new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(1, 1, 1));
  const rebuilt = new THREE.Box3();
  const corner = new THREE.Vector3();
  for (let i = 0; i < 8; i++) {
    corner.set(
      i & 1 ? local.max.x : local.min.x,
      i & 2 ? local.max.y : local.min.y,
      i & 4 ? local.max.z : local.min.z,
    );
    corner.applyMatrix4(body);
    rebuilt.expandByPoint(corner);
  }
  const visual = new THREE.Box3().setFromObject(root);
  assert(
    close(rebuilt.min.x, visual.min.x) &&
      close(rebuilt.min.y, visual.min.y) &&
      close(rebuilt.min.z, visual.min.z) &&
      close(rebuilt.max.x, visual.max.x) &&
      close(rebuilt.max.y, visual.max.y) &&
      close(rebuilt.max.z, visual.max.z),
    'body-space box does not match the visual world bounds',
  );

  const tree = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2, 0.4));
  trunk.position.y = 1;
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(6, 2, 6));
  canopy.position.y = 5;
  tree.add(trunk, canopy);
  tree.position.set(2, 0, 4);
  tree.updateWorldMatrix(true, true);

  const contact = supportContact(tree);
  assert(contact, 'missing support contact');
  assert(close(contact.cx, 2, 0.05) && close(contact.cz, 4, 0.05), `contact ${contact.cx}, ${contact.cz} is not the trunk`);
  assert(contact.span < 1, `support span ${contact.span} includes the canopy`);
  assert(close(contact.minY, 0, 0.02), `base minY ${contact.minY}`);

  const slope = (x, z) => x * 2 + z * 0.5;
  const dy = uprightLift(tree, slope);
  const expected = slope(contact.cx, contact.cz) + SOLID_CLEARANCE_M - contact.minY;
  assert(close(dy, expected, 1e-3), `lift ${dy} expected ${expected}`);
  const canopyHigh = slope(2 + 3, 4 + 3) + SOLID_CLEARANCE_M - contact.minY;
  assert(dy < canopyHigh - 1, `lift ${dy} followed the canopy sample ${canopyHigh}`);

  const rock = new THREE.Group();
  const slab = new THREE.Mesh(new THREE.BoxGeometry(6, 0.4, 4));
  slab.position.y = 0.2;
  rock.add(slab);
  rock.position.set(6.2, 0, 13.5);
  rock.updateWorldMatrix(true, true);
  const ridge = (x, z) => 0.8 + (x - 6.2) * 0.35 + (z - 13.5) * 0.05;
  const rockContact = supportContact(rock);
  assert(rockContact, 'missing rock support contact');
  const embedDy = embedLift(rock, ridge);
  rock.position.y += embedDy;
  rock.updateWorldMatrix(true, true);
  const seated = supportContact(rock);
  assert(seated, 'missing seated rock contact');
  const groundAtCenter = ridge(rockContact.cx, rockContact.cz);
  const hover = seated.minY - groundAtCenter;
  assert(
    hover >= EMBED_CLEARANCE_M - 0.05 && hover <= EMBED_CLEARANCE_M + 0.12,
    `embed hover ${hover} m at centroid (clearance ${EMBED_CLEARANCE_M}, radius ${EMBED_SAMPLE_RADIUS_M})`,
  );
  const farUphill = ridge(rockContact.cx + 2.8, rockContact.cz);
  const naiveFullAabbLift = farUphill + EMBED_CLEARANCE_M - rockContact.minY;
  assert(
    embedDy < naiveFullAabbLift - 0.4,
    `embed lift ${embedDy} still tracks full-AABB corner ${naiveFullAabbLift}`,
  );

  // KayKit izba: walls filter drops Beige apron + Brown roof; keeps Stone/White.
  const izba = new THREE.Group();
  const apron = new THREE.Mesh(new THREE.BoxGeometry(5, 0.04, 4.5), namedMat('Beige'));
  apron.position.y = 0.02;
  const stone = new THREE.Mesh(new THREE.BoxGeometry(4, 1, 3.2), namedMat('Stone'));
  stone.position.y = 0.5;
  const walls = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.2, 2.8), namedMat('White'));
  walls.position.y = 1.4;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(6, 0.5, 5), namedMat('BrownDark'));
  roof.position.y = 2.2;
  izba.add(apron, stone, walls, roof);
  izba.updateWorldMatrix(true, true);

  assert(meshPassesSolidFilter(stone, 'walls'), 'Stone is walls');
  assert(meshPassesSolidFilter(walls, 'walls'), 'White is walls');
  assert(!meshPassesSolidFilter(apron, 'walls'), 'Beige apron excluded from walls');
  assert(!meshPassesSolidFilter(roof, 'walls'), 'Brown roof excluded from walls');
  assert(meshPassesSolidFilter(roof, 'structure'), 'Brown cargo kept in structure');
  assert(!meshPassesSolidFilter(apron, 'structure'), 'Beige excluded from structure');

  const wallParts = collectBodySpaceMeshBoxes(izba, 'walls');
  assert(wallParts.length === 2, `walls mesh count ${wallParts.length}`);
  const wallUnion = bodySpaceBounds(izba, 'walls');
  const wallSize = wallUnion.getSize(new THREE.Vector3());
  const fullSize = bodySpaceBounds(izba).getSize(new THREE.Vector3());
  assert(wallSize.x < fullSize.x - 0.5, `walls X ${wallSize.x} must drop roof ${fullSize.x}`);
  assert(wallSize.z < fullSize.z - 0.5, `walls Z ${wallSize.z} must drop roof/apron ${fullSize.z}`);
  assert(close(wallSize.x, 4, 0.15) && close(wallSize.z, 3.2, 0.15), `stone/walls XZ ${wallSize.x}×${wallSize.z}`);

  const workshopParts = collectBodySpaceMeshBoxes(izba, 'structure');
  assert(workshopParts.length === 3, `structure keeps stone/white/roof (${workshopParts.length})`);

  // Yard rails: BrownDark tris fully outside stone/white footprint are dropped.
  const porch = new THREE.Group();
  const porchStone = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 2), namedMat('Stone'));
  porchStone.position.y = 0.5;
  const timber = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.2, 1.6), namedMat('BrownDark'));
  timber.position.set(0, 0.3, 0);
  const railL = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.4, 1.2), namedMat('BrownDark'));
  railL.position.set(-1.4, 0.2, 0);
  const railR = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.4, 1.2), namedMat('BrownDark'));
  railR.position.set(1.4, 0.2, 0);
  porch.add(porchStone, timber, railL, railR);
  porch.updateWorldMatrix(true, true);
  const before = bodySpaceBounds(porch).getSize(new THREE.Vector3());
  stripKayKitYardRails(porch);
  const after = bodySpaceBounds(porch).getSize(new THREE.Vector3());
  assert(after.x < before.x - 0.5, `yard-rail strip X ${before.x} → ${after.x}`);
  assert(railL.visible === false || (railL.geometry.index && railL.geometry.index.count === 0), 'left rail stripped');
  assert(railR.visible === false || (railR.geometry.index && railR.geometry.index.count === 0), 'right rail stripped');
  assert(timber.visible, 'wall timber kept');

  // Fence rail + landing cap
  const fence = new THREE.Group();
  const rail = new THREE.Mesh(new THREE.BoxGeometry(3, 1.2, 0.35));
  rail.position.y = 0.6;
  fence.add(rail);
  fence.updateWorldMatrix(true, true);
  const fenceBox = bodySpaceBounds(fence);
  const railHalf = 0.25;
  clampRailHalfThickness(fenceBox, railHalf);
  const fz = fenceBox.max.z - fenceBox.min.z;
  assert(fz <= railHalf * 2 + 1e-3, `rail short span ${fz}`);
  const cap = railCapBox(fenceBox, 0.08);
  const capH = cap.max.y - cap.min.y;
  assert(close(capH, 0.16, 0.02), `cap height ${capH}`);
  assert(close(cap.max.y, fenceBox.max.y + 0.08, 0.02), 'cap sits on rail top');

  console.log('seat bounds ok');
} finally {
  await server.close();
}
