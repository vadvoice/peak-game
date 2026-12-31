// Folds a posed NPC clone into one mesh per material inside its holder, so a static piece costs a few draw calls.
// Skinning matches three's own (SkinnedMesh.applyBoneTransform), so the baked look is the same as the skinned one.
import * as THREE from 'three';
import { enableShadows } from '../assets/loadGltf';

/** Attributes handled by name when baking; every other attribute is copied as-is. Skin weights are dropped. */
const CORE = new Set(['position', 'normal', 'tangent']);
const SKIN_ONLY = new Set(['skinIndex', 'skinWeight']);

/** Vertex data for one merged mesh: every placed clone of one source mesh, in `root` space. */
type Bake = {
  material: THREE.Material;
  size: Record<string, number>;
  data: Record<string, number[]>;
  index: number[];
  vertices: number;
};

const _v = new THREE.Vector3();
const _o = new THREE.Vector3();
const _d4 = new THREE.Vector4();
const _toRoot = new THREE.Matrix4();
const _normalM = new THREE.Matrix3();

function newBake(mesh: THREE.Mesh): Bake {
  if (Array.isArray(mesh.material)) throw new Error(`bake: multi-material mesh ${mesh.name}`);
  const size: Record<string, number> = {};
  const data: Record<string, number[]> = {};
  for (const [name, attr] of Object.entries(mesh.geometry.attributes)) {
    if (SKIN_ONLY.has(name)) continue;
    size[name] = attr.itemSize;
    data[name] = [];
  }
  return { material: mesh.material, size, data, index: [], vertices: 0 };
}

/** Direction in root space: skinned like the GPU would, then the mesh-to-root normal matrix. Result in `_o`. */
function poseDir(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number, skinned: THREE.SkinnedMesh | null): THREE.Vector3 {
  _d4.set(attr.getX(i), attr.getY(i), attr.getZ(i), 0);
  if (skinned) skinned.applyBoneTransform(i, _d4);
  return _o.set(_d4.x, _d4.y, _d4.z).applyMatrix3(_normalM).normalize();
}

/** Appends one posed clone of `mesh` to `bake`. `root` is the holder, so the baked mesh moves with it. */
function bakeInto(bake: Bake, mesh: THREE.Mesh, root: THREE.Object3D): void {
  const g = mesh.geometry;
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const tan = g.getAttribute('tangent');
  const skinned = mesh instanceof THREE.SkinnedMesh ? mesh : null;
  _toRoot.copy(root.matrixWorld).invert().multiply(mesh.matrixWorld);
  _normalM.getNormalMatrix(_toRoot);
  const generic = Object.keys(bake.data).filter((n) => !CORE.has(n));
  const base = bake.vertices;
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i);
    if (skinned) skinned.applyBoneTransform(i, _v);
    _v.applyMatrix4(_toRoot);
    bake.data.position!.push(_v.x, _v.y, _v.z);
    if (nor) {
      const n = poseDir(nor, i, skinned);
      bake.data.normal!.push(n.x, n.y, n.z);
    }
    if (tan) {
      const t = poseDir(tan, i, skinned);
      bake.data.tangent!.push(t.x, t.y, t.z, tan.getW(i));
    }
    for (const name of generic) {
      const a = g.getAttribute(name);
      for (let c = 0; c < bake.size[name]!; c++) bake.data[name]!.push(a.getComponent(i, c));
    }
  }
  const idx = g.index;
  const n = idx ? idx.count : pos.count;
  for (let j = 0; j < n; j++) bake.index.push(base + (idx ? idx.getX(j) : j));
  bake.vertices += pos.count;
}

function mergedMesh(bake: Bake, name: string): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  for (const attr of Object.keys(bake.data)) {
    geo.setAttribute(attr, new THREE.Float32BufferAttribute(bake.data[attr]!, bake.size[attr]!));
  }
  geo.setIndex(bake.index);
  const mesh = new THREE.Mesh(geo, bake.material);
  mesh.name = name;
  enableShadows(mesh);
  return mesh;
}

/**
 * Folds the posed clone `inst` (a child of `holder`) into one mesh per material inside the holder, then drops the
 * clone. Baked in holder space, so the holder can move the whole piece. `label` names the merged meshes.
 */
export function bakeNpc(holder: THREE.Group, inst: THREE.Object3D, label: string): void {
  holder.updateMatrixWorld(true);
  const bakes = new Map<string, Bake>();
  inst.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const attrs = Object.keys(o.geometry.attributes).sort().join(',');
    const key = `${(o.material as THREE.Material).uuid}|${attrs}`;
    let bake = bakes.get(key);
    if (!bake) bakes.set(key, (bake = newBake(o)));
    bakeInto(bake, o, holder);
  });
  holder.remove(inst);
  for (const bake of bakes.values()) holder.add(mergedMesh(bake, label));
}
