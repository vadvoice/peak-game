// Self-check for the shared hero command pipeline (squad orders + horn): `pnpm --filter @peak/game check-hero-commands`.
// Pure logic on a fake hero; no browser. Covers toggling, queueing behind a committed verb, horn cooldown,
// the camp follow-once path, clear/reset, and dropping queued commands when the hero is down.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  server: { middlewareMode: true, ws: false },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { createHeroCommands } = await vite.ssrLoadModule('/src/ai/heroCommands.ts');

  // A hero whose gestures run until their peak is fired by the test.
  const hero = {
    downed: false,
    gestureOpen: true,
    active: null,
    cancelled: [],
    position: () => ({ x: 1, y: 2, z: 3 }),
    yaw: () => 0.5,
    beginCommandGesture(kind, onPeak) {
      if (!this.gestureOpen) return false;
      this.active = { kind, onPeak };
      return true;
    },
    cancelCommandGesture(firePeak) {
      this.cancelled.push(firePeak);
      this.active = null;
    },
    commandGestureActive() {
      return this.active !== null;
    },
    peak() {
      const a = this.active;
      this.active = null;
      a?.onPeak();
    },
  };
  const log = [];
  let hornReady = true;
  const commands = createHeroCommands({
    hero,
    squad: { allies: [{}], onOrderBroadcast: (order) => log.push(`broadcast:${order}`) },
    bar: { setOrder: (o) => log.push(`bar:${o}`), flash: (id) => log.push(`flash:${id}`) },
    toast: { show: (m) => log.push(`toast:${m}`) },
    sfx: {
      ack: () => log.push('ack'),
      bark: (o) => log.push(`bark:${o}`),
      windup: () => log.push('windup'),
    },
    feelOrder: (o) => log.push(`feel:${o}`),
    horn: {
      ready: () => hornReady,
      onPeak: () => {
        hornReady = false;
        log.push('horn-peak');
      },
    },
  });
  const drain = () => log.splice(0).join(' ');

  // Order key: the gesture starts, its peak lands the order on the squad and bar.
  commands.order('follow');
  assert.equal(commands.current(), 'follow', 'a pending order shows as the current one');
  assert.equal(drain(), 'ack');
  hero.peak();
  assert.equal(commands.orders.current, 'follow');
  assert.equal(drain(), 'bar:follow flash:follow toast:Form up! bark:follow feel:follow broadcast:follow');

  // Same order again toggles it off; the live gesture is cancelled without its peak.
  commands.order('follow');
  assert.equal(commands.current(), 'none');
  assert.deepEqual(hero.cancelled, [false]);
  assert.equal(drain(), 'bar:none');

  // A committed verb blocks the order: it queues, and flush starts it once the hero is free.
  commands.order('charge');
  hero.peak();
  drain();
  hero.gestureOpen = false;
  commands.order('hold');
  assert.equal(commands.busy(), true, 'a refused order is queued');
  assert.equal(drain(), 'ack');
  commands.flush();
  assert.equal(commands.busy(), true, 'flush waits while the gesture is refused');
  hero.gestureOpen = true;
  commands.flush();
  assert.equal(commands.busy(), true, 'queued order starts as a gesture');
  hero.peak();
  assert.equal(commands.orders.current, 'hold');
  assert.equal(commands.busy(), false);
  drain();

  // Horn: starts on press, peak starts the cooldown, a second press refuses with the toast.
  commands.horn();
  hero.peak();
  assert.equal(drain(), 'ack horn-peak');
  commands.horn();
  assert.equal(drain(), 'toast:HORN IS ON COOLDOWN.');
  hornReady = true;

  // Camp follow-once: starts when the hero is free, and stops asking once it has started.
  commands.reset();
  drain();
  assert.equal(commands.followOnce(), true);
  hero.peak();
  assert.equal(commands.orders.current, 'follow');
  assert.equal(drain(), 'bar:follow broadcast:follow');
  commands.reset();
  drain();
  hero.gestureOpen = false;
  assert.equal(commands.followOnce(), false, 'a refused follow-once keeps asking');
  hero.gestureOpen = true;

  // Down: a queued command is dropped on the next flush.
  hero.gestureOpen = false;
  commands.horn();
  assert.equal(commands.busy(), true);
  hero.downed = true;
  commands.flush();
  assert.equal(commands.busy(), false, 'a queued command does not survive going down');
  hero.downed = false;
  hero.gestureOpen = true;
  drain();

  // Clear drops the order and any live gesture; reset puts the squad back on no order.
  commands.order('hold');
  hero.peak();
  drain();
  commands.clear();
  assert.equal(commands.orders.current, 'none');
  assert.equal(drain(), 'bar:none');
  commands.order('charge');
  hero.peak();
  drain();
  commands.reset();
  assert.equal(commands.orders.current, 'none');
  assert.equal(commands.current(), 'none');
  drain();

  // The squad's own order change (auto) lands on the same state.
  commands.setAuto('charge');
  assert.equal(commands.orders.current, 'charge');
  assert.equal(drain(), 'bar:charge');

  console.log('check-hero-commands: ok');
} finally {
  await vite.close();
}
