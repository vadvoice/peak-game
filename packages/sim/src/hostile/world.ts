/**
 * Lab hostile world step as plain data: duty posts and patrol, target choice, ring and flank
 * steering, strike timing (StrikeClock) over a string of beats, navigation against axis-aligned
 * boxes on ground 0, and hit events. No three.js, no Rapier, no randomness: the same inputs give
 * the same outputs. The caller owns the records and the heroes.
 */
import { createStrikeClock, type StrikeClock, type StrikeWindows } from '../combat/strikeClock';
import { decideHit, frontalDot, ringDesiredVelocity, type HitDecision, type HitRoute } from './chase';
import {
  createAttackTokens,
  distXZ,
  pickNearestTarget,
  type AttackTokens,
  type TokenCaps,
  type TokenTarget,
  type Vec3,
} from './tokens';

export type NavBox = { minX: number; maxX: number; minZ: number; maxZ: number };

/** A party member as the hostile sees it. The caller keeps one object per session so token claims stay keyed. */
export type SimHero = TokenTarget & {
  readonly id: string;
  x: number;
  z: number;
  yaw: number;
  alive: boolean;
  isMainCharacter: boolean;
  knockedDown: boolean;
  openToStrike: boolean;
  position(): Vec3;
};

export type HostilePhase = 'idle' | 'alert' | 'chase' | 'windup' | 'active' | 'recover' | 'dead';

/** One beat of a string (`meleeSteps` in CONFIG.enemy.archetypes): its own windows and damage. */
export type HostileBeat = { windows: StrikeWindows; damage: number; /** Heavy beat: a landed hit knocks the hero down. */ knockdown?: boolean };

/** A duty point as the lab layout writes it (`HostileDutyPoi` from game-config fits this shape). */
export type DutyPoi = {
  id: string;
  kind: string;
  x: number;
  z: number;
  faceYaw: number;
  durationSec: readonly [number, number];
};

/** Duty and patrol of one hostile. Deterministic: acts for the middle of `durationSec`, cycles the route in order. */
export type DutyState = {
  readonly pois: readonly DutyPoi[];
  readonly route: readonly string[];
  readonly followRoute: boolean;
  readonly schedule: readonly string[];
  readonly homePostId: string;
  scheduleIndex: number;
  routeIndex: number;
  /** Current goal; null means pick the next one from the schedule. */
  poi: DutyPoi | null;
  travelLeft: number;
  /** Seconds left standing at `poi`; 0 while travelling. */
  actLeft: number;
};

/** Plain numbers from CONFIG.enemy, CONFIG.enemy.duty and the archetype row. Read once when the hostile is made. */
export type HostileProfile = {
  maxHp: number;
  moveSpeed: number;
  postSpeed: number;
  patrolSpeed: number;
  ringRadius: number;
  /** Base reach before the open-target multipliers (already 0.95 × attackRange). */
  reachM: number;
  beats: readonly HostileBeat[];
  stringRestSec: number;
  /** Reel time after a stagger (hero blows always stagger). */
  staggerSec: number;
  /** Exponential decay (1/s) of a knock slide's velocity (COMBAT_TUNING.impulseDampPerSec). */
  impulseDampPerSec: number;
  flankBearingRad: number;
  /** Contact distance that wakes an idle hostile. */
  awarenessM: number;
  /** Seconds an idle hostile stands alert (sighted or hit) before it chases. CONFIG.enemy.duty.alertLingerSec. */
  alertLingerSec: number;
  /** Contact distance that keeps a chase retargeting. */
  pursuitM: number;
  pursuitExtraM: number;
  /** Seconds the pursuit lasts after the hero last touched the awareness ring. */
  lostSec: number;
  leashM: number;
  knockdownReachMult: number;
  openReachMult: number;
  mainBias: number;
  /** Body radius used against nav boxes. */
  radiusM: number;
  canBlock: boolean;
  guardBlockDot: number;
  guardDamageScale: number;
};

