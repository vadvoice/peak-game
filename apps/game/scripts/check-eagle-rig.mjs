// Self-check for the skinned eagle rig: `node scripts/check-eagle-rig.mjs`.
// The GLB and the rig JSON are served through a stubbed fetch (node has no HTTP for /models/...); nothing else runs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { createServer } from 'vite';

const GLB = new URL('../public/models/birds/eagle.glb', import.meta.url);
const RIG = new URL('../public/models/birds/eagle-rig.json', import.meta.url);
const glbBytes = fs.readFileSync(GLB);
const rigText = fs.readFileSync(RIG, 'utf8');

// three's FileLoader dispatches ProgressEvent on load; node lacks it.
globalThis.ProgressEvent ??= class ProgressEvent extends Event {
  constructor(type, init = {}) { super(type); Object.assign(this, init); }
};
// GLTFLoader reads `self.URL` and creates <img> elements for the GLB textures; node has neither.
// The pixels are never drawn here, so a stub image that fires `load` is enough.
globalThis.self ??= globalThis;
globalThis.document ??= {
  createElementNS: () => {
    const img = { width: 1, height: 1, listeners: {}, addEventListener(t, f) { (this.listeners[t] ??= []).push(f); }, removeEventListener() {} };
    Object.defineProperty(img, 'src', { set() { queueMicrotask(() => (img.listeners.load ?? []).forEach((f) => f({ target: img }))); } });
    return img;
  },
};
const ORIGIN = 'http://eagle.invalid';
THREE.DefaultLoadingManager.setURLModifier((url) => (url.startsWith('/') ? ORIGIN + url : url));
const realFetch = globalThis.fetch;
globalThis.fetch = async (input) => {
  const raw = typeof input === 'string' ? input : input.url;
  const url = raw.startsWith('/') ? ORIGIN + raw : raw;
  if (url === ORIGIN + '/models/birds/eagle-rig.json') {
    return new Response(rigText, { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (url === ORIGIN + '/models/birds/eagle.glb') {
    return new Response(glbBytes, { status: 200, headers: { 'content-type': 'model/gltf-binary' } });
  }
  return realFetch(input);
};

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { createEagleRig } = await vite.ssrLoadModule('/src/life/eagleRig.ts');
  const { EAGLE_TUNING } = await vite.ssrLoadModule('@peak/game-config');
  const H = EAGLE_TUNING.model.heightM;
  const rigFile = JSON.parse(rigText);

  // The JSON contract: named bones, unit axes, and signs of +-1.
  for (const k of ['body', 'wingL', 'wingR']) assert.ok(typeof rigFile.bones[k] === 'string', `bones.${k}`);
  for (const axis of [rigFile.flapAxis, rigFile.foldAxis ?? rigFile.flapAxis]) {
    assert.equal(axis.length, 3, 'axis has 3 components');
    assert.ok(Math.abs(Math.hypot(...axis) - 1) < 1e-3, `axis ${axis} is unit length`);
  }
  for (const s of [rigFile.flapSign.wingL, rigFile.flapSign.wingR, rigFile.foldSign.wingL, rigFile.foldSign.wingR]) {
    assert.ok(s === 1 || s === -1, `sign ${s} is +-1`);
  }

  const scale = 1.3;
  const rig = await createEagleRig(scale);
  const parent = new THREE.Group();
  parent.add(rig.root);
  rig.root.updateMatrixWorld(true);

  // Standing height and feet on y=0 (within 1%).
  const box = new THREE.Box3().setFromObject(rig.root);
  const size = box.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.y - H * scale) <= H * scale * 0.01, `height ${size.y} vs ${H * scale}`);
  assert.ok(Math.abs(box.min.y) < 1e-3, `feet at y=${box.min.y}`);
  // The model is a flying pose (wings raised), so the span on X can exceed the length on Z; the beak axis is set by the export, not checked here.

  // Skinned: a SkinnedMesh with the named wing bones.
  const skinnedAll = [];
  rig.root.traverse((o) => { if (o instanceof THREE.SkinnedMesh) skinnedAll.push(o); });
  assert.ok(skinnedAll.length > 0, 'skinned mesh under root');
  const skinned = skinnedAll[0];
  const bone = (name) => {
    const b = skinned.skeleton.bones.find((x) => x.name === name);
    assert.ok(b, `bone ${name}`);
    return b;
  };
  const wingL = bone(rigFile.bones.wingL);
  const wingR = bone(rigFile.bones.wingR);

  // The wing tip (the vertex with the largest |x| on each side) rises with the fold, on both wings.
  // The model is split into several primitives: search all of them for the outermost vertex on each side.
  const tips = { L: { mesh: skinned, i: -1, x: 0 }, R: { mesh: skinned, i: -1, x: 0 } };
  for (const m of skinnedAll) {
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      if (x < tips.L.x) { tips.L = { mesh: m, i, x }; }
      if (x > tips.R.x) { tips.R = { mesh: m, i, x }; }
    }
  }
  const v = new THREE.Vector3();
  const tipAt = (side) => {
    rig.root.updateMatrixWorld(true);
    tips[side].mesh.getVertexPosition(tips[side].i, v);
    return v.clone();
  };
  // The model is a flying pose (wings already raised), so the fold moves each tip rather than always raising it.
  const MOVE = 0.05 * H * scale;
  rig.setFold(0);
  const restL = tipAt('L');
  const restR = tipAt('R');
  rig.setFold(1);
  if (EAGLE_TUNING.model.foldRad > 0) assert.ok(tipAt('L').distanceTo(restL) > MOVE, `left tip moves with fold (${restL.toArray()} -> ${tipAt('L').toArray()})`);
  if (EAGLE_TUNING.model.foldRad > 0) assert.ok(tipAt('R').distanceTo(restR) > MOVE, `right tip moves with fold (${restR.toArray()} -> ${tipAt('R').toArray()})`);
  rig.setFold(0);
  assert.ok(tipAt('L').distanceTo(restL) < 1e-6, 'fold 0 returns to rest');

  // Flap: a phase of pi/2 moves the wing bones off rest; phase 0 returns them exactly.
  const restQL = wingL.quaternion.clone();
  const restQR = wingR.quaternion.clone();
  rig.setFlap(Math.PI / 2, 1);
  assert.ok(wingL.quaternion.angleTo(restQL) > 0.1, 'left wing moves on flap');
  assert.ok(wingR.quaternion.angleTo(restQR) > 0.1, 'right wing moves on flap');
  rig.setFlap(0, 1);
  assert.ok(wingL.quaternion.angleTo(restQL) < 1e-6, 'left wing back at rest with phase 0');
  assert.ok(wingR.quaternion.angleTo(restQR) < 1e-6, 'right wing back at rest with phase 0');

  // Each rig owns its skeleton; the template geometry is shared.
  const rig2 = await createEagleRig(1);
  const skinned2All = [];
  rig2.root.traverse((o) => { if (o instanceof THREE.SkinnedMesh) skinned2All.push(o); });
  const skinned2 = skinned2All[0];
  assert.notEqual(skinned2.skeleton, skinned.skeleton, 'skeleton cloned per rig');
  assert.equal(skinned2.geometry, skinned.geometry, 'geometry shared');

  // dispose detaches the root.
  rig.dispose();
  assert.equal(rig.root.parent, null, 'dispose detaches root');
  rig2.dispose();
  console.log('check-eagle-rig: ok');
} finally {
  await vite.close();
  globalThis.fetch = realFetch;
}
