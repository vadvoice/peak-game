// Life between the points of interest: travellers and wildlife as static poses. No colliders and not in the lab's
// breakable or hostile lists, so they never block the road or the combat. Placements are planned in @peak/scenarios.
// Each placed clone is posed once, then its vertices are baked into one merged mesh per model part (one draw call
// per part, not per animal). Skinning matches three's own (SkinnedMesh.applyBoneTransform), so the look is the same.
import { CONFIG, MISSION_LIFE } from '@peak/game-config';
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { TRAVELLER_ASSETS, WILDLIFE_ASSETS, type FeatureKind, type MapSpec } from '@peak/scenarios';
import { enableShadows, loadGltf, placeProp } from '../../assets/loadGltf';
import type { HeightSampler } from '../../world/types';

const LIFE_KINDS: readonly FeatureKind[] = ['travellers', 'wildlife'];
const ASSETS: Record<string, string> = { ...TRAVELLER_ASSETS, ...WILDLIFE_ASSETS };
/** Grazers hold the Eating pose; the rest stand on Idle. */
const GRAZING = new Set(['cow', 'horse', 'alpaca', 'donkey']);
/** Attributes handled by name when baking; every other attribute is copied as-is. Skin weights are dropped. */
const CORE = new Set(['position', 'normal', 'tangent']);
const SKIN_ONLY = new Set(['skinIndex', 'skinWeight']);

/** True for the layers this file builds. features.ts skips them, so they are not loaded as nature kit pieces. */
export const isLifeKind = (kind: FeatureKind): boolean => LIFE_KINDS.includes(kind);

function heightOf(piece: string): number {
  if (piece in WILDLIFE_ASSETS) return CONFIG.fauna.species[piece as keyof typeof CONFIG.fauna.species].heightM;
  return (MISSION_LIFE.travellers.heightsM as Record<string, number>)[piece]!;
}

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
  if (Array.isArray(mesh.material)) throw new Error(`life: multi-material mesh ${mesh.name}`);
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

/** Appends one posed clone of `mesh` to `bake`. `root` is the life group (identity transform in practice). */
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

/** Adds the spec's travellers and wildlife to `scene` (one group). Same spec gives the same objects. */
export async function dressGeneratedLife(scene: THREE.Scene, sampler: HeightSampler, spec: MapSpec): Promise<void> {
  const pieces = (spec.features ?? []).filter((l) => isLifeKind(l.kind)).flatMap((l) => l.pieces);
  if (pieces.length === 0) return;
  const urls = [...new Set(pieces.map((p) => ASSETS[p.piece]!))];
  const gltfs = new Map(await Promise.all(urls.map(async (u) => [u, await loadGltf(`/models/${u}`)] as const)));

  const root = new THREE.Group();
  root.name = 'generatedLife';
  // Keyed by model file, source material and attribute set: primitives that share a material merge into one draw.
  const bakes = new Map<string, Bake>();
  const matIds = new Map<THREE.Material, number>();
  for (const p of pieces) {
    const url = ASSETS[p.piece]!;
    const gltf = gltfs.get(url)!;
    const inst = SkeletonUtils.clone(gltf.scene);
    if (p.piece in WILDLIFE_ASSETS) {
      // Freeze one frame of the animal's clip: a static pose, no mixer loop.
      const clip = gltf.animations.find((c) => c.name === (GRAZING.has(p.piece) ? 'Eating' : 'Idle'));
      if (clip) {
        const mixer = new THREE.AnimationMixer(inst);
        mixer.clipAction(clip).play();
        mixer.update(0);
      }
    }
    placeProp(inst, { targetHeight: heightOf(p.piece), feetY: sampler.sampleHeight(p.x, p.z) });
    const holder = new THREE.Group();
    holder.position.set(p.x, 0, p.z);
    holder.rotation.y = p.rotY;
    holder.add(inst);
    holder.updateMatrixWorld(true);
    inst.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      if (!matIds.has(o.material as THREE.Material)) matIds.set(o.material as THREE.Material, matIds.size);
      const attrs = Object.keys(o.geometry.attributes).sort().join(',');
      const key = `${url}#${matIds.get(o.material as THREE.Material)}#${attrs}`;
      let bake = bakes.get(key);
      if (!bake) bakes.set(key, (bake = newBake(o)));
      bakeInto(bake, o, root);
    });
  }
  for (const [key, bake] of bakes) root.add(mergedMesh(bake, `life:${key}`));
  scene.add(root);
}
