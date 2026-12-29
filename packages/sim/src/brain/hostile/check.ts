/** Self-check for the hostile brain. Run: `pnpm --filter @peak/sim check-brain-hostile`. */
import { createHostileMind, resetHostileMind } from './mind';
import { hostileGo, stepHostile } from './states';
import type { HostileCtx, HostileIo, HostileKind, BrainHostilePhase, HostileTune } from './types';

function assert(ok: boolean, msg: string): void {
  if (!ok) throw new Error(`check-brain-hostile: ${msg}`);
}
function eq<T>(a: T, b: T, msg: string): void {
  assert(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
}

const tune: HostileTune = {
  moveSpeed: 6.2,
  canBlock: true,
  flankBearingRad: Math.PI / 2,
  ringRadius: 2.8,
  hurtHpFrac: 0.35,
  hurtRingMult: 1.7,
  alertLingerSec: 0.55,
  leashRadius: 16,
  pursuitExtraM: 8,
  pursuitLostSec: 3,
  stringRestSec: 0.5,
  attackReachM: 1.5,
  knockdownReachMult: 1.5,
  openReachMult: 1.25,
  lureSpeed: 2.4,
  chargeLingerSec: 0.55,
  stuck: { desired: 0.4, speed: 0.12, slideSec: 0.55, homeSec: 1.15 },
  common: {
    lureArriveM: 0.8,
    alertBraceMarginM: 0.6,
    reachFrac: 0.95,
    searchSpeedMult: 0.8,
    searchArriveM: 1,
    ringLookM: 0.5,
    slideLookM: 2.5,
  },
  guard: { interceptM: 4.5 },
  brute: { pressRingM: 1.1 },
  raider: { pullOutSec: 0.9, pullOutRingMult: 1.6, aloneM: 8 },
};

type Log = { alarms: number; released: number; leftDuty: number; recovered: number; claims: number; strings: number };

/** A body stand-in: `strikeOk` lets a string start; `stringOn` is the executor's active flag. */
function makeMind(kind: HostileKind, log: Log, opts: { strikeOk?: boolean } = {}) {
  const state = { stringOn: false, canRecover: true };
  let mind: HostileCtx | null = null;
  const io: HostileIo = {
    claim: () => {
      log.claims++;
      return opts.strikeOk ?? true;
    },
    beginString: () => {
      log.strings++;
      state.stringOn = true;
      hostileGo(mind!, 'windup');
      return true;
    },
    stringActive: () => state.stringOn,
    cancelString: () => {
      state.stringOn = false;
    },
    release: () => {
      log.released++;
    },
    flankSlot: (rel, radius) => ({ x: Math.sin(rel) * radius, z: Math.cos(rel) * radius }),
    leaveDuty: () => {
      log.leftDuty++;
    },
    alarmed: () => {
      log.alarms++;
    },
    canRecover: () => state.canRecover,
    staggerEnded: () => {
      log.recovered++;
    },
  };
  mind = createHostileMind({ kind, tune, io, home: { x: 0, z: 0 }, side: 1 });
  return { mind, state };
}

const log0 = (): Log => ({ alarms: 0, released: 0, leftDuty: 0, recovered: 0, claims: 0, strings: 0 });

/** Step with a hero that is not in contact: pure stepping. */
function run(c: HostileCtx, sec: number, dt = 0.1): void {
  for (let t = 0; t < sec; t += dt) stepHostile(c, dt);
}

// 1. Phase names are the HUD contract, exactly eight.
{
  const names: BrainHostilePhase[] = ['duty', 'alert', 'chase', 'windup', 'strike', 'recover', 'stagger', 'dead'];
  const { mind } = makeMind('shieldGuard', log0());
  eq(mind.phase, 'duty', 'a new hostile starts on duty');
  for (const n of names) assert(typeof n === 'string', 'phase name');
}

// 2. Duty → alert on contact (alarm once, duty post left) → chase after the linger.
{
  const log = log0();
  const { mind } = makeMind('shieldGuard', log);
  mind.contact = true;
  mind.hero = { x: 5, z: 0 };
  stepHostile(mind, 0.1);
  eq(mind.phase, 'alert', 'contact puts a duty hostile on alert');
  eq(log.alarms, 1, 'the alarm is raised once');
  eq(log.leftDuty, 1, 'the duty post is left on alert');
  run(mind, 0.6);
  eq(mind.phase, 'chase', 'alert lingers, then chase');
}

// 3. Alert braces the guard when the hero is in the ring.
{
  const { mind } = makeMind('shieldGuard', log0());
  mind.contact = true;
  mind.hero = { x: 1, z: 0 };
  stepHostile(mind, 0.1);
  stepHostile(mind, 0.1);
  eq(mind.out.brace, true, 'guard braces on alert with the hero close');
}

// 4. Chase with no target and no engagement falls back to duty.
{
  const { mind } = makeMind('lightRaider', log0());
  mind.contact = true;
  mind.hero = { x: 5, z: 0 };
  stepHostile(mind, 0.1);
  run(mind, 0.6);
  mind.contact = false;
  mind.hero = null;
  mind.engagedSec = 0;
  hostileGo(mind, 'chase');
  stepHostile(mind, 0.1);
  eq(mind.phase, 'duty', 'no target and not engaged: back to duty');
}

// 5. Engaged with no target: walks to the last-seen spot before giving up.
{
  const { mind } = makeMind('shieldGuard', log0());
  hostileGo(mind, 'chase');
  mind.hero = { x: 6, z: 0 };
  mind.contact = true;
  stepHostile(mind, 0.1);
  mind.contact = false;
  mind.hero = null;
  stepHostile(mind, 0.1);
  eq(mind.phase, 'chase', 'engaged hostile keeps chasing after the hero leaves');
  eq(mind.out.loco, 'seek', 'it searches toward the last seen spot');
  eq(mind.out.vx > 0, true, 'search walks toward the hero last seen (+x)');
}

// 6. Reach with a token: string starts (windup); when the executor ends, a guard rests, a brute does not.
{
  const log = log0();
  const { mind, state } = makeMind('shieldGuard', log);
  hostileGo(mind, 'chase');
  mind.contact = true;
  mind.hero = { x: 1, z: 0 };
  stepHostile(mind, 0.1);
  eq(mind.phase, 'windup', 'in reach with a token the guard winds up');
  eq(log.strings, 1, 'one string started');
  state.stringOn = false;
  stepHostile(mind, 0.1);
  eq(mind.phase, 'chase', 'string end returns to chase');
  eq(mind.restLeft > 0, true, 'a guard rests after a string in reach');
}
{
  const log = log0();
  const { mind, state } = makeMind('twoHandBrute', log);
  hostileGo(mind, 'chase');
  mind.contact = true;
  mind.hero = { x: 1, z: 0 };
  stepHostile(mind, 0.1);
  state.stringOn = false;
  stepHostile(mind, 0.1);
  eq(mind.restLeft, 0, 'the brute never rests after a string');
}

// 7. Raider pulls out after a string: it moves out to the back ring, no strike.
{
  const log = log0();
  const { mind, state } = makeMind('lightRaider', log);
  hostileGo(mind, 'chase');
  mind.contact = true;
  mind.hero = { x: 1, z: 0 };
  stepHostile(mind, 0.1);
  state.stringOn = false;
  stepHostile(mind, 0.1);
  eq(mind.restLeft > 0.5, true, 'raider rests (pulls out) after a string');
  mind.hero = { x: 1, z: 0 };
  stepHostile(mind, 0.1);
  eq(mind.out.loco, 'ring', 'pulling out is a ring move, not a strike');
  eq(mind.phase, 'chase', 'pulling out stays in chase');
}

// 8. Raider hurt and alone runs to the nearest packmate.
{
  const { mind } = makeMind('lightRaider', log0());
  hostileGo(mind, 'chase');
  mind.contact = true;
  mind.hero = { x: 1, z: 0 };
  mind.hpFrac = 0.3;
  mind.pack = { hurt: null, any: { x: -10, z: 0 }, nearCount: 0 };
  stepHostile(mind, 0.1);
  eq(mind.out.loco, 'seek', 'a hurt raider with no packmate close runs');
  eq(mind.out.vx < 0, true, 'it runs toward the packmate (-x)');
}

// 9. Guard steps in between the hero and a hurt packmate near the hero.
{
  const { mind } = makeMind('shieldGuard', log0());
  hostileGo(mind, 'chase');
  mind.contact = true;
  mind.hero = { x: 0, z: 0 };
  mind.pack = { hurt: { x: 3, z: 0 }, any: { x: 3, z: 0 }, nearCount: 1 };
  mind.x = 0;
  mind.z = 6;
  stepHostile(mind, 0.1);
  eq(mind.out.vx > 0.5, true, 'guard moves toward the point between the hero and the hurt packmate (+x)');
  eq(mind.out.brace, false, 'guard is not in reach, so no brace yet');
}

// 10. Brute presses straight in: seeks the hero when out of its press ring but in reach.
{
  const { mind } = makeMind('twoHandBrute', log0(), { strikeOk: false });
  hostileGo(mind, 'chase');
  mind.contact = true;
  mind.hero = { x: 1.3, z: 0 };
  mind.x = 0;
  mind.z = 0;
  stepHostile(mind, 0.1);
  eq(mind.out.loco, 'seek', 'brute closes in on the hero');
  eq(mind.out.vx > 0, true, 'toward the hero');
}

// 11. Lure: a duty hostile walks to the noise point, then the lure clears on arrival.
{
  const { mind } = makeMind('shieldGuard', log0());
  mind.lure = { x: -5, z: 0, timer: 4 };
  stepHostile(mind, 0.1);
  eq(mind.out.loco, 'lure', 'lured duty hostile walks to the noise');
  eq(mind.out.vx < 0, true, 'toward the noise (-x)');
  mind.x = -4.9;
  stepHostile(mind, 0.1);
  eq(mind.lure, null, 'lure ends on arrival');
}

// 12. Charge set: a charger in reach plants the chaser and braces it; it is one set per charge.
{
  const { mind } = makeMind('shieldGuard', log0());
  hostileGo(mind, 'chase');
  mind.contact = true;
  mind.hero = { x: 5, z: 0 };
  mind.chargers = 1;
  mind.chargerAt = { x: 5, z: 0 };
  stepHostile(mind, 0.1);
  eq(mind.out.loco, 'brake', 'a charge set plants the chaser');
  eq(mind.out.brace, true, 'and braces it');
  eq(mind.phase, 'chase', 'the set stays in chase');
  mind.chargers = 0;
  for (let t = 0; t < 1; t += 0.1) stepHostile(mind, 0.1);
  mind.chargers = 1;
  stepHostile(mind, 0.1);
  eq(mind.out.loco, 'brake', 'a charger back in reach after a clear is a new charge and re-arms the set');
  for (let t = 0; t < 0.8; t += 0.1) stepHostile(mind, 0.1);
  eq(mind.out.loco === 'brake', false, 'once spent, no re-plant while the same charger stays in reach');
}

// 13. Leash: a hostile beyond its leash walks home on duty and resumes the post.
{
  const { mind } = makeMind('twoHandBrute', log0());
  hostileGo(mind, 'chase');
  mind.x = 40;
  mind.z = 0;
  mind.contact = true;
  mind.hero = { x: 42, z: 0 };
  stepHostile(mind, 0.1);
  eq(mind.phase, 'duty', 'beyond the leash the hostile goes home on duty');
  eq(mind.out.resumeHome, true, 'and asks the body to resume its home post');
}

// 14. Stagger interrupts any state; the hostile recovers only once the body says it may.
{
  const log = log0();
  const { mind, state } = makeMind('lightRaider', log);
  hostileGo(mind, 'chase');
  mind.hero = { x: 1, z: 0 };
  mind.contact = true;
  mind.stagger = true;
  mind.timer = 0.2;
  state.canRecover = false;
  stepHostile(mind, 0.1);
  eq(mind.phase, 'stagger', 'a stagger interrupts the chase');
  run(mind, 0.5);
  eq(mind.phase, 'stagger', 'a stagger waits for the touchdown');
  state.canRecover = true;
  stepHostile(mind, 0.1);
  eq(mind.phase, 'chase', 'the stagger ends in chase');
  eq(log.recovered, 1, 'the body is told the stagger ended once');
}

// 15. Dead wins over everything; reset puts the hostile back on duty at home.
{
  const { mind } = makeMind('shieldGuard', log0());
  hostileGo(mind, 'chase');
  mind.dead = true;
  stepHostile(mind, 0.1);
  eq(mind.phase, 'dead', 'a kill forces dead');
  resetHostileMind(mind);
  eq(mind.phase, 'duty', 'reset returns to duty');
  eq(mind.engagedSec, 0, 'reset clears engagement');
  eq(mind.dead, false, 'reset clears the dead flag');
}

// Shared guard: no phase other than the eight HUD names ever appears.
{
  const allowed = new Set(['duty', 'alert', 'chase', 'windup', 'strike', 'recover', 'stagger', 'dead']);
  const { mind } = makeMind('twoHandBrute', log0());
  for (let i = 0; i < 40; i++) {
    mind.contact = i % 7 < 4;
    mind.hero = { x: 1.2, z: 0 };
    stepHostile(mind, 0.1);
    assert(allowed.has(mind.phase), `unexpected phase ${mind.phase}`);
  }
}

declare const console: { log: (m: string) => void };
console.log('check-brain-hostile: ok (duty/alert/chase, string rest by archetype, raider pull-out and pack run, guard interpose, brute press, lure, charge set, leash, stagger, dead)');
