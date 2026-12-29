/**
 * Headless self-check for the hostile logic in @peak/sim: strike state machine,
 * pack flank slots with a fixed seed, token caps, hit routes, chase watchdog.
 * Run: `pnpm --filter @peak/sim check-hostile`.
 */
import {
  createAttackTokens,
  createChaseWatch,
  createDutyState,
  createHostileWorld,
  createStrikeClock,
  decideHit,
  distXZ,
  hostileTakeHit,
  makeHostileBody,
  pickNearestTarget,
  ringDesiredVelocity,
  seededRandom,
  smoothstep,
  stepChaseWatch,
  stepHostileWorld,
  type HitDecisionInput,
  type HitEvent,
  type HostileBody,
  type HostileProfile,
  type NavBox,
  type SimHero,
  type TokenCaps,
  type TokenTarget,
} from '../index';

// The sim package has no Node or DOM typings; this script only needs log.
declare const console: { log(msg: string): void };

let checks = 0;
function ok(cond: boolean, msg: string): void {
  checks++;
  if (!cond) throw new Error(`check-hostile FAIL: ${msg}`);
}
function near(a: number, b: number, msg: string, eps = 1e-9): void {
  ok(Math.abs(a - b) <= eps, `${msg} (got ${a}, want ${b})`);
}

type Hero = TokenTarget & { x: number; z: number };
function hero(x: number, z: number, extra: Partial<Hero> = {}): Hero {
  return {
    alive: true,
    x,
    z,
    position: () => ({ x, y: 0, z }),
    ...extra,
  } as Hero;
}

const CAPS: TokenCaps = { mainCharacter: 2, ally: 3, knockdownBonus: 1 };
const caps = (): TokenCaps => CAPS;

// 1. Strike state machine: windup -> active -> recover -> idle, with the window lengths.
{
  const c = createStrikeClock();
  const windows = { windupMs: 300, activeMs: 200, recoverMs: 250 };
  ok(c.tryBegin(0, windows), 'strike begins from idle');
  ok(!c.tryBegin(1, windows), 'no second strike while one is live');
  ok(c.phase() === 'windup' && c.blocksDash(), 'windup blocks dash');
  const a = c.tick(0.29);
  ok(!a.enteredActive && c.phase() === 'windup', 'still winding up at 290 ms');
  const b = c.tick(0.02);
  ok(b.enteredActive && c.phase() === 'active' && b.hitWindow, 'active after windup');
  c.tick(0.21);
  ok(c.phase() === 'recover' && !c.blocksDash() && c.blocksMove(), 'recover after active, still committed');
  const d = c.tick(0.26);
  ok(d.ended && c.phase() === 'idle' && !c.active(), 'strike ends after recover');
  const target = {};
  ok(c.tryBegin(0, windows), 'can begin again after end');
  c.tick(0.31);
  ok(c.claimHit(target) && !c.claimHit(target), 'a target is struck once per swing');
  c.reset();
  ok(c.hitCount() === 0 && c.phase() === 'idle', 'reset clears the swing');
}

// 2. Pack flank slots with a fixed seed: deterministic, spread, sticky per target.
function packRun(seed: string): number[] {
  const rng = seededRandom(seed);
  const t = createAttackTokens(caps);
  const h = hero(0, 0);
  const out: number[] = [];
  for (let id = 1; id <= 4; id++) {
    const pref = (rng() * 2 - 1) * Math.PI;
    out.push(t.flankBearing(id, h, pref));
  }
  // Sticky: asking again returns the same bearing.
  near(t.flankBearing(1, h, 0), out[0]!, 'bearing is sticky per target');
  return out;
}
{
  const first = packRun('check-hostile:pack');
  const second = packRun('check-hostile:pack');
  ok(first.join(',') === second.join(','), 'same seed gives the same pack slots');
  const gap = Math.PI * 0.2;
  for (let i = 0; i < first.length; i++) {
    for (let j = i + 1; j < first.length; j++) {
      const d = Math.abs(Math.atan2(Math.sin(first[i]! - first[j]!), Math.cos(first[i]! - first[j]!)));
      ok(d >= gap - 1e-9, `pack members ${i + 1} and ${j + 1} do not share a side`);
    }
  }
  const t = createAttackTokens(caps);
  const h = hero(0, 0);
  near(t.flankBearing(1, h, Math.PI / 2), Math.PI / 2, 'first guard takes its preferred flank');
  near(t.flankBearing(2, h, -Math.PI / 2), -Math.PI / 2, 'second guard takes the opposite flank');
  near(t.flankBearing(3, h, Math.PI), Math.PI, 'raider goes behind when free');
}

