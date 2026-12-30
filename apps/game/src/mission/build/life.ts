// Life between the points of interest: travellers and wildlife. No colliders and not in the lab's breakable or
// hostile lists, so they never block the road or the combat. Placements are planned in @peak/scenarios.
// Every piece is its own holder, moved each frame by its wander brain (@peak/sim brain/npc/wander): a leash walk,
// idle, and a run away from the hero (lifeHero) when near. Static pieces fold to one mesh per material inside their
// holder. The nearest few with a clip stay skinned and loop their clip on one shared AnimationMixer.
// Skinning matches three's own (SkinnedMesh.applyBoneTransform), so the baked look is the same.
import { BRAIN_NPC, CONFIG, MISSION_LIFE } from '@peak/game-config';
import { createBrain, createWanderCtx, stepBrain, WANDER_BRAIN, type Brain, type WanderCtx, type WanderTuning } from '@peak/sim';
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { TRAVELLER_ASSETS, WILDLIFE_ASSETS, type FeatureKind, type MapSpec } from '@peak/scenarios';
import { enableShadows, loadGltf, placeProp } from '../../assets/loadGltf';
import type { HeightSampler } from '../../world/types';

const LIFE_KINDS: readonly FeatureKind[] = ['travellers', 'wildlife'];
const ASSETS: Record<string, string> = { ...TRAVELLER_ASSETS, ...WILDLIFE_ASSETS };
/** Grazers hold the Eating pose; the rest stand on Idle. */
const GRAZING = new Set(['cow', 'horse', 'alpaca', 'donkey']);
/** Shipped Rig_Medium packs (the same files loadCharacterClips reads). Travellers walk; refugees rest on Idle_A. */
const CHARACTER_CLIPS = { general: '/models/animations/Rig_Medium_General.glb', movement: '/models/animations/Rig_Medium_MovementBasic.glb' };
/** Attributes handled by name when baking; every other attribute is copied as-is. Skin weights are dropped. */
const CORE = new Set(['position', 'normal', 'tangent']);
const SKIN_ONLY = new Set(['skinIndex', 'skinWeight']);
const TAU = Math.PI * 2;
/** Longest brain step (s) after a stall, such as a background tab. shortcut: a fixed cap, not a config key. */
const BRAIN_MAX_STEP_SEC = 1;

/**
 * The hero's ground position, read by the wander brain as its flee percept. The lab writes it each frame.
 * Far away until then, so nothing flees a hero that has not been reported.
 */
export const lifeHero = { x: Number.POSITIVE_INFINITY, z: Number.POSITIVE_INFINITY };

/** True for the layers this file builds. features.ts skips them, so they are not loaded as nature kit pieces. */
export const isLifeKind = (kind: FeatureKind): boolean => LIFE_KINDS.includes(kind);

function heightOf(piece: string): number {
  if (piece in WILDLIFE_ASSETS) return CONFIG.fauna.species[piece as keyof typeof CONFIG.fauna.species].heightM;
  return (MISSION_LIFE.travellers.heightsM as Record<string, number>)[piece]!;
}

