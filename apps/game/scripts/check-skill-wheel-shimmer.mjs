// Numeric self-check for the future-step effect: the dance visuals run in Node (no browser) and
// the future runes' sprite opacity and size must change over time.
// Run: node scripts/check-skill-wheel-shimmer.mjs
import assert from 'node:assert/strict';
import { createServer } from 'vite';

// Stub for the DOM the step tooltips touch: any property or call returns another stub.
const stub = () =>
  new Proxy(function () {}, {
    get: (_t, k) => (k === 'then' ? undefined : stub()),
    set: () => true,
    apply: () => stub(),
  });
// A canvas whose context hands back the plain canvas object (three reads ctx.canvas) and stubs all drawing.
const makeCanvas = () => {
  const canvas = { width: 64, height: 64 };
  canvas.getContext = () => new Proxy({ canvas }, { get: (t, k) => (k in t ? t[k] : stub()), set: () => true });
  return canvas;
};
globalThis.document = {
  createElement: (tag) => (tag === 'canvas' ? makeCanvas() : stub()),
  getElementById: () => null,
};
globalThis.window = { innerHeight: 800 };

const vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const THREE = await vite.ssrLoadModule('three');
  const { SKILL_WHEEL_TUNING: T } = await vite.ssrLoadModule('@peak/game-config');
  const { createDanceVisuals } = await vite.ssrLoadModule('/src/ui/skillDanceVisuals.ts');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1280 / 800, 0.1, 500);
  camera.position.set(0, 1.6, 4);
  camera.updateMatrixWorld();
  const visuals = createDanceVisuals({
    parent: stub(),
    scene,
    camera,
    composer: { setBloomPulse: () => {} },
    heroPosition: () => new THREE.Vector3(0, 0, 0),
  });

  const id = 'revenge';
  const steps = T.skills[id].steps;
  visuals.events.onStart(id);
  for (let i = 0; i < 2; i++) visuals.events.onStep(steps[i], i);
  const DT = 1 / 60;
  for (let f = 0; f < 90; f++) visuals.update(DT); // fade in and settle

  // Sample every visible sprite over two seconds of dance.
  const track = new Map();
  for (let f = 0; f < 120; f++) {
    visuals.update(DT);
    scene.traverse((o) => {
      if (!o.isSprite || !o.visible) return;
      const key = `${o.position.x.toFixed(2)},${o.position.y.toFixed(2)}`;
      const s = track.get(key) ?? { op: [], sc: [] };
      s.op.push(o.material.opacity);
      s.sc.push(o.scale.x);
      track.set(key, s);
    });
  }
  const spread = (xs) => Math.max(...xs) - Math.min(...xs);
  const rows = [...track.entries()].map(([k, s]) => ({ k, op: spread(s.op), sc: spread(s.sc), opMax: Math.max(...s.op) }));
  // Unlit runes have low opacity; lit ones sit near full. Future = unlit.
  const future = rows.filter((r) => r.opMax < 0.6);
  console.log(`sprites tracked: ${rows.length}, unlit (future) candidates: ${future.length}`);
  for (const r of future) console.log(`  ${r.k}  opacity spread ${r.op.toFixed(3)}  size spread ${r.sc.toFixed(2)} px`);
  const moving = future.filter((r) => r.op > 0.02 && r.sc > 0.5);
  assert.ok(moving.length >= 1, 'at least one future rune must change opacity and size over time');
  console.log(`check-skill-wheel-shimmer: ok (${moving.length} future runes pulse)`);
} finally {
  await vite.close();
}
