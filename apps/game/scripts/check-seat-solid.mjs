/**
 * Pure checks for solid seating: scaled body-space bounds match the mesh,
 * and a wide canopy seats from the trunk base, not the canopy's high sample.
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

  // Wide flat rock on a ridge: full-AABB max-lift used to hover the slab over the
  // low side. Embed must plant near the centroid, not a far uphill corner.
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
  // Far uphill corner of the 6 m slab must not dictate lift (would hover ~1 m+).
  const farUphill = ridge(rockContact.cx + 2.8, rockContact.cz);
  const naiveFullAabbLift = farUphill + EMBED_CLEARANCE_M - rockContact.minY;
  assert(
    embedDy < naiveFullAabbLift - 0.4,
    `embed lift ${embedDy} still tracks full-AABB corner ${naiveFullAabbLift}`,
  );

  console.log('seat bounds ok');
} finally {
  await server.close();
}