// 3. Token caps: standing hero keeps the normal cap; a knocked-down hero takes one more.
{
  const t = createAttackTokens(caps);
  const standing = hero(0, 0, { isMainCharacter: true });
  ok(t.tryClaim(10, standing) && t.tryClaim(11, standing), 'two tokens on the main character');
  ok(!t.tryClaim(12, standing), 'standing main character holds at the cap');
  const down = hero(0, 0, { isMainCharacter: true, knockedDown: true });
  ok(t.tryClaim(20, down) && t.tryClaim(21, down) && t.tryClaim(22, down), 'knocked-down bonus token');
  ok(!t.tryClaim(23, down), 'knockdown cap holds');
  t.release(20);
  ok(t.tryClaim(23, down), 'released token is reusable');
}

// 4. Hit routes: the state machine table the browser follows.
{
  const base: HitDecisionInput = {
    damage: 10,
    stagger: false,
    phase: 'chase',
    inString: false,
    blocking: false,
    canBlock: true,
    frontal: 1,
    guardBlockDot: 0.3,
    guardDamageScale: 0.4,
  };
  const route = (over: Partial<HitDecisionInput>) => decideHit({ ...base, ...over }).route;
  ok(route({ phase: 'chase' }) === 'chase', 'chase is reacted to');
  ok(route({ phase: 'duty' }) === 'peace', 'duty turns to alert');
  ok(route({ phase: 'alert' }) === 'peace', 'alert stays alert');
  ok(route({ phase: 'windup' }) === 'stagger', 'windup hit staggers');
  ok(route({ stagger: true, phase: 'chase' }) === 'stagger', 'heavy hit staggers');
  ok(route({ inString: true, phase: 'strike' }) === 'hold', 'mid string holds');
  ok(route({ phase: 'recover' }) === 'recover', 'recover reaction');
  ok(route({ phase: 'dead' }) === 'none', 'dead phase has no reaction');
  ok(route({ blocking: true, frontal: 0.9, phase: 'chase' }) === 'chip', 'front block chips');
  ok(route({ blocking: true, frontal: -0.9, phase: 'chase' }) === 'chase', 'back hit is not blocked');
  const chip = decideHit({ ...base, blocking: true, frontal: 0.9 });
  ok(chip.chipBlock && chip.damage === 4, 'chip scales damage by guardDamageScale');
  ok(decideHit({ ...base, phase: 'windup' }).counter, 'windup hit is a counter');
  ok(!decideHit({ ...base, blocking: true, frontal: 0.9, phase: 'windup' }).chipBlock, 'no chip during windup');
}

// 5. Chase watchdog: slide after 0.55 s stuck, home after 1.15 s, side flips each give-up.
{
  const tune = { desired: 0.4, speed: 0.12, slideSec: 0.55, homeSec: 1.15 };
  const w = createChaseWatch(0, 0);
  let last: string = 'ok';
  for (let i = 0; i < 12; i++) last = stepChaseWatch(w, 0, 0, 0.1, 3, tune);
  ok(last === 'home' || last === 'slide', 'stuck chase escalates');
  const w2 = createChaseWatch(0, 0);
  let r = 'ok';
  for (let i = 0; i < 6; i++) r = stepChaseWatch(w2, 0, 0, 0.1, 3, tune);
  ok(r === 'slide', 'slide after 0.6 s of no progress');
  for (let i = 0; i < 6; i++) r = stepChaseWatch(w2, i * 1, 0, 0.1, 3, tune);
  ok(r === 'ok', 'moving again clears the watch');
  const w3 = createChaseWatch(0, 0);
  for (let i = 0; i < 11; i++) stepChaseWatch(w3, 0, 0, 0.1, 3, tune);
  ok(stepChaseWatch(w3, 0, 0, 0.1, 3, tune) === 'home', 'home after 1.15 s stuck');
  ok(w3.slideSide === -1, 'slide side flips on give-up');
}

