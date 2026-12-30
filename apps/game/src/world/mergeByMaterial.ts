// Generated maps: folds the plain meshes under a group into one Mesh per (material, shadow flags, vertex
// layout), so a cover kit costs one draw call per material instead of one per geometry.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Materials from separate glTF loads are distinct objects with the same look (the temper step sets the
 * same colour and PBR values on each). Same look, same texture objects: one draw can serve them all.
 */
function lookKey(m: THREE.Material): string {
  const s = m as THREE.MeshStandardMaterial;
  const tex = (t: THREE.Texture | null | undefined): string => t?.uuid ?? '';
  return [
    m.type, s.color?.getHex(), s.emissive?.getHex(), s.roughness, s.metalness, s.envMapIntensity,
    s.opacity, s.transparent, s.alphaTest, s.side, s.vertexColors, s.flatShading,
    tex(s.map), tex(s.normalMap), tex(s.roughnessMap), tex(s.metalnessMap), tex(s.aoMap), tex(s.emissiveMap),
  ].join('|');
}

/** mergeGeometries needs one attribute layout per call. */
function layoutKey(geo: THREE.BufferGeometry): string {
  const attrs = Object.entries(geo.attributes)
    .map(([name, a]) => `${name}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}`)
    .sort();
  return `${geo.index ? 'indexed' : 'flat'}|${attrs.join('|')}`;
}

/**
 * Bakes every visible Mesh under `root` into world space relative to `root`, then merges per key.
 * Call after the clones are placed and seated. Meshes with a mirrored transform keep their own draw
 * (the baked winding would flip). Colliders are separate bodies and are not affected.
 */
export function mergeByMaterial(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || !o.visible) return;
    if (Array.isArray(o.material) || o.matrixWorld.determinant() < 0) return;
    meshes.push(o);
  });

  const groups = new Map<string, { mat: THREE.Material; first: THREE.Mesh; geos: THREE.BufferGeometry[]; meshes: THREE.Mesh[] }>();
  const looks = new Map<string, THREE.Material>();
  const m = new THREE.Matrix4();
  for (const mesh of meshes) {
    const look = lookKey(mesh.material as THREE.Material);
    const mat = looks.get(look) ?? (mesh.material as THREE.Material);
    looks.set(look, mat);
    const key = `${mat.uuid}|${mesh.castShadow}|${mesh.receiveShadow}|${layoutKey(mesh.geometry)}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { mat, first: mesh, geos: [], meshes: [] }));
    g.geos.push(mesh.geometry.clone().applyMatrix4(m.multiplyMatrices(inverse, mesh.matrixWorld)));
    g.meshes.push(mesh);
  }

  for (const g of groups.values()) {
    const geo = mergeGeometries(g.geos, false);
    if (!geo) throw new Error(`mergeByMaterial: layout mismatch for ${g.first.name || 'mesh'}`);
    for (const mesh of g.meshes) mesh.parent?.remove(mesh);
    const out = new THREE.Mesh(geo, g.mat);
    out.name = g.first.name;
    out.castShadow = g.first.castShadow;
    out.receiveShadow = g.first.receiveShadow;
    out.userData = { ...g.first.userData };
    root.add(out);
  }
}