export type HostileBody = {
  readonly id: string;
  /** 1-based attacker id for the token table. */
  readonly index: number;
  readonly archetype: string;
  readonly profile: HostileProfile;
  readonly clock: StrikeClock;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  readonly homeX: number;
  readonly homeZ: number;
  phase: HostilePhase;
  /** Caller's clock (ms) when the phase last changed. */
  phaseStartMs: number;
  focus: SimHero | null;
  retargetLeft: number;
  /** Seconds left standing alert before the chase starts. */
  alertLeft: number;
  restLeft: number;
  engagedSec: number;
  /** Index into `profile.beats` of the swing in progress. */
  beat: number;
  duty: DutyState;
  /** Knock slide velocity (m/s) from a blow or a burst; decays by `profile.impulseDampPerSec`. */
  slideVx: number;
  slideVz: number;
  /** Where the focus was last seen; a chase that loses it walks here first. */
  lastSeen: { x: number; z: number } | null;
  staggerLeft: number;
  /** Last reaction sent to the client, and the ms it started (a new value means a new reaction). */
  route: HitRoute;
  routeStart: number;
};

export type HitEvent = { hostileId: string; heroId: string; damage: number; /** The beat knocks the hero down. */ knockdown?: boolean };

/** A blow on a hostile. `dirX/dirZ` is the blow's travel direction; `attacker` is the hero who landed it. */
export type HostileBlow = {
  damage: number;
  stagger: boolean;
  dirX?: number;
  dirZ?: number;
  attacker?: SimHero | null;
  /** Reel length of the blow's move (`ComboHit.hitstunSec`); default is the archetype's stagger. */
  hitstunSec?: number;
  /** Horizontal knock speed (m/s) of the blow's move (`ComboHit.knockback`). */
  knockback?: number;
};

export type HostileWorld = {
  hostiles: HostileBody[];
  nav: readonly NavBox[];
  tokens: AttackTokens<SimHero>;
};

const RETARGET_SEC = 0.25;
const DUTY_ARRIVE_M = 0.55;
const DUTY_TRAVEL_SEC = 14;
const LAST_SEEN_ARRIVE_M = 1;
/** Search speed as a share of the chase speed (browser: 0.8). */
const SEARCH_SPEED_MULT = 0.8;
const DUTY_HOLD_KINDS = ['post', 'lookout', 'drill'];

/** The route index that follows `homePostId` (0 when the home post is not on the route). */
export function routeAfter(route: readonly string[], homePostId: string): number {
  if (route.length === 0) return 0;
  const i = route.indexOf(homePostId);
  return i < 0 ? 0 : (i + 1) % route.length;
}

export function createDutyState(o: {
  pois: readonly DutyPoi[];
  route: readonly string[];
  followRoute: boolean;
  schedule: readonly string[];
  homePostId: string;
}): DutyState {
  return {
    ...o,
    scheduleIndex: 0,
    routeIndex: o.followRoute ? routeAfter(o.route, o.homePostId) : 0,
    poi: null,
    travelLeft: 0,
    actLeft: 0,
  };
}

export function createHostileWorld(opts: {
  hostiles: HostileBody[];
  nav: readonly NavBox[];
  caps: () => TokenCaps;
}): HostileWorld {
  return { hostiles: opts.hostiles, nav: opts.nav, tokens: createAttackTokens<SimHero>(opts.caps) };
}

export function makeHostileBody(o: {
  id: string;
  index: number;
  archetype: string;
  profile: HostileProfile;
  duty: DutyState;
  x: number;
  z: number;
  yaw?: number;
  nowMs: number;
}): HostileBody {
  return {
    id: o.id,
    index: o.index,
    archetype: o.archetype,
    profile: o.profile,
    clock: createStrikeClock(),
    x: o.x,
    z: o.z,
    yaw: o.yaw ?? 0,
    hp: o.profile.maxHp,
    homeX: o.x,
    homeZ: o.z,
    phase: 'idle',
    phaseStartMs: o.nowMs,
    focus: null,
    retargetLeft: 0,
    alertLeft: 0,
    restLeft: 0,
    engagedSec: 0,
    beat: 0,
    duty: o.duty,
    lastSeen: null,
    slideVx: 0,
    slideVz: 0,
    staggerLeft: 0,
    route: 'none',
    routeStart: 0,
  };
}