/** Wander tuning for one piece: its species profile plus the shared keys. */
function wanderTuning(piece: string): WanderTuning {
  const w = BRAIN_NPC.wander;
  const profile = !(piece in WILDLIFE_ASSETS) ? w.traveller : GRAZING.has(piece) ? w.grazer : w.wildlife;
  return { ...profile, arriveR: w.arriveR, fleeMarginM: w.fleeMarginM };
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

/** Appends one posed clone of `mesh` to `bake`. `root` is the piece's holder, so the baked mesh moves with it. */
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
 * clone. Baked in holder space, so the holder can move the whole piece.
 */
function bakePiece(holder: THREE.Group, inst: THREE.Object3D, piece: string): void {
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
  for (const bake of bakes.values()) holder.add(mergedMesh(bake, `life:${piece}`));
}

/** Adds the spec's travellers and wildlife to `scene` (one group). Same spec gives the same placement. */
export async function dressGeneratedLife(scene: THREE.Scene, sampler: HeightSampler, spec: MapSpec): Promise<void> {
  const pieces = (spec.features ?? []).filter((l) => isLifeKind(l.kind)).flatMap((l) => l.pieces);
  if (pieces.length === 0) return;
  const urls = [...new Set(pieces.map((p) => ASSETS[p.piece]!))];
  const [gltfs, general, movement] = await Promise.all([
    Promise.all(urls.map(async (u) => [u, await loadGltf(`/models/${u}`)] as const)).then((e) => new Map(e)),
    loadGltf(CHARACTER_CLIPS.general),
    loadGltf(CHARACTER_CLIPS.movement),
  ]);
  /** The clip a piece loops; undefined when the file has none (the piece then stays in its bind pose). */
  const clipFor = (piece: string, gltf: { animations: THREE.AnimationClip[] }): THREE.AnimationClip | null => {
    if (piece in WILDLIFE_ASSETS) return THREE.AnimationClip.findByName(gltf.animations, GRAZING.has(piece) ? 'Eating' : 'Idle');
    if (piece === 'refugee') return THREE.AnimationClip.findByName(general.animations, 'Idle_A');
    return THREE.AnimationClip.findByName(movement.animations, 'Walking_B');
  };

  const root = new THREE.Group();
  root.name = 'generatedLife';
  // One mixer for the group. Each clone is its own root, so one update poses every piece.
  const mixer = new THREE.AnimationMixer(root);
  const clones = pieces.map((p) => {
    const gltf = gltfs.get(ASSETS[p.piece]!)!;
    return { p, inst: SkeletonUtils.clone(gltf.scene), clip: clipFor(p.piece, gltf), animated: false };
  });
  // The nearest pieces with a clip to the spawn play, so the skinned budget stays low.
  const anim = MISSION_LIFE.anim;
  // shortcut: picked by distance to the spawn at build, not re-picked as the hero walks; upgrade if the budget allows.
  const nearest = clones
    .filter((c) => c.clip)
    .map((c) => ({ c, d: Math.hypot(c.p.x - spec.start.x, c.p.z - spec.start.z) }))
    .filter((e) => e.d <= anim.radiusM)
    .sort((a, b) => a.d - b.d)
    .slice(0, anim.maxAnimated);
  for (const e of nearest) e.c.animated = true;
  // Every clip plays; the ones not animated are paused, so they hold the pose from update(0) (the baked look).
  for (const c of clones) if (c.clip) mixer.clipAction(c.clip, c.inst).play().paused = !c.animated;
  mixer.update(0);

  const moving: { holder: THREE.Group; ctx: WanderCtx; brain: Brain<WanderCtx>; yaw: number }[] = [];
  for (const { p, inst, animated } of clones) {
    const holder = new THREE.Group();
    // Feet at the holder origin; the holder is placed on the ground each frame.
    placeProp(inst, { targetHeight: heightOf(p.piece) });
    holder.add(inst);
    root.add(holder);
    if (animated) {
      enableShadows(holder);
    } else {
      bakePiece(holder, inst, p.piece);
    }
    const ctx = createWanderCtx(wanderTuning(p.piece), Math.random, p.x, p.z);
    // Start partway through the first idle so the scene is not frozen at load (idles run up to 16 s).
    ctx.idleLeft *= Math.random();
    // Start facing the placed heading; the brain turns the body from here.
    ctx.faceX = Math.sin(p.rotY);
    ctx.faceZ = Math.cos(p.rotY);
    moving.push({ holder, ctx, brain: createBrain(WANDER_BRAIN, ctx), yaw: p.rotY });
  }

  // Pose a piece from its brain: ground height under it, heading eased toward its facing intent.
  const pose = (m: (typeof moving)[number], dt: number) => {
    const { ctx } = m;
    m.holder.position.set(ctx.x, sampler.sampleHeight(ctx.x, ctx.z), ctx.z);
    if (ctx.faceX !== 0 || ctx.faceZ !== 0) {
      const target = Math.atan2(ctx.faceX, ctx.faceZ);
      const diff = ((target - m.yaw + Math.PI) % TAU + TAU) % TAU - Math.PI;
      m.yaw += diff * (1 - Math.exp(-BRAIN_NPC.faceEase * dt));
    }
    m.holder.rotation.y = m.yaw;
    m.holder.updateMatrixWorld(true); // the hook runs after the scene's matrix update, so this frame's pose is set here
  };
  for (const m of moving) pose(m, 0);

  // Scene render hook: runs once per render() before bones are updated, so the step lands in the same frame.
  // Registered whenever there is a piece, so every piece moves even with no skinned clip and no route.
  let last = performance.now();
  scene.onBeforeRender = () => {
    const now = performance.now();
    const elapsed = (now - last) / 1000;
    last = now;
    mixer.update(Math.min(anim.maxStepSec, elapsed));
    // The brain runs on real time: anim.maxStepSec (0.1 s) is a clip cap, and at a few fps it froze idles and walks.
    const dt = Math.min(BRAIN_MAX_STEP_SEC, elapsed);
    for (const m of moving) {
      m.ctx.heroX = lifeHero.x;
      m.ctx.heroZ = lifeHero.z;
      stepBrain(m.brain, m.ctx, dt);
      m.ctx.x += m.ctx.vx * dt;
      m.ctx.z += m.ctx.vz * dt;
      pose(m, dt);
    }
  };
  scene.add(root);
}