// 6. Ring circling: holds the ring and stays within move speed.
{
  const r = ringDesiredVelocity({
    selfX: 0,
    selfZ: 0,
    targetX: 2,
    targetZ: 0,
    slotX: 0,
    slotZ: 0,
    side: 1,
    moveSpeed: 3,
    ring: 2,
  });
  near(r.err, 0, 'on the ring the error is zero');
  ok(Math.hypot(r.x, r.z) <= 3 + 1e-9, 'ring speed capped by move speed');
  const far = ringDesiredVelocity({
    selfX: 0,
    selfZ: 0,
    targetX: 10,
    targetZ: 0,
    slotX: 0,
    slotZ: 0,
    side: -1,
    moveSpeed: 3,
    ring: 2,
  });
  ok(far.x > 0 && far.err > 0, 'far from the ring the attacker closes in');
}

// 7. Telegraph curve and target picking.
{
  near(smoothstep(0, 0.2, 0.8), 0, 'smoothstep below min');
  near(smoothstep(1, 0.2, 0.8), 1, 'smoothstep above max');
  near(smoothstep(0.5, 0, 1), 0.5, 'smoothstep midpoint');
  const main = hero(3, 0, { isMainCharacter: true });
  const ally = hero(2.5, 0);
  ok(pickNearestTarget(0, 0, [ally, main], 10, 0.5) === main, 'main character bias pulls the pick');
  ok(pickNearestTarget(0, 0, [ally, main], 10, 1) === ally, 'no bias picks the nearest');
  ok(pickNearestTarget(0, 0, [hero(20, 0)], 10, 1) === null, 'out of range picks nothing');
  near(distXZ(0, 0, 3, 4), 5, 'distXZ');
}

// 8. Duty, patrol, beats, routes, last-seen search and death. Plain profile, no CONFIG.
const DT = 0.05;
const profile: HostileProfile = {
  maxHp: 100,
  impulseDampPerSec: 9,
  moveSpeed: 6,
  postSpeed: 0.85,
  patrolSpeed: 1.15,
  ringRadius: 1.4,
  reachM: 1.4,
  beats: [
    { windows: { windupMs: 250, activeMs: 90, recoverMs: 380 }, damage: 10 },
    { windows: { windupMs: 300, activeMs: 90, recoverMs: 200 }, damage: 7 },
  ],
  stringRestSec: 0.5,
  staggerSec: 0.4,
  flankBearingRad: Math.PI / 2,
  awarenessM: 20,
  alertLingerSec: 0.55,
  pursuitM: 28,
  pursuitExtraM: 8,
  lostSec: 3,
  leashM: 16,
  knockdownReachMult: 1.5,
  openReachMult: 1.25,
  mainBias: 0.9,
  radiusM: 0.4,
  canBlock: true,
  guardBlockDot: 0.3,
  guardDamageScale: 0.5,
};
const pt = (id: string, x: number, z: number, kind = 'post', faceYaw = 0) => ({ id, kind, x, z, faceYaw, durationSec: [2, 2] as const });
const duty = (o: Partial<Parameters<typeof createDutyState>[0]> = {}) =>
  createDutyState({ pois: [], route: [], followRoute: false, schedule: ['post'], homePostId: '', ...o });
const body = (id: string, index: number, x: number, z: number, d = duty()) =>
  makeHostileBody({ id, index, archetype: 'shieldGuard', profile, duty: d, x, z, nowMs: 0 });
const world = (hostiles: HostileBody[], nav: NavBox[] = []) =>
  createHostileWorld({ hostiles, nav, caps: () => ({ mainCharacter: 2, ally: 1, knockdownBonus: 0 }) });