/** Inside a box grown by `r`. */
function inside(b: NavBox, x: number, z: number, r: number): boolean {
  return x >= b.minX - r && x <= b.maxX + r && z >= b.minZ - r && z <= b.maxZ + r;
}

/** A spot is free unless it enters a box the body is not already in. */
function clear(nav: readonly NavBox[], x: number, z: number, r: number, fromX: number, fromZ: number): boolean {
  for (const b of nav) if (inside(b, x, z, r) && !inside(b, fromX, fromZ, r)) return false;
  return true;
}

/** Axis-separated move: x first, then z, so a wall slides the body instead of stopping it dead. */
function moveNav(w: HostileWorld, h: HostileBody, dx: number, dz: number): void {
  const r = h.profile.radiusM;
  const nx = h.x + dx;
  if (clear(w.nav, nx, h.z, r, h.x, h.z)) h.x = nx;
  const nz = h.z + dz;
  if (clear(w.nav, h.x, nz, r, h.x, h.z)) h.z = nz;
}

function setPhase(h: HostileBody, phase: HostilePhase, nowMs: number): void {
  if (h.phase === phase) return;
  h.phase = phase;
  h.phaseStartMs = nowMs;
}

function faceToward(h: HostileBody, x: number, z: number): void {
  h.yaw = Math.atan2(x - h.x, z - h.z);
}

function walkToward(w: HostileWorld, h: HostileBody, x: number, z: number, speed: number, dt: number): void {
  const dist = distXZ(h.x, h.z, x, z);
  if (dist < 0.15) return;
  const step = Math.min(speed * dt, dist);
  faceToward(h, x, z);
  moveNav(w, h, ((x - h.x) / dist) * step, ((z - h.z) / dist) * step);
}

/** The next duty point from the schedule; a kind with no point leaves `poi` null and the next step retries. */
function nextDuty(d: DutyState): void {
  const kind = d.schedule[d.scheduleIndex % d.schedule.length];
  d.scheduleIndex = (d.scheduleIndex + 1) % d.schedule.length;
  d.poi = kind === undefined ? null : dutyPoiOf(d, kind);
  d.travelLeft = DUTY_TRAVEL_SEC;
  d.actLeft = 0;
}

function dutyPoiOf(d: DutyState, kind: string): DutyPoi | null {
  if (kind === 'patrol' && d.followRoute && d.route.length > 0) {
    const id = d.route[d.routeIndex % d.route.length]!;
    d.routeIndex = (d.routeIndex + 1) % d.route.length;
    return d.pois.find((p) => p.id === id) ?? null;
  }
  const home = d.pois.find((p) => p.id === d.homePostId && p.kind === kind);
  return home ?? d.pois.find((p) => p.kind === kind) ?? null;
}

/** Back to the authored home post (after a leash break). */
function resumeDutyHome(d: DutyState): void {
  d.scheduleIndex = 0;
  d.routeIndex = d.followRoute ? routeAfter(d.route, d.homePostId) : 0;
  d.poi = d.pois.find((p) => p.id === d.homePostId) ?? null;
  d.travelLeft = DUTY_TRAVEL_SEC;
  d.actLeft = 0;
}

