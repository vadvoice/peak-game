// Self-check for the devtools tuning editor (edit, reject, reset, session restore): `pnpm --filter @peak/game check-devtools`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const KEY = 'volya.devtools.tuning';
const WALK = 'CONFIG.player.walkSpeed';

// Minimal sessionStorage shim, installed for the run and restored afterwards.
const priorDesc = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
const bag = new Map();
const shim = {
  getItem: (k) => (bag.has(k) ? bag.get(k) : null),
  setItem: (k, v) => void bag.set(k, String(v)),
  removeItem: (k) => void bag.delete(k),
  clear: () => bag.clear(),
  key: (i) => [...bag.keys()][i] ?? null,
  get length() {
    return bag.size;
  },
};
Object.defineProperty(globalThis, 'sessionStorage', { value: shim, configurable: true, writable: true });

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const T = await vite.ssrLoadModule('/src/devtools/tuning.ts');
  const { CONFIG } = await vite.ssrLoadModule('@peak/game-config');

  const DEFAULT_WALK = CONFIG.player.walkSpeed;
  assert.equal(T.changedCount(), 0, 'clean start');
  assert.equal(T.getTuning(WALK), DEFAULT_WALK, 'getTuning reads a known number');
  assert.equal(T.getTuning('CONFIG.lights.tod'), undefined, 'tod is not editable');
  assert.equal(T.getTuning('CONFIG.player.nope'), undefined, 'unknown path');
  assert.equal(T.getTuning('CONFIG.player'), undefined, 'group is not a leaf');
  assert.equal(T.setTuning('CONFIG.player.nope', 1).ok, false, 'unknown path rejected');

  // Write and diff.
  assert.deepEqual(T.setTuning(WALK, 7.2), { ok: true });
  assert.equal(T.getTuning(WALK), 7.2);
  assert.equal(CONFIG.player.walkSpeed, 7.2, 'write reaches the live CONFIG object');
  assert.equal(T.changedCount(), 1);
  assert.ok(T.overridesJson().includes(`"${WALK}": 7.2`), 'overridesJson names the path');
  assert.equal(JSON.parse(bag.get(KEY))[WALK], 7.2, 'override persisted to sessionStorage');

  // Rejected by assertGameConfig (sprint must stay >= walk, walk must be > 0): reverted.
  const neg = T.setTuning(WALK, -1);
  assert.equal(neg.ok, false);
  assert.match(neg.error, /walkSpeed/);
  assert.equal(T.getTuning(WALK), 7.2, 'rejected value reverted');
  assert.equal(CONFIG.player.walkSpeed, 7.2);
  const nan = T.setTuning(WALK, Number.NaN);
  assert.equal(nan.ok, false, 'NaN rejected');
  assert.equal(T.getTuning(WALK), 7.2);
  assert.equal(T.setTuning(WALK, true).ok, false, 'type mismatch rejected');
  assert.equal(T.changedCount(), 1, 'rejected writes do not count');

  // Booleans.
  const flag = 'CONFIG.devTools.inProduction';
  const flagDefault = CONFIG.devTools.inProduction;
  assert.equal(typeof flagDefault, 'boolean');
  assert.deepEqual(T.setTuning(flag, !flagDefault), { ok: true });
  assert.equal(T.getTuning(flag), !flagDefault);
  assert.equal(T.changedCount(), 2);

  // Reset one path, then all.
  T.resetTuning(flag);
  assert.equal(T.getTuning(flag), flagDefault, 'reset restores boolean default');
  T.resetTuning(WALK);
  assert.equal(T.getTuning(WALK), DEFAULT_WALK, 'resetTuning restores default');
  assert.equal(CONFIG.player.walkSpeed, DEFAULT_WALK);
  assert.equal(T.changedCount(), 0, 'changedCount back to 0');
  assert.equal(bag.has(KEY), false, 'empty overrides clear storage');

  // applyStoredTuning: valid entry applied, invalid and unknown ones ignored, no re-persist.
  const stored = JSON.stringify({
    [WALK]: 7.5,
    'CONFIG.player.sprintSpeed': -5,
    'CONFIG.nope.x': 1,
    'CONFIG.player.jumpVelocity': 'high',
  });
  bag.set(KEY, stored);
  T.applyStoredTuning();
  assert.equal(T.getTuning(WALK), 7.5, 'stored override applied at boot');
  assert.equal(CONFIG.player.sprintSpeed, 11.5, 'invalid stored value reverted');
  assert.equal(T.getTuning('CONFIG.player.jumpVelocity'), 7.6, 'wrong-type entry ignored');
  assert.equal(T.changedCount(), 1, 'only the valid entry counts');
  assert.equal(bag.get(KEY), stored, 'applyStoredTuning does not re-persist');

  T.resetAllTuning();
  assert.equal(T.getTuning(WALK), DEFAULT_WALK, 'resetAllTuning restores defaults');
  assert.equal(T.changedCount(), 0);
  assert.equal(bag.has(KEY), false, 'resetAllTuning clears storage');

  // Corrupt storage is ignored, not thrown.
  bag.set(KEY, '{not json');
  T.applyStoredTuning();
  assert.equal(T.changedCount(), 0);

  console.log('check-devtools: all assertions passed');
} finally {
  await vite.close();
  if (priorDesc) Object.defineProperty(globalThis, 'sessionStorage', priorDesc);
  else delete globalThis.sessionStorage;
}