const mainHero = (x: number, z: number): SimHero => ({
  id: 'h1', x, z, yaw: 0, alive: true, isMainCharacter: true, knockedDown: false, openToStrike: false,
  position: () => ({ x, y: 0, z }),
});

// 8a. Duty: a post hostile walks to its post, acts there, and stays on it.
{
  const post = pt('p', 3, 0, 'post', 0.5);
  const b = body('d', 1, 0, 0, duty({ pois: [post], schedule: ['post'], homePostId: 'p' }));
  const w = world([b]);
  for (let i = 0; i < 140; i++) stepHostileWorld(w, [], DT, i * DT * 1000, []);
  ok(distXZ(b.x, b.z, 3, 0) < 0.6, `post hostile reaches its post (${b.x.toFixed(2)}, ${b.z.toFixed(2)})`);
  ok(b.phase === 'idle' && b.hp === profile.maxHp, 'duty hostile stays idle with no hero');
  near(b.yaw, 0.5, 'acting at the post faces the post yaw', 1e-6);
}

// 8b. Patrol: a town guard follows the route in order (b, then c), not at random.
{
  const a = pt('a', 0, 0, 'patrol');
  const bp = pt('b', 10, 0, 'patrol');
  const c = pt('c', 10, 10, 'patrol');
  const d = duty({ pois: [a, bp, c], route: ['a', 'b', 'c'], followRoute: true, schedule: ['patrol'], homePostId: 'a' });
  const g = body('g', 1, 0, 0, d);
  const w = world([g]);
  let sawB = -1;
  let sawC = -1;
  for (let i = 0; i < 1600; i++) {
    stepHostileWorld(w, [], DT, i * DT * 1000, []);
    if (sawB < 0 && distXZ(g.x, g.z, 10, 0) < 0.6) sawB = i;
    if (sawC < 0 && distXZ(g.x, g.z, 10, 10) < 0.6) sawC = i;
  }
  ok(sawB >= 0 && sawC > sawB, `patrol visits b then c (b at ${sawB}, c at ${sawC})`);
}

// 8c. Beats: a string runs every beat in order, each with its own damage.
{
  const b = body('s', 1, 0, 0);
  const h = mainHero(1, 0);
  const w = world([b]);
  const hits: HitEvent[] = [];
  for (let i = 0; i < 400 && hits.length < 4; i++) stepHostileWorld(w, [h], DT, i * DT * 1000, hits);
  ok(hits.length >= 4, `string hits ${hits.length}`);
  ok(hits.slice(0, 4).map((x) => x.damage).join(',') === '10,7,10,7', `beat damage order ${hits.slice(0, 4).map((x) => x.damage)}`);
}