/** Duty travel to the current point, then stand there for its duration, then the next point. */
function stepDuty(w: HostileWorld, h: HostileBody, dt: number): void {
  const d = h.duty;
  if (!d.poi) nextDuty(d);
  const poi = d.poi;
  if (!poi) return;
  if (d.actLeft > 0) {
    d.actLeft -= dt;
    h.yaw = poi.faceYaw;
    if (d.actLeft <= 0) d.poi = null;
    return;
  }
  d.travelLeft -= dt;
  if (distXZ(h.x, h.z, poi.x, poi.z) <= DUTY_ARRIVE_M || d.travelLeft <= 0) {
    d.actLeft = (poi.durationSec[0] + poi.durationSec[1]) / 2;
    return;
  }
  const speed = DUTY_HOLD_KINDS.includes(poi.kind) ? h.profile.postSpeed : h.profile.patrolSpeed;
  walkToward(w, h, poi.x, poi.z, speed, dt);
}

/** Flank slot on a ring around the focus; token-less attackers take different bearings. */
function flankSlot(w: HostileWorld, h: HostileBody, focus: SimHero): { x: number; z: number } {
  const side = h.index % 2 === 0 ? 1 : -1;
  const rel = w.tokens.flankBearing(h.index, focus, side * h.profile.flankBearingRad);
  const yaw = focus.yaw + rel;
  return {
    x: focus.x + Math.sin(yaw) * h.profile.ringRadius,
    z: focus.z + Math.cos(yaw) * h.profile.ringRadius,
  };
}

/** Reach of a swing against this hero. An open hero (knocked down, or in a move's recovery) is a window: strike from further out. */
function strikeReach(p: HostileProfile, focus: SimHero): number {
  return p.reachM * (focus.knockedDown ? p.knockdownReachMult : focus.openToStrike ? p.openReachMult : 1);
}

/** Starts the first beat of a string; the token is already claimed. */
function beginString(h: HostileBody, nowMs: number): void {
  h.beat = 0;
  h.clock.tryBegin(0, h.profile.beats[0]!.windows);
  setPhase(h, 'windup', nowMs);
}

function stepStrike(w: HostileWorld, h: HostileBody, nowMs: number, dt: number, hits: HitEvent[]): void {
  const t = h.clock.tick(dt);
  const focus = h.focus;
  const beat = h.profile.beats[h.beat]!;
  // The swing lands only on a hero still inside its reach; one who stepped away takes no blow.
  const inReach = focus !== null && distXZ(h.x, h.z, focus.x, focus.z) <= strikeReach(h.profile, focus);
  if (t.hitWindow && focus && focus.alive && inReach && h.clock.claimHit(focus)) {
    hits.push({ hostileId: h.id, heroId: focus.id, damage: beat.damage, knockdown: beat.knockdown === true });
  }
  if (t.ended) {
    // The next beat keeps the token: a string is one committed attack.
    if (h.beat + 1 < h.profile.beats.length) {
      h.beat += 1;
      h.clock.tryBegin(h.beat, h.profile.beats[h.beat]!.windows);
      setPhase(h, 'windup', nowMs);
      return;
    }
    w.tokens.release(h.index);
    h.restLeft = h.profile.stringRestSec;
    setPhase(h, 'chase', nowMs);
    return;
  }
  const ph = h.clock.phase();
  if (ph === 'windup' || ph === 'active' || ph === 'recover') setPhase(h, ph, nowMs);
}

/** Wakes a hostile on `focus`: from idle (sighting or a hit) into a chase. */
function wake(h: HostileBody, focus: SimHero, nowMs: number): void {
  h.focus = focus;
  h.retargetLeft = RETARGET_SEC;
  h.engagedSec = h.profile.lostSec;
  setPhase(h, 'chase', nowMs);
}

/** Sighted or hit from idle: stand alert on `focus` for the linger. Only idle starts it; later hits never restart it. */
function alertOn(h: HostileBody, focus: SimHero, nowMs: number): void {
  h.focus = focus;
  h.alertLeft = h.profile.alertLingerSec;
  setPhase(h, 'alert', nowMs);
}

