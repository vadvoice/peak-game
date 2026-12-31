// Life between the points of interest: travellers and wildlife. No colliders and not in the lab's breakable or
// hostile lists, so they never block the road or the combat. Placements are planned in @peak/scenarios.
// Every piece is an NPC component (npc/component): its model on a holder, moved each frame by the wander brain
// (@peak/sim brain/npc/wander): a leash walk, idle, and a run away from the hero (lifeHero) when near. Static pieces
// fold to one mesh per material inside their holder. The nearest few with a clip stay skinned and loop their clip
// on one shared AnimationMixer. Skinning matches three's own, so the baked look is the same.
import { BRAIN_NPC, CONFIG, MISSION_LIFE } from '@peak/game-config';
import { createWanderCtx, WANDER_BRAIN, type WanderCtx, type WanderTuning } from '@peak/sim';
import * as THREE from 'three';
import { TRAVELLER_ASSETS, WILDLIFE_ASSETS, type FeatureKind, type MapSpec } from '@peak/scenarios';
import { enableShadows } from '../../assets/loadGltf';
import { createNpc, type Npc } from '../../npc/component';
import { bakeNpc } from '../../npc/bake';
import { instantiateNpcModel, loadNpcSource } from '../../npc/model';
import type { HeightSampler } from '../../world/types';

const LIFE_KINDS: readonly FeatureKind[] = ['travellers', 'wildlife'];
const ASSETS: Record<string, string> = { ...TRAVELLER_ASSETS, ...WILDLIFE_ASSETS };
/** Grazers hold the Eating pose; the rest stand on Idle. */
const GRAZING = new Set(['cow', 'horse', 'alpaca', 'donkey']);
/** Shipped Rig_Medium packs (the same files loadCharacterClips reads). Travellers walk; refugees rest on Idle_A. */
const CHARACTER_CLIPS = { general: '/models/animations/Rig_Medium_General.glb', movement: '/models/animations/Rig_Medium_MovementBasic.glb' };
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

/** Adds the spec's travellers and wildlife to `scene` (one group). Same spec gives the same placement. */
export async function dressGeneratedLife(scene: THREE.Scene, sampler: HeightSampler, spec: MapSpec): Promise<void> {
  const pieces = (spec.features ?? []).filter((l) => isLifeKind(l.kind)).flatMap((l) => l.pieces);
  if (pieces.length === 0) return;
  const urls = [...new Set(pieces.map((p) => ASSETS[p.piece]!))];
  const [sources, general, movement] = await Promise.all([
    Promise.all(urls.map(async (u) => [u, await loadNpcSource(`/models/${u}`)] as const)).then((e) => new Map(e)),
    loadNpcSource(CHARACTER_CLIPS.general),
    loadNpcSource(CHARACTER_CLIPS.movement),
  ]);
  /** The clip a piece loops, and the shipped pack it is looked up in first. An empty name means no loop. */
  const clipFor = (piece: string): { name: string; library: THREE.AnimationClip[] } => {
    if (piece in WILDLIFE_ASSETS) return { name: GRAZING.has(piece) ? 'Eating' : 'Idle', library: [] };
    if (piece === 'refugee') return { name: 'Idle_A', library: general.animations };
    return { name: 'Walking_B', library: movement.animations };
  };

  const root = new THREE.Group();
  root.name = 'generatedLife';
  // One mixer for the group. Each model is its own root, so one update poses every piece.
  const mixer = new THREE.AnimationMixer(root);
  const clones = pieces.map((p) => {
    const model = instantiateNpcModel(sources.get(ASSETS[p.piece]!)!, heightOf(p.piece), mixer);
    const clip = clipFor(p.piece);
    // Null when the file has no such clip (the piece then stays in its bind pose).
    return { p, model, action: model.play(clip.name, clip.library), animated: false };
  });
  // The nearest pieces with a clip to the spawn play, so the skinned budget stays low.
  const anim = MISSION_LIFE.anim;
  // shortcut: picked by distance to the spawn at build, not re-picked as the hero walks; upgrade if the budget allows.
  const nearest = clones
    .filter((c) => c.action)
    .map((c) => ({ c, d: Math.hypot(c.p.x - spec.start.x, c.p.z - spec.start.z) }))
    .filter((e) => e.d <= anim.radiusM)
    .sort((a, b) => a.d - b.d)
    .slice(0, anim.maxAnimated);
  for (const e of nearest) e.c.animated = true;
  // Every clip plays; the ones not animated are paused, so they hold the pose from update(0) (the baked look).
  for (const c of clones) if (c.action) c.action.paused = !c.animated;
  mixer.update(0);

  const npcs: Npc<WanderCtx>[] = [];
  for (const { p, model, animated } of clones) {
    const ctx = createWanderCtx(wanderTuning(p.piece), Math.random, p.x, p.z);
    // Start partway through the first idle so the scene is not frozen at load (idles run up to 16 s).
    ctx.idleLeft *= Math.random();
    // Start facing the placed heading; the brain turns the body from here.
    ctx.faceX = Math.sin(p.rotY);
    ctx.faceZ = Math.cos(p.rotY);
    const npc = createNpc<WanderCtx>({
      model,
      ctx,
      def: WANDER_BRAIN,
      yaw: p.rotY,
      faceEase: BRAIN_NPC.faceEase,
      integrate: (c, dt) => {
        c.x += c.vx * dt;
        c.z += c.vz * dt;
      },
      groundY: (x, z) => sampler.sampleHeight(x, z),
    });
    if (animated) {
      enableShadows(npc.holder);
    } else {
      bakeNpc(npc.holder, model.inst, `life:${p.piece}`);
    }
    root.add(npc.holder);
    npcs.push(npc);
  }
  for (const npc of npcs) npc.pose(0);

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
    for (const npc of npcs) {
      npc.tick(dt, (c) => {
        c.heroX = lifeHero.x;
        c.heroZ = lifeHero.z;
      });
    }
  };
  scene.add(root);
}
