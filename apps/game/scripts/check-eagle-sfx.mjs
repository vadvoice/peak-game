// Self-check for the Diving Eagle sounds: every stage plays its clip or sweep with the EAGLE_TUNING.audio gain, no throw. Stubs Web Audio and fetch: `node scripts/check-eagle-sfx.mjs`.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';

// Stubbed Web Audio: records what each start() was given. Params keep their scheduled events.
class Param {
  constructor(v = 0) { this.value = v; this.events = []; }
  setValueAtTime(v, t) { this.value = v; this.events.push({ op: 'set', v, t }); return this; }
  exponentialRampToValueAtTime(v, t) { this.value = v; this.events.push({ op: 'ramp', v, t }); return this; }
  cancelScheduledValues() { this.events = []; return this; }
}
const started = [];
const live = [];
class Node {
  constructor(kind) {
    this.kind = kind;
    this.gain = new Param();
    this.frequency = new Param();
    this.playbackRate = new Param(1);
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) this[k] = new Param();
  }
  connect(n) { this.out = n; return n; }
  disconnect() {}
  stop() {}
  start() {
    live.push(this);
    if (this.kind === 'osc') started.push({ kind: 'osc', type: this.type, freq: this.frequency.events.slice(), gain: this.out.gain.events.slice() });
    else started.push({ kind: 'src', url: this.buffer.url, gain: this.out.gain.value });
  }
}
globalThis.AudioContext = class {
  constructor() { this.state = 'running'; this.currentTime = 0; this.destination = new Node('dest'); }
  createGain() { return new Node('gain'); }
  createDynamicsCompressor() { return new Node('comp'); }
  createBiquadFilter() { return new Node('filter'); }
  createOscillator() { const n = new Node('osc'); n.type = 'sine'; return n; }
  createBufferSource() { return new Node('src'); }
  resume() { return Promise.resolve(); }
  decodeAudioData(raw) { return Promise.resolve({ url: new TextDecoder().decode(raw) }); }
};
// Clip bytes are the URL, so a decoded buffer names its own file.
globalThis.fetch = async (url) => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode(url).buffer });
/** Ends every started node, as the browser does, so voices free up between stages. */
const endAll = () => { for (const n of live.splice(0)) n.onended?.(); };

const CLIPS = ['sfx_cast_01', 'sfx_cast_02', 'whoosh_a', 'whoosh_b', 'whoosh_c', 'impact_a', 'impact_b', 'impact_c',
  'sfx_keg_blast_01', 'sfx_keg_blast_02', 'sfx_prop_break_01', 'sfx_prop_break_02', 'sfx_prop_break_03'];

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { EAGLE_TUNING } = await vite.ssrLoadModule('@peak/game-config');
  const { loadBuffer } = await vite.ssrLoadModule('/src/audio/buffers.ts');
  const { playEagleStage } = await vite.ssrLoadModule('/src/audio/eagleSfx.ts');
  const A = EAGLE_TUNING.audio;
  const T = EAGLE_TUNING.strike;

  // Every referenced clip is on disk and loads through the same path the game uses.
  for (const name of CLIPS) {
    assert.ok(existsSync(new URL(`../public/audio/sfx/${name}.mp3`, import.meta.url)), `missing public/audio/sfx/${name}.mp3`);
    await loadBuffer(name, `/audio/sfx/${name}.mp3`);
  }

  const WHOOSH = ['whoosh_a', 'whoosh_b', 'whoosh_c'];
  const IMPACT = ['impact_a', 'impact_b', 'impact_c'];
  const CAST = ['sfx_cast_01', 'sfx_cast_02'];
  const BLAST = ['sfx_keg_blast_01', 'sfx_keg_blast_02'];
  const CRACK = ['sfx_prop_break_01', 'sfx_prop_break_02', 'sfx_prop_break_03'];
  const clipOf = (url) => url.replace('/audio/sfx/', '').replace('.mp3', '');
  const inPool = (url, pool) => assert.ok(pool.includes(clipOf(url)), `${url} not in pool ${pool}`);
  const hasRamp = (events, v) => events.some((e) => e.op === 'ramp' && e.v === v);

  // Expected output per stage: clip pools with gains, and sweeps with peak gain and Hz (start, end).
  const expect = {
    cast: (s) => {
      assert.equal(s.length, 1);
      inPool(s[0].url, CAST);
      assert.equal(s[0].gain, A.castGain);
    },
    approach: (s) => {
      assert.equal(s.length, 1);
      inPool(s[0].url, WHOOSH);
      assert.equal(s[0].gain, A.approachGain);
    },
    circle: (s) => {
      assert.equal(s.length, 2, 'two chirps');
      assert.deepEqual(s.map((x) => x.type), ['triangle', 'triangle']);
      assert.deepEqual(s[0].freq.map((e) => e.v), A.screechHz);
      assert.deepEqual(s[1].freq.map((e) => e.v), [...A.screechHz].reverse());
      for (const x of s) assert.ok(hasRamp(x.gain, A.circleGain), 'circle peak gain');
    },
    climb: (s) => {
      assert.equal(s.length, 1);
      inPool(s[0].url, WHOOSH);
      assert.equal(s[0].gain, A.climbGain);
    },
    fold: (s) => {
      assert.equal(s.length, 1);
      assert.equal(s[0].type, 'sine');
      assert.deepEqual(s[0].freq.map((e) => e.v), A.foldHz);
      assert.ok(hasRamp(s[0].gain, A.foldGain), 'fold peak gain');
    },
    dive: (s) => {
      const sweep = s.find((x) => x.kind === 'osc');
      const clip = s.find((x) => x.kind === 'src');
      assert.ok(sweep && clip, 'dive whistle and whoosh');
      assert.deepEqual(sweep.freq.map((e) => e.v), A.diveHz);
      assert.ok(hasRamp(sweep.gain, A.diveGain), 'dive peak gain');
      inPool(clip.url, WHOOSH);
      assert.equal(clip.gain, A.diveGain * 0.6);
      assert.equal(sweep.freq[1].t - sweep.freq[0].t, T.diveSec, 'dive whistle lasts diveSec');
    },
    impact: (s) => {
      assert.equal(s.length, 3);
      inPool(s[0].url, BLAST); assert.equal(s[0].gain, A.impactGain);
      inPool(s[1].url, IMPACT); assert.equal(s[1].gain, A.impactThumpGain);
      inPool(s[2].url, CRACK); assert.equal(s[2].gain, A.impactCrackGain);
    },
  };

  for (const [stage, check] of Object.entries(expect)) {
    started.length = 0;
    assert.doesNotThrow(() => playEagleStage(stage), `playEagleStage('${stage}') threw`);
    check(started.slice());
    endAll();
  }
  // Unknown stage: nothing plays and nothing throws (the switch has no default).
  started.length = 0;
  assert.doesNotThrow(() => playEagleStage('bogus'));
  assert.equal(started.length, 0);

  console.log('check-eagle-sfx: ok (7 stages)');
} finally {
  await vite.close();
}