function stepIdle(w: HostileWorld, h: HostileBody, heroes: readonly SimHero[], nowMs: number, dt: number): void {
  const p = h.profile;
  const aware = pickNearestTarget(h.x, h.z, heroes, p.awarenessM, p.mainBias);
  if (aware) {
    alertOn(h, aware, nowMs);
    return;
  }
  stepDuty(w, h, dt);
}

/** Stands still on its focus until the linger ends, then chases. */
function stepAlert(h: HostileBody, nowMs: number, dt: number): void {
  h.alertLeft -= dt;
  if (h.alertLeft > 0) {
    if (h.focus?.alive) faceToward(h, h.focus.x, h.focus.z);
    return;
  }
  if (!h.focus) {
    setPhase(h, 'idle', nowMs);
    return;
  }
  wake(h, h.focus, nowMs);
}

function stepChase(w: HostileWorld, h: HostileBody, heroes: readonly SimHero[], nowMs: number, dt: number): void {
  const p = h.profile;
  const near = pickNearestTarget(h.x, h.z, heroes, p.awarenessM, p.mainBias);
  h.engagedSec = near ? p.lostSec : Math.max(0, h.engagedSec - dt);
  const leash = p.leashM + (h.engagedSec > 0 ? p.pursuitExtraM : 0);
  if (distXZ(h.x, h.z, h.homeX, h.homeZ) > leash) {
    w.tokens.release(h.index);
    h.focus = null;
    h.lastSeen = null;
    resumeDutyHome(h.duty);
    setPhase(h, 'idle', nowMs);
    return;
  }
  h.retargetLeft -= dt;
  if (h.retargetLeft <= 0 || (h.focus && !h.focus.alive)) {
    h.focus = pickNearestTarget(h.x, h.z, heroes, p.pursuitM, p.mainBias);
    h.retargetLeft = RETARGET_SEC;
    // Sighting is recorded at the retarget, so a hero who drops out of pursuit is searched for where they were in range.
    if (h.focus) h.lastSeen = { x: h.focus.x, z: h.focus.z };
  }
  const focus = h.focus;
  if (!focus) {
    w.tokens.release(h.index);
    // Lost the hero: search where they were last seen, then stand down.
    const ls = h.lastSeen;
    if (ls && h.engagedSec > 0 && distXZ(h.x, h.z, ls.x, ls.z) > LAST_SEEN_ARRIVE_M) {
      walkToward(w, h, ls.x, ls.z, p.moveSpeed * SEARCH_SPEED_MULT, dt);
      return;
    }
    h.lastSeen = null;
    setPhase(h, 'idle', nowMs);
    return;
  }
  faceToward(h, focus.x, focus.z);
  const dist = distXZ(h.x, h.z, focus.x, focus.z);
  if (dist > strikeReach(p, focus)) {
    walkToward(w, h, focus.x, focus.z, p.moveSpeed, dt);
    return;
  }
  if (h.restLeft <= 0 && w.tokens.tryClaim(h.index, focus)) {
    beginString(h, nowMs);
    return;
  }
  const slot = flankSlot(w, h, focus);
  const side = h.index % 2 === 0 ? 1 : -1;
  const want = ringDesiredVelocity({
    selfX: h.x,
    selfZ: h.z,
    targetX: focus.x,
    targetZ: focus.z,
    slotX: slot.x,
    slotZ: slot.z,
    side,
    moveSpeed: p.moveSpeed,
    ring: p.ringRadius,
  });
  moveNav(w, h, want.x * dt, want.z * dt);
}

/** Adds a knock velocity (m/s) away from (dirX, dirZ). The slide is a nav walk, so walls still stop it. */
export function knockSlide(h: HostileBody, dirX: number, dirZ: number, speed: number): void {
  h.slideVx += dirX * speed;
  h.slideVz += dirZ * speed;
}

/**
 * A blow that lands on a hostile. The sim routes it (counter, reel, death) with decideHit and
 * returns the decision; the caller reads the damage and the route from the record.
 */
