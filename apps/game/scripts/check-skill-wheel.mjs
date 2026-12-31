// Self-check for the skill wheel and ritual dance: `pnpm --filter @peak/game check-skill-wheel`.
// Covers ring slice picking and the dance driven by real InputActions on stubbed window/document.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { SKILL_WHEEL_TUNING: T } = await vite.ssrLoadModule('@peak/game-config');
  const { createSkillDance } = await vite.ssrLoadModule('/src/ui/skillDance.ts');
  const { sliceIndexAt, sliceAngle } = await vite.ssrLoadModule('/src/ui/skillWheelMath.ts');
  const { InputActions } = await vite.ssrLoadModule('/src/input/actions.ts');

  // Ring: the hub picks nothing, each slice centre picks its own skill.
  const n = T.slices.length;
  assert.equal(sliceIndexAt(0, 0, n, T.wheel.deadzonePx), -1);
  for (let i = 0; i < n; i++) {
    const a = sliceAngle(i, n);
    assert.equal(sliceIndexAt(Math.sin(a) * 100, -Math.cos(a) * 100, n, T.wheel.deadzonePx), i);
  }

  // Real InputActions on stubbed window/document, driving the real dance.
  const handlers = {};
  globalThis.window = { addEventListener: (t, f) => (handlers[t] = f), removeEventListener: () => {} };
  globalThis.document = { addEventListener: () => {}, removeEventListener: () => {}, pointerLockElement: null };
  const canvas = { addEventListener: () => {}, removeEventListener: () => {} };
  const input = new InputActions(canvas);
  const key = (code) => ({ code, repeat: false, shiftKey: false, preventDefault: () => {} });
  const down = (code) => handlers.keydown(key(code));
  const up = (code) => handlers.keyup(key(code));
  const KEY = { F: 'KeyW', B: 'ArrowDown', L: 'KeyA', R: 'ArrowRight' };

  const log = [];
  const fired = [];
  let downed = false;
  const dance = createSkillDance({
    input,
    isDown: () => downed,
    onActivate: (id) => fired.push(id),
    listeners: [{
      onStart: (id) => log.push(`start:${id}`),
      onStep: (s, i) => log.push(`step:${i}`),
      onMiss: (p) => log.push(`miss:${p}`),
      onComplete: (id) => log.push(`done:${id}`),
      onCancel: () => log.push('cancel'),
    }, {}],
  });
  const press = (step) => {
    down(KEY[step]);
    dance.update(0);
    up(KEY[step]);
  };
  const wrong = (step) => (step === 'B' ? 'F' : 'B');

  // Every skill fires only on its last step.
  for (const id of T.order) {
    const steps = T.skills[id].steps;
    fired.length = 0;
    dance.start(id);
    steps.forEach((s, i) => {
      assert.equal(fired.length, 0, `${id} must not fire before step ${i}`);
      press(s);
    });
    assert.deepEqual(fired, [], `${id} waits for its lock-in`);
    assert.equal(dance.state().id, null);
    dance.update(T.visual.fireCollapseSec);
    assert.deepEqual(fired, [id], `${id} fires after the lock-in`);
  }

  // One wrong step ends the dance at once: the hero is back in control, and a new cast is needed.
  {
    const steps = T.skills.revenge.steps;
    fired.length = 0;
    log.length = 0;
    dance.start('revenge');
    steps.slice(0, -1).forEach(press);
    press(wrong(steps.at(-1)));
    assert.equal(dance.state().id, null, 'dance ends on a wrong step');
    assert.ok(log.includes('miss:' + (steps.length - 1)), 'miss reported with progress');
    press(steps.at(-1));
    assert.equal(fired.length, 0, 'the old sequence does not resume');
    dance.start('revenge');
    steps.forEach(press);
    dance.update(T.visual.fireCollapseSec);
    assert.deepEqual(fired, ['revenge'], 'a new cast fires');
  }

  // Knockdown leaves the dance.
  dance.start('horn');
  downed = true;
  dance.update(0);
  assert.equal(dance.state().id, null);
  assert.equal(log.at(-1), 'cancel');
  dance.start('horn');
  assert.equal(dance.state().id, null, 'no dance while down');
  downed = false;

  // While dancing the hero does not walk, jump or shove; a key held at the end does not walk it.
  dance.start('horn');
  down('KeyW');
  down('Space');
  down('KeyF');
  assert.deepEqual(input.getMove(), { x: 0, z: 0 });
  assert.equal(input.consumeJump(), false);
  assert.equal(input.consumeShove(), false);
  dance.cancel();
  assert.deepEqual(input.getMove(), { x: 0, z: 0 }, 'held step key is forgotten');
  up('KeyW');
  down('KeyW');
  assert.deepEqual(input.getMove(), { x: 0, z: -1 }, 'a new press walks again');
  up('KeyW');

  // Command wheel: digits pick a slice only while Tab is held; otherwise 1-3 are the order keys.
  down('Tab');
  down('Digit4');
  assert.equal(input.consumeWheelDigit(), 4, 'digit with Tab held picks a slice');
  assert.equal(input.consumeWheelDigit(), 0, 'digit is consumed once');
  assert.equal(input.consumeOrderFollow(), false, 'held Tab keeps digit 1 off the order keys');
  down('Digit1');
  assert.equal(input.consumeWheelDigit(), 1);
  assert.equal(input.consumeOrderFollow(), false);
  up('Tab');
  down('Digit2');
  assert.equal(input.consumeWheelDigit(), 0);
  assert.equal(input.consumeOrderHold(), true, 'digit 2 without Tab is the Hold order key');
  up('Digit2');
  down('Digit5');
  assert.equal(input.consumeWheelDigit(), 0, 'digit 5 without Tab does nothing');
  up('Digit5');
  input.requestOrder('charge');
  assert.equal(input.consumeOrderCharge(), true, 'the wheel requests an order through the same flag as its key');

  // Liquid readiness: full when ready, rising as the cooldown runs down, clamped to 0..1.
  const { readiness, refuseText } = await vite.ssrLoadModule('/src/ui/commandSlots.ts');
  assert.equal(readiness(0, 25), 1);
  assert.equal(readiness(12.5, 25), 0.5);
  assert.equal(readiness(40, 25), 0);
  assert.equal(readiness(3, 0), 1, 'no cooldown length means ready');
  assert.equal(refuseText('horn', 'cooling'), 'HORN IS ON COOLDOWN.');
  assert.equal(refuseText('follow', 'unavailable'), 'NO SQUAD TO COMMAND.');

  // Cast moment: every spell plays a gesture (or the horn's own), and revenge fires from the gesture's peak.
  const { castSpell } = await vite.ssrLoadModule('/src/ui/skillDance.ts');
  const { createHeroCommandVerb } = await vite.ssrLoadModule('/src/player/commandVerb.ts');
  const calls = [];
  const fakeHero = {
    beginCommandGesture: (kind, onPeak) => { calls.push(['begin', kind]); fakeHero.peak = onPeak; return true; },
    cancelCommandGesture: (firePeak) => calls.push(['cancel', firePeak]),
  };
  castSpell(fakeHero, 'horn', (id) => calls.push(['fire', id]));
  assert.deepEqual(calls, [['fire', 'horn']], 'horn fires at once (its own gesture)');
  calls.length = 0;
  castSpell(fakeHero, 'eagle', (id) => calls.push(['fire', id]));
  assert.deepEqual(calls, [['begin', 'horn'], ['fire', 'eagle']], 'eagle plays the gesture and fires at once');
  calls.length = 0;
  castSpell(fakeHero, 'revenge', (id) => calls.push(['fire', id]));
  assert.deepEqual(calls, [['begin', 'horn']], 'revenge waits for the gesture peak');
  fakeHero.peak();
  assert.deepEqual(calls, [['begin', 'horn'], ['cancel', false], ['fire', 'revenge']], 'revenge: peak drops the gesture, then fires');
  calls.length = 0;
  const refusing = { beginCommandGesture: () => false, cancelCommandGesture: () => {} };
  castSpell(refusing, 'revenge', (id) => calls.push(['fire', id]));
  assert.deepEqual(calls, [['fire', 'revenge']], 'no gesture: revenge fires at once and the summon guard decides');

  // A peak that drops the gesture must not revive it into recover.
  const verb = createHeroCommandVerb();
  let peaked = 0;
  verb.tryBegin('horn', () => { peaked++; verb.interrupt(false); }, false);
  verb.tick(1); // plant ends
  verb.tick(5); // one long frame: past both the peak and the gesture end
  assert.equal(peaked, 1, 'peak fires once');
  assert.equal(verb.active(), false, 'interrupted at the peak: the verb stays idle');

  console.log('check-skill-wheel: ok');
} finally {
  await vite.close();
}
