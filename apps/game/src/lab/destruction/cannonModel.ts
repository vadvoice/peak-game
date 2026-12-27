import * as THREE from 'three';
import type { CannonModelParts } from './cannonContract';

// Cannon dims (m), kept equal to the greybox so physics and aim math stay valid.
// Barrel runs along local +Z from the trunnion.
export const TRUNNION_Y = 0.9;
export const BARREL_LEN = 1.8;
export const BARREL_CENTER_Z = 0.6;
export const MUZZLE_Z = BARREL_CENTER_Z + BARREL_LEN / 2;
export const BALL_R = 0.16;
const WHEEL_R = 0.45;
const WHEEL_W = 0.18;
const WHEEL_Y = 0.45;
const WHEEL_X = 0.55;
const CARRIAGE_Y = 0.55;

export const BALL_GEOM = new THREE.SphereGeometry(BALL_R, 10, 8);
// Cast iron: the shared metal maps are set by loadCannonTextures. Shared object, so balls and cannon update together.
export const BALL_MAT = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1 });

// The cannon's shipped texture set, from public/models/props (Quaternius Fantasy Props trim sheets, the same files the
// wagon, anvil and bench use). Materials are shared objects; loadCannonTextures fills their maps once at boot.
const PROP_TEX = '/models/props/';
const WOOD_MAT = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
const ironMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1 });
const bronzeMat = new THREE.MeshStandardMaterial({ color: 0xc9a26b, roughness: 1, metalness: 1 });

/** Lab-only shorthand: a skipCameraCollision mark on every node under obj. */
export function markNoCollide(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    o.userData.skipCameraCollision = true;
  });
}

/** A fresh ball mesh sharing the ball geometry and material (no per-call geometry). */
export function createBallMesh(): THREE.Mesh {
  return new THREE.Mesh(BALL_GEOM, BALL_MAT);
}

/** Loads the cannon's wood and metal maps once and puts them on the shared materials. Call before buildCannonModel. */
export async function loadCannonTextures(): Promise<void> {
  const loader = new THREE.TextureLoader();
  const [woodBase, woodNormal, woodRough, metalBase, metalNormal, metalOrm] = await Promise.all([
    loader.loadAsync(`${PROP_TEX}T_WoodTrim_BaseColor.png`),
    loader.loadAsync(`${PROP_TEX}T_WoodTrim_Normal.png`),
    loader.loadAsync(`${PROP_TEX}T_WoodTrim_Roughness.png`),
    loader.loadAsync(`${PROP_TEX}T_Trim_Metal_BaseColor.png`),
    loader.loadAsync(`${PROP_TEX}T_Trim_Metal_Normal.png`),
    loader.loadAsync(`${PROP_TEX}T_Trim_Metal_ORM.png`),
  ]);
  woodBase.colorSpace = THREE.SRGBColorSpace;
  metalBase.colorSpace = THREE.SRGBColorSpace;
  // Roughness and metal are read from the ORM map: green = roughness, blue = metalness (glTF metallicRoughness layout).
  applyMaps(WOOD_MAT, { map: woodBase, normalMap: woodNormal, roughnessMap: woodRough });
  for (const mat of [ironMat, bronzeMat, BALL_MAT]) {
    applyMaps(mat, { map: metalBase, normalMap: metalNormal, roughnessMap: metalOrm, metalnessMap: metalOrm });
  }
}

function applyMaps(mat: THREE.MeshStandardMaterial, maps: Partial<THREE.MeshStandardMaterial>): void {
  Object.assign(mat, maps);
  for (const t of Object.values(maps)) {
    if (t instanceof THREE.Texture) {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
    }
  }
  mat.needsUpdate = true;
}

/** Shared wood for carriage, wheels, and the wedge. */
export function woodMaterial(): THREE.MeshStandardMaterial {
  return WOOD_MAT;
}

/** Plain iron for hubs, axle, hoops. */
export function ironMaterial(): THREE.MeshStandardMaterial {
  return ironMat;
}

/** Barrel: bronze tint over the metal map. */
export function bronzeMaterial(): THREE.MeshStandardMaterial {
  return bronzeMat;
}

// Shared wheel geometry (built once). Torus and cylinder axes are rotated onto the axle (X).
const TIRE_GEOM = new THREE.TorusGeometry(WHEEL_R - WHEEL_W / 2, WHEEL_W / 2, 8, 18);
const HUB_GEOM = new THREE.CylinderGeometry(0.1, 0.1, 0.26, 10);
const SPOKE_GEOM = new THREE.BoxGeometry(0.1, WHEEL_R * 2, 0.05);