export function hostileTakeHit(w: HostileWorld, h: HostileBody, blow: HostileBlow, nowMs: number): HitDecision {
  const p = h.profile;
  const striking = h.clock.active();
  const decision = decideHit({
    damage: blow.damage,
    stagger: blow.stagger,
    // An idle hostile reads the blow as a sighting (peace route), not as a chase reaction.
    phase: h.phase === 'idle' ? 'duty' : h.phase,
    inString: striking,
    // A guard holds its shield only while circling, never mid-swing.
    blocking: p.canBlock && h.phase === 'chase' && !striking,
    canBlock: p.canBlock,
    frontal: blow.dirX === undefined || blow.dirZ === undefined ? 0 : frontalDot(blow.dirX, blow.dirZ, h.yaw),
    guardBlockDot: p.guardBlockDot,
    guardDamageScale: p.guardDamageScale,
  });
  h.hp = Math.max(0, h.hp - decision.damage);
  h.route = decision.route;
  h.routeStart = nowMs;
  if (h.hp <= 0) {
    w.tokens.release(h.index);
    h.focus = null;
    h.lastSeen = null;
    h.clock.reset();
    setPhase(h, 'dead', nowMs);
    return decision;
  }
  if (blow.knockback && blow.knockback > 0 && blow.dirX !== undefined && blow.dirZ !== undefined) {
    knockSlide(h, blow.dirX, blow.dirZ, blow.knockback);
  }
  // An idle hostile hit by a hero is sighted: alert on the attacker, then chase (a hit mid-alert keeps the timer).
  const sighting = h.phase === 'idle' && blow.attacker?.alive ? blow.attacker : null;
  if (sighting && decision.route !== 'stagger') alertOn(h, sighting, nowMs);
  if (decision.route === 'stagger') {
    // A reel cancels the swing in progress and releases the token; the hostile re-picks after the reel.
    if (striking) h.clock.reset();
    w.tokens.release(h.index);
    h.beat = 0;
    h.staggerLeft = blow.hitstunSec ?? p.staggerSec;
    if (sighting) alertOn(h, sighting, nowMs);
    // From idle or alert the reel ends in alert (the timer resumes after it); otherwise it re-picks as a chase.
    else if (h.phase !== 'idle' && h.phase !== 'alert') {
      h.focus = null;
      h.retargetLeft = 0;
      setPhase(h, 'chase', nowMs);
    }
  }
  return decision;
}

/** Walks the knock slide and decays it; a speed under 0.05 m/s stops it. */
function stepSlide(w: HostileWorld, h: HostileBody, dt: number): void {
  moveNav(w, h, h.slideVx * dt, h.slideVz * dt);
  const k = Math.exp(-h.profile.impulseDampPerSec * dt);
  h.slideVx *= k;
  h.slideVz *= k;
  if (Math.hypot(h.slideVx, h.slideVz) < 0.05) {
    h.slideVx = 0;
    h.slideVz = 0;
  }
}

/** One fixed step for every hostile. Hits go into `hits`; the caller applies them. */
export function stepHostileWorld(
  w: HostileWorld,
  heroes: readonly SimHero[],
  dt: number,
  nowMs: number,
  hits: HitEvent[],
): void {
  for (const h of w.hostiles) {
    if (h.phase === 'dead') continue;
    if (h.slideVx !== 0 || h.slideVz !== 0) stepSlide(w, h, dt);
    h.restLeft = Math.max(0, h.restLeft - dt);
    if (h.staggerLeft > 0) {
      h.staggerLeft = Math.max(0, h.staggerLeft - dt);
      continue;
    }
    if (h.clock.active()) {
      stepStrike(w, h, nowMs, dt, hits);
      continue;
    }
    if (h.phase === 'idle') stepIdle(w, h, heroes, nowMs, dt);
    else if (h.phase === 'alert') stepAlert(h, nowMs, dt);
    else stepChase(w, h, heroes, nowMs, dt);
  }
}