// 8d. Routes: an idle hostile hit by a hero alerts, then chases; a counter reels; a shield chips a frontal blow.
{
  // Alert is the browser's pause (duty.alertLingerSec): the hostile stands still on its attacker, then chases.
  const h1 = mainHero(1, 0);
  const idle = body('r1', 1, 0, 0);
  const hit = hostileTakeHit(world([idle]), idle, { damage: 5, stagger: false, attacker: h1 }, 0);
  ok(hit.route === 'peace' && idle.route === 'peace' && idle.phase === 'alert', 'idle hit reads as a sighting and alerts');

  // A second hit mid-alert keeps the timer: the chase still starts one linger after the first hit.
  const linger = profile.alertLingerSec;
  const aw = body('r1b', 1, 0, 0);
  const aworld = world([aw]);
  let now = 0;
  const tick = (): void => {
    now += DT;
    stepHostileWorld(aworld, [h1], DT, now * 1000, []);
  };
  hostileTakeHit(aworld, aw, { damage: 5, stagger: false, attacker: h1 }, 0);
  for (let i = 0; i < 4; i++) tick();
  const x0 = aw.x;
  const left = aw.alertLeft;
  ok(aw.x === x0 && aw.phase === 'alert', 'alert stands still');
  hostileTakeHit(aworld, aw, { damage: 5, stagger: false, attacker: h1 }, now * 1000);
  ok(aw.phase === 'alert' && aw.alertLeft === left, 'hit mid-alert does not restart the timer');
  for (let i = 0; i < 100 && aw.phase === 'alert'; i++) tick();
  ok(aw.phase === 'chase', 'alert ends in chase');
  ok(now >= linger - DT - 1e-9 && now <= linger + DT + 1e-9, `chase starts one linger after the first hit (${now.toFixed(3)} s)`);

  // A hero blow from idle still reels; the reel ends in alert, not chase.
  const sg = body('r1c', 1, 0, 0);
  hostileTakeHit(world([sg]), sg, { damage: 5, stagger: true, attacker: h1 }, 0);
  ok(sg.phase === 'alert' && sg.staggerLeft > 0, 'a hero blow from idle reels into alert');

  const chase = body('r2', 1, 0, 0);
  chase.phase = 'chase';
  const chip = hostileTakeHit(world([chase]), chase, { damage: 5, stagger: false, dirX: 0, dirZ: -1 }, 0);
  ok(chip.route === 'chip' && chip.chipBlock && chase.routeStart === 0, 'shield chips a frontal blow');
  near(profile.maxHp - chase.hp, 2.5, 'chip takes the guard damage scale');

  const strike = body('r3', 1, 0, 0);
  const sw = world([strike]);
  // Idle sighting alerts for alertLingerSec before the first swing, so allow more than the old instant chase needed.
  for (let i = 0; i < 40 && !strike.clock.active(); i++) stepHostileWorld(sw, [mainHero(1, 0)], DT, i * DT * 1000, []);
  ok(strike.clock.active(), 'hostile is in a swing before the counter');
  const counter = hostileTakeHit(sw, strike, { damage: 5, stagger: true, attacker: mainHero(1, 0) }, 1000);
  ok(counter.route === 'stagger' && !strike.clock.active(), 'a hit in windup counters and cancels the swing');
  ok(strike.staggerLeft > 0 && strike.phase === 'chase' && strike.routeStart === 1000, 'stagger reels then re-picks');
}

// 8e. Last-seen search: a chase that loses the hero walks to where it was seen, then stands down.
{
  const b = body('ls', 1, 0, 0);
  b.phase = 'chase';
  b.engagedSec = 1;
  b.lastSeen = { x: 5, z: 0 };
  const w = world([b]);
  stepHostileWorld(w, [], DT, 0, []);
  ok(b.x > 0 && b.phase === 'chase', 'searching hostile walks toward the last seen spot');
  for (let i = 1; i < 400; i++) stepHostileWorld(w, [], DT, i * DT * 1000, []);
  ok((b.phase as string) === 'idle' && b.lastSeen === null, 'search ends at the spot and the hostile stands down');
}

// 8f. Death: 0 hp goes to dead, releases its token, and stops acting.
{
  const w = world([body('k1', 1, 0, 0), body('k2', 2, 1, 0), body('k3', 3, 2, 0)]);
  const target = mainHero(0, 0);
  const [k1, k2, k3] = w.hostiles as [HostileBody, HostileBody, HostileBody];
  ok(w.tokens.tryClaim(k1.index, target) && w.tokens.tryClaim(k2.index, target), 'two tokens taken (cap 2)');
  ok(!w.tokens.tryClaim(k3.index, target), 'third attacker waits');
  hostileTakeHit(w, k1, { damage: 999, stagger: true }, 0);
  ok(k1.phase === 'dead' && k1.hp === 0, 'lethal hit goes dead');
  ok(w.tokens.tryClaim(k3.index, target), 'death frees its token for another attacker');
  const x0 = k1.x;
  const hits: HitEvent[] = [];
  for (let i = 0; i < 100; i++) stepHostileWorld(w, [target], DT, i * DT * 1000, hits);
  ok(k1.phase === 'dead' && k1.x === x0 && !hits.some((x) => x.hostileId === 'k1'), 'dead hostile stops acting');
}

console.log(`check-hostile: ok (${checks} asserts)`);
