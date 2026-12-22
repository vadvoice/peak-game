/**
 * One-shot: sample KayKit melee clips on the Barbarian rig and print
 * coil / apex / plant / recover times for CONFIG.combat.meleeCycle pool.
 *
 * Usage (from repo root):
 *   node apps/game/scripts/measure-melee-clips.mjs
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

if (typeof globalThis.self === 'undefined') globalThis.self = globalThis;
const origFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  if (url.startsWith('file:')) {
    const buf = readFileSync(fileURLToPath(url));
    return new Response(buf);
  }
  return origFetch(input, init);
};

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, '..');

async function loadGltf(absPath) {
  const loader = new GLTFLoader();
  const data = readFileSync(absPath);
  const ab = data.buffer.slice(
    data.byteOffset,
    data.byteOffset + data.byteLength,
  );
  const resourcePath = pathToFileURL(dirname(absPath) + '/').href;
  return await new Promise((res, rej) => {
    loader.parse(ab, resourcePath, res, rej);
  });
}

function findBone(root, name) {
  let found = null;
  root.traverse((o) => {
    if (!found && o.name === name) found = o;
  });
  return found;
}

const worldPos = new THREE.Vector3();
function wp(bone) {
  bone.getWorldPosition(worldPos);
  return worldPos.clone();
}

function kneeAngle(hip, knee, ankle) {
  const a = hip.clone().sub(knee).normalize();
  const b = ankle.clone().sub(knee).normalize();
  return Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1)) * (180 / Math.PI);
}

const STEPS = [
  { id: 'kick', clip: 'Melee_Unarmed_Attack_Kick', windupMs: 260 },
  { id: 'punch', clip: 'Melee_Unarmed_Attack_Punch_A', windupMs: 240 },
  { id: 'chop', clip: 'Melee_1H_Attack_Chop', windupMs: 260 },
  { id: 'sliceH', clip: 'Melee_1H_Attack_Slice_Horizontal', windupMs: 220 },
  { id: 'sliceD', clip: 'Melee_1H_Attack_Slice_Diagonal', windupMs: 240 },
  { id: 'stab1h', clip: 'Melee_1H_Attack_Stab', windupMs: 250 },
  { id: 'jumpChop', clip: 'Melee_1H_Attack_Jump_Chop', windupMs: 260 },
  { id: 'stab2h', clip: 'Melee_2H_Attack_Stab', windupMs: 280 },
  { id: 'spinning2h', clip: 'Melee_2H_Attack_Spinning', windupMs: 220 },
  { id: 'chop2h', clip: 'Melee_2H_Attack_Chop', windupMs: 280 },
  { id: 'slice2h', clip: 'Melee_2H_Attack_Slice', windupMs: 240 },
  { id: 'spin2h', clip: 'Melee_2H_Attack_Spin', windupMs: 390 },
];

const char = await loadGltf(
  resolve(gameRoot, 'public/models/characters/Barbarian.glb'),
);
const melee = await loadGltf(
  resolve(gameRoot, 'public/models/animations/Rig_Medium_CombatMelee.glb'),
);
const root = char.scene;
const mixer = new THREE.AnimationMixer(root);
const bones = {
  hips: findBone(root, 'hips'),
  upperlegl: findBone(root, 'upperlegl'),
  lowerlegl: findBone(root, 'lowerlegl'),
  footl: findBone(root, 'footl'),
  upperlegr: findBone(root, 'upperlegr'),
  lowerlegr: findBone(root, 'lowerlegr'),
  footr: findBone(root, 'footr'),
  handslotr: findBone(root, 'handslotr'),
};

const dt = 1 / 60;
const out = [];

for (const step of STEPS) {
  const clip = THREE.AnimationClip.findByName(melee.animations, step.clip);
  if (!clip) throw new Error(`missing clip ${step.clip}`);
  mixer.stopAllAction();
  const action = mixer.clipAction(clip);
  action.reset();
  action.play();

  const rows = [];
  let prevHand = null;
  let prevFL = null;
  let prevFR = null;
  for (let t = 0; t <= clip.duration + 1e-6; t += dt) {
    mixer.setTime(Math.min(t, clip.duration));
    root.updateMatrixWorld(true);
    const hips = wp(bones.hips);
    const fl = wp(bones.footl);
    const fr = wp(bones.footr);
    const hand = wp(bones.handslotr);
    const kL = kneeAngle(
      wp(bones.upperlegl),
      wp(bones.lowerlegl),
      wp(bones.footl),
    );
    const kR = kneeAngle(
      wp(bones.upperlegr),
      wp(bones.lowerlegr),
      wp(bones.footr),
    );
    rows.push({
      t,
      hips,
      flY: fl.y,
      frY: fr.y,
      flSpd: prevFL ? Math.hypot(fl.x - prevFL.x, fl.z - prevFL.z) / dt : 0,
      frSpd: prevFR ? Math.hypot(fr.x - prevFR.x, fr.z - prevFR.z) / dt : 0,
      kL,
      kR,
      handSpd: prevHand ? hand.distanceTo(prevHand) / dt : 0,
    });
    prevHand = hand;
    prevFL = fl;
    prevFR = fr;
  }
  action.stop();

  const h0 = rows[0].hips;
  let coilT = 0;
  for (const r of rows) {
    const d = Math.hypot(r.hips.x - h0.x, r.hips.z - h0.z);
    if (d > 0.03 || Math.abs(r.hips.y - h0.y) > 0.02 || r.handSpd > 1.2) {
      coilT = r.t;
      break;
    }
  }

  let apex = rows[0];
  for (const r of rows) {
    if (r.t > clip.duration * 0.12 && r.handSpd > apex.handSpd) apex = r;
  }

  let plantT = clip.duration;
  for (const r of rows) {
    if (r.t < apex.t) continue;
    if (r.flSpd < 0.15 && r.frSpd < 0.15 && r.flY < 0.17 && r.frY < 0.17) {
      plantT = r.t;
      break;
    }
  }

  let recoverT = clip.duration;
  for (const r of rows) {
    if (r.t < plantT) continue;
    const d = Math.hypot(r.hips.x - h0.x, r.hips.z - h0.z);
    if (d < 0.04 && Math.abs(r.kL - rows[0].kL) < 12 && Math.abs(r.kR - rows[0].kR) < 12) {
      recoverT = r.t;
      break;
    }
  }

  const clipStrikeAt = +apex.t.toFixed(3);
  const clipRecoverAt = +Math.min(clip.duration, recoverT).toFixed(3);
  const clipTimeScale = +(clipStrikeAt / (step.windupMs / 1000)).toFixed(3);
  out.push({
    id: step.id,
    duration: +clip.duration.toFixed(3),
    coilT: +coilT.toFixed(3),
    clipStrikeAt,
    plantT: +plantT.toFixed(3),
    clipRecoverAt,
    windupMs: step.windupMs,
    clipTimeScale,
  });
}

console.log(JSON.stringify(out, null, 2));