function buildWheel(x: number): THREE.Group {
  const wheel = new THREE.Group();
  wheel.name = 'lab-cannon-wheel';
  wheel.position.set(x, WHEEL_Y, 0);
  const wood = woodMaterial();
  const tire = new THREE.Mesh(TIRE_GEOM, wood);
  tire.rotation.y = Math.PI / 2;
  wheel.add(tire);
  const hub = new THREE.Mesh(HUB_GEOM, ironMaterial());
  hub.rotation.z = Math.PI / 2;
  wheel.add(hub);
  for (let k = 0; k < 3; k++) {
    const spoke = new THREE.Mesh(SPOKE_GEOM, wood);
    spoke.rotation.x = (k * Math.PI) / 3;
    wheel.add(spoke);
  }
  return wheel;
}

/** Radius of the barrel taper at zc (barrel-centre local), for the bands. */
function barrelRadius(zc: number): number {
  return 0.18 + (0.13 - 0.18) * ((zc + BARREL_LEN / 2) / BARREL_LEN);
}

function buildBarrel(): THREE.Group {
  const barrel = new THREE.Group();
  barrel.name = 'lab-cannon-barrel';
  barrel.position.z = BARREL_CENTER_Z;
  const bronze = bronzeMaterial();
  // Top radius faces +Z (muzzle), bottom (breech) is the thicker end.
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.18, BARREL_LEN, 12), bronze);
  tube.rotation.x = Math.PI / 2;
  barrel.add(tube);
  for (const zc of [-0.65, -0.05, 0.6]) {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(barrelRadius(zc) + 0.025, barrelRadius(zc) + 0.025, 0.07, 14),
      bronze,
    );
    band.rotation.x = Math.PI / 2;
    band.position.z = zc;
    barrel.add(band);
  }
  const breechCap = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 12), bronze);
  breechCap.rotation.x = Math.PI / 2;
  breechCap.position.z = -BARREL_LEN / 2;
  barrel.add(breechCap);
  const muzzleRing = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.05, 12), bronze);
  muzzleRing.rotation.x = Math.PI / 2;
  muzzleRing.position.z = BARREL_LEN / 2;
  barrel.add(muzzleRing);
  return barrel;
}

/** Builds the finished cannon: wooden carriage with cheeks, spoked wheels, iron axle, bronze barrel. */
export function buildCannonModel(): CannonModelParts {
  const root = new THREE.Group();
  root.name = 'lab-cannon';
  const wood = woodMaterial();

  const carriage = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.45, 1.6), wood);
  carriage.position.y = CARRIAGE_Y;
  root.add(carriage);
  for (const sx of [-0.48, 0.48]) {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.3, 1.5), wood);
    cheek.position.set(sx, CARRIAGE_Y + 0.05, 0);
    root.add(cheek);
  }

  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 8), ironMaterial());
  axle.rotation.z = Math.PI / 2;
  axle.position.y = WHEEL_Y;
  root.add(axle);

  const wheels = [-WHEEL_X, WHEEL_X].map((x) => buildWheel(x));
  root.add(...wheels);

  const pivot = new THREE.Group();
  pivot.name = 'lab-cannon-pivot';
  pivot.position.y = TRUNNION_Y;
  root.add(pivot);
  const trunnion = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.2, 8), ironMaterial());
  trunnion.rotation.z = Math.PI / 2;
  pivot.add(trunnion);

  const barrel = buildBarrel();
  pivot.add(barrel);

  // Seated ball shows in the bore while loaded.
  const loadedBall = createBallMesh();
  loadedBall.position.z = MUZZLE_Z - 0.3;
  loadedBall.visible = false;
  pivot.add(loadedBall);

  // Wedge under the breech: rest spot only, the mechanics code sets its position and scale.
  const wedge = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.3), wood);
  wedge.name = 'lab-cannon-wedge';
  wedge.position.set(0, 0.8, -0.3);
  root.add(wedge);

  // Handspike: a pivot group at the trail with an iron bar running back from it.
  const handspike = new THREE.Group();
  handspike.name = 'lab-cannon-handspike';
  handspike.position.set(0.35, 0.45, -0.85);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6), ironMaterial());
  bar.rotation.x = Math.PI / 2;
  bar.position.z = -0.8;
  handspike.add(bar);
  root.add(handspike);

  markNoCollide(root);
  return {
    root,
    pivot,
    barrel,
    wheels,
    wedge,
    handspike,
    loadedBall,
    muzzleLocal: new THREE.Vector3(0, 0, MUZZLE_Z),
  };
}
