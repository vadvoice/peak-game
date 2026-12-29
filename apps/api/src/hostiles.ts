import { COMBAT_TUNING, COMBO_MOVES, CONFIG, SCALE_TABLE, type ComboMove, type ComboMoveId, type HostileSpawn } from '@peak/game-config';
import { COOP_ACTIONS, type CoopHostile, type CoopPlayer } from '@peak/contracts';
import {
  BARREL_COLLIDER,
  OAK_COLLIDER,
  SHATTER_COLLIDER,
  createDutyState,
  createHostileWorld,
  makeHostileBody,
  hostileTakeHit,
  knockSlide,
  smoothstep,
  stepHostileWorld,
  type DutyPoi,
  type DutyState,
  type HitEvent,
  type HostileBody,
  type HostileProfile,
  type HostileWorld,
  type NavBox,
  type SimHero,
} from '@peak/sim';
// The room's scenario (layout, nav, tuning) is the one the client builds, so hostile spawns and nav match across the wire.
import { coopScenario, type CoopScenario, type HostileArchetypeTuning, type LabSceneConfig } from '@peak/scenarios';
import type { CombatAuthority } from './combatAuthority';
import { readFileSync } from 'node:fs';

type ArchetypeId = keyof typeof CONFIG.enemy.archetypes;
export type HostileSpawnLike = HostileSpawn & { archetype: string };

/** Plain numbers from CONFIG.enemy and the archetype row. Every `meleeSteps` entry is one beat of the string. `tuning` multiplies the row; unset fields are x1. */
export function hostileProfileFor(archetype: string, tuning?: HostileArchetypeTuning): HostileProfile {
  const base = CONFIG.enemy;
  const row = base.archetypes[archetype as ArchetypeId];
  if (!row || row.meleeSteps.length === 0) throw new Error(`hostiles: no archetype row or melee steps for ${archetype}`);
  const awarenessM = base.awarenessRingM + CONFIG.player.awarenessRingM;
  const hpMult = tuning?.maxHpMult ?? 1;
  const speedMult = tuning?.moveSpeedMult ?? 1;
  const damageMult = tuning?.attackDamageMult ?? 1;
  return {
    maxHp: base.maxHp * row.maxHpMult * hpMult,
    moveSpeed: base.moveSpeed * row.moveSpeedMult * speedMult,
    postSpeed: base.duty.postSpeed,
    patrolSpeed: base.duty.patrolSpeed,
    ringRadius: base.ringRadius,
    reachM: base.attackRange * 0.95,
    beats: row.meleeSteps.map((step) => ({
      windows: { windupMs: step.windupMs, activeMs: step.activeMs, recoverMs: step.recoverMs },
      damage: base.attackDamage * row.attackDamageMult * damageMult * step.damageScale,
      knockdown: (step as { knockdown?: boolean }).knockdown === true,
    })),
    stringRestSec: base.stringRestSec,
    staggerSec: base.staggerMs / 1000,
    impulseDampPerSec: COMBAT_TUNING.impulseDampPerSec,
    flankBearingRad: (row.flankBearingDeg * Math.PI) / 180,
    awarenessM,
    alertLingerSec: base.duty.alertLingerSec,
    pursuitM: awarenessM + base.pursuit.extraRadiusM,
    pursuitExtraM: base.pursuit.extraRadiusM,
    lostSec: base.pursuit.lostSec,
    leashM: base.leashRadius,
    knockdownReachMult: base.knockdownReachMult,
    openReachMult: base.openReachMult,
    mainBias: base.mainCharacterTargetBias,
    radiusM: base.capsuleRadius,
    canBlock: row.canBlock,
    guardBlockDot: row.guardBlockDot,
    guardDamageScale: row.guardDamageScale,
  };
}

/** A nav box; `id` names the shared breakable whose break drops it (see `dropNav`). */
export type TaggedNavBox = NavBox & { id?: string };

/** Axis-aligned box of a scale-table collider placed at (x, z) with heading `rotY`; the rotated footprint's AABB. */
function halfBox(id: string, x: number, z: number, out: TaggedNavBox[], rotY = 0, tag?: string): void {
  const e = SCALE_TABLE.colliders[id];
  if (!e?.halfExtents) throw new Error(`hostiles: no box for ${id}`);
  const [hx, , hz] = e.halfExtents;
  const [px, , pz] = e.position ?? [0, 0, 0];
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const cx = x + px * c + pz * s;
  const cz = z - px * s + pz * c;
  const ex = Math.abs(hx * c) + Math.abs(hz * s);
  const ez = Math.abs(hx * s) + Math.abs(hz * c);
  out.push({ id: tag, minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez });
}

/** Measured lab colliders (town, walls, cannon): `scripts/gen-lab-nav.mjs` writes it from the browser's collider code. */
const LAB_NAV_URL = new URL('../../game/public/data/destruction/lab-nav.json', import.meta.url);

type LabNavBox = { x: number; z: number; hx: number; hz: number; yaw: number };
type LabNavJson = { groups: { town: LabNavBox[]; walls: LabNavBox[]; cannon: LabNavBox[] } };

/** Measured boxes of the lab layout the json was built for (the destruction scene). */
const labNavJson = (): LabNavJson['groups'] => (JSON.parse(readFileSync(LAB_NAV_URL, 'utf8')) as LabNavJson).groups;

/** World XZ footprint of a yawed box: its AABB. shortcut: a rotated box is widened to its AABB (conservative, hostiles stop short); upgrade to OBB nav when a non-quarter-turn box blocks a real path. */
function yawedAabb(b: LabNavBox, out: NavBox[]): void {
  const c = Math.abs(Math.cos(b.yaw));
  const s = Math.abs(Math.sin(b.yaw));
  const ex = b.hx * c + b.hz * s;
  const ez = b.hx * s + b.hz * c;
  out.push({ minX: b.x - ex, maxX: b.x + ex, minZ: b.z - ez, maxZ: b.z + ez });
}

/**
 * Lab nav as data: axis-aligned boxes for the solid props and houses, rotated props as their
 * footprint's AABB. Ground is y = 0. `measured` adds the town, walls and cannon from `lab-nav.json`,
 * which were measured from the destruction layout only; pass it only for that layout.
 * shortcut: houses and towers still use the reference mesh box; measure them into lab-nav.json when their nav matters.
 */
export function labNavBoxes(scene: LabSceneConfig, measured: boolean): TaggedNavBox[] {
  const out: TaggedNavBox[] = [];
  const oakR = SCALE_TABLE.colliders[OAK_COLLIDER]?.capsuleRadius ?? 0;
  // Tags match the shared breakable ids (`breakableId` in @peak/sim). Kegs and cannon are not shared, so they stay untagged.
  scene.oaks.forEach((o, i) => out.push({ id: `oak:${i}`, minX: o.x - oakR, maxX: o.x + oakR, minZ: o.z - oakR, maxZ: o.z + oakR }));
  scene.barrels.forEach((p, i) => halfBox(BARREL_COLLIDER, p.x, p.z, out, 0, `barrel:${i}`));
  for (const p of scene.kegs ?? []) halfBox(BARREL_COLLIDER, p.x, p.z, out);
  scene.shatterProps.forEach((p, i) => halfBox(SHATTER_COLLIDER[p.kind]!, p.x, p.z, out, p.rotY ?? 0, `shatter:${i}`));
  for (const p of scene.houses) halfBox('prop-house', p.x, p.z, out);
  for (const p of scene.towers) halfBox('prop-destruction-watchtower-section', p.x, p.z, out);
  if (measured) {
    const g = labNavJson();
    for (const b of [...g.town, ...g.walls, ...g.cannon]) yawedAabb(b, out);
  }
  return out;
}

/** Nav a scenario gives its hostiles: the lab's measured boxes for `nav: 'lab'`, none for `nav: 'none'`. */
export function scenarioNav(scenario: CoopScenario): TaggedNavBox[] {
  return scenario.nav === 'lab' ? labNavBoxes(scenario.layout, true) : [];
}

/** Home post: the authored one, else the nearest POI, as the browser picks it. */
function homePostOf(s: HostileSpawn, pois: readonly DutyPoi[]): string {
  if (s.homePostId) return s.homePostId;
  let best = pois[0]?.id ?? '';
  let bestD = Infinity;
  for (const p of pois) {
    const d = Math.hypot(p.x - s.x, p.z - s.z);
    if (d < bestD) {
      bestD = d;
      best = p.id;
    }
  }
  return best;
}

/** Duty and patrol for one spawn, with the same defaults the browser reads (`CONFIG.enemy.duty`). */
function dutyFor(s: HostileSpawn): DutyState {
  const pois = s.posts ?? CONFIG.enemy.duty.posts;
  const schedule = s.schedule?.length ? s.schedule : [s.duty ?? 'post', 'patrol'];
  return createDutyState({
    pois,
    route: s.patrolRoute ?? CONFIG.enemy.duty.patrolRoute,
    followRoute: s.followPatrolRoute === true,
    schedule,
    homePostId: homePostOf(s, pois),
  });
}

/** Wall ms from a move's start to its strike end and to its end, on the client's move clock. */
const moveClockCache = new Map<string, { strikeEndMs: number; endMs: number }>();
const CLOCK_STEP_SEC = 1 / 120;

/**
 * Mirrors comboTimeScale (apps/game/src/player/CombatAnimator.ts) and advanceMove (net/remoteAction.ts),
 * which import three.js and cannot load here. shortcut: a copy of the client's move curve, so a change there must be made here too; upgrade by moving the curve into game-config.
 */
function comboTimeScale(move: ComboMove, u: number): number {
  const { windup, strike, recovery } = move.timeScale;
  if (u < move.anticipationEnd) {
    return windup * (1 + (COMBAT_TUNING.windupHang - 1) * smoothstep(u / move.anticipationEnd, 0, 1));
  }
  if (u < move.strikeEnd) return strike;
  const contact = COMBAT_TUNING.contactScale;
  return contact + (recovery - contact) * smoothstep((u - move.strikeEnd) / (1 - move.strikeEnd), 0, 1);
}

function moveClock(id: ComboMoveId): { strikeEndMs: number; endMs: number } {
  const cached = moveClockCache.get(id);
  if (cached) return cached;
  const move = COMBO_MOVES[id];
  const span = move.endAt - move.startAt;
  let u = 0;
  let sec = 0;
  let strikeEndSec = 0;
  while (u < 1) {
    u = Math.min(1, u + (CLOCK_STEP_SEC * comboTimeScale(move, u)) / span);
    sec += CLOCK_STEP_SEC;
    if (strikeEndSec === 0 && u >= move.strikeEnd) strikeEndSec = sec;
  }
  const out = { strikeEndMs: strikeEndSec * 1000, endMs: sec * 1000 };
  moveClockCache.set(id, out);
  return out;
}

/**
 * True while a hero's replicated combo move is in its recovery (past strike end, not yet over):
 * the solo `openToStrike` rule. Dash, sit and none never open a hero.
 */
export function heroOpenToStrike(p: Pick<CoopPlayer, 'action' | 'actionTick'>, nowMs: number): boolean {
  const name = (COOP_ACTIONS as readonly string[])[p.action];
  if (!name || !(name in COMBO_MOVES)) return false;
  const clock = moveClock(name as ComboMoveId);
  const elapsed = Math.max(0, nowMs - p.actionTick);
  return elapsed >= clock.strikeEndMs && elapsed < clock.endMs;
}

/** How long a knocked-down hero stays down on the server: the solo lie time only (fall and get-up are client-side). shortcut: the fall and get-up clips are not on the server. */
const KNOCK_LIE_MS = COMBAT_TUNING.heroKnockdown.lieSec * 1000;

/** Where the hostile body's centre sits above ground: the capsule half height plus radius. */
const BODY_Y = CONFIG.enemy.capsuleHalfHeight + CONFIG.enemy.capsuleRadius;

export type HostileRecord = CoopHostile;

export type HostileService = {
  /** Fixed-tick step. Writes changed records; hero hits go through `opts.hurt`. */
  step(dt: number, nowMs: number): void;
  /** Hostile damage the authority accepted, per hero session. */
  heroDamage: Map<string, number>;
  /** Live hostiles as foes for allies. */
  foes(): { id: string; x: number; z: number }[];
  /** An ally's blow on a hostile: the same hostileTakeHit path as a hero's. */
  strike(hostileId: string, damage: number, dirX: number, dirZ: number, attacker: SimHero, nowMs: number): void;
  /** Back to the spawn layout: full HP, idle, no tokens or knock state. Wired to the room's shared reset message. */
  reset(): void;
  /** A shared breakable broke: its nav boxes stop blocking hostiles. `reset()` puts them back. */
  dropNav(id: string): void;
  /** True while a heavy hostile blow keeps this hero down (the solo knockedDown state). */
  isKnockedDown(heroId: string, nowMs: number): boolean;
};

/** Co-op allies as hostile targets and hit receivers (apps/api allies.ts). */
export type AllyLink = {
  /** Ally heroes: alive ones are targets, the rest are ignored by pickNearestTarget. */
  heroes(): readonly SimHero[];
  /** True when `id` is an ally and the hit was taken by it; false leaves the hit to the hero path. */
  hurt(id: string, damage: number, nowMs: number): boolean;
};

/**
 * Owns the lab pad's hostile records for one room. Co-op heroes are the only party;
 * every living hero is a token target (co-op has no allies on the pad yet).
 */
export function createHostileService(opts: {
  /** Layout, nav and tuning for the room. Defaults to the default co-op scenario. */
  scenario?: CoopScenario;
  records: { get(id: string): HostileRecord | undefined; set(id: string, record: HostileRecord): unknown };
  makeRecord: () => HostileRecord;
  players: () => Iterable<[string, Pick<CoopPlayer, 'x' | 'z' | 'yaw' | 'ready' | 'connected' | 'downed' | 'action' | 'actionTick'>]>;
  spawns?: readonly HostileSpawnLike[];
  nav?: readonly NavBox[];
  /** Hero damage from a hostile; the room's combat authority decides (`applyHeroDamage`). */
  hurt: (heroId: string, damage: number, sourceId: string, nowMs: number) => boolean;
  /** Hostiles are hit targets and leave a pose history here, so `hero:hit` can reach them. */
  combat?: Pick<CombatAuthority, 'registerTarget' | 'record'>;
  allies?: AllyLink;
}): HostileService {
  const scenario = opts.scenario ?? coopScenario(undefined);
  const spawns: readonly HostileSpawnLike[] =
    opts.spawns ??
    scenario.layout.hostiles.map((s) => {
      if (!s.archetype) throw new Error(`hostiles: scenario ${scenario.id} has a spawn with no archetype`);
      return { ...s, archetype: s.archetype };
    });
  // Copied so dropNav can splice it; the world holds this same array by reference.
  const nav: TaggedNavBox[] = [...(opts.nav ?? scenarioNav(scenario))];
  const dropped = new Map<string, TaggedNavBox[]>();
  const bodyAt = (i: number, nowMs: number): HostileBody => {
    const s = spawns[i]!;
    return makeHostileBody({
      id: `hostile:${i}`,
      index: i + 1,
      archetype: s.archetype,
      profile: hostileProfileFor(s.archetype, scenario.hostileTuning?.[s.archetype]),
      duty: dutyFor(s),
      x: s.x,
      z: s.z,
      nowMs,
    });
  };
  // Bodies live in one array the world shares; reset() swaps entries in place, so targets look them up by index.
  const bodies: HostileBody[] = spawns.map((_, i) => bodyAt(i, 0));
  const world: HostileWorld = createHostileWorld({
    hostiles: bodies,
    nav,
    caps: () => ({
      mainCharacter: CONFIG.enemy.maxAttackersOnMainCharacter,
      ally: CONFIG.enemy.maxAttackersOnAlly,
      knockdownBonus: CONFIG.enemy.knockdownAttackerBonus,
    }),
  });
  const heroes = new Map<string, SimHero>();
  const heroDamage = new Map<string, number>();
  const last = new Map<string, string>();
  // hero id -> ms until which the hero is knocked down (a heavy hostile blow).
  const knockUntil = new Map<string, number>();
  let nowLast = 0;

  const writeRecords = (): void => {
    for (const b of bodies) {
      const key = `${b.phase}|${b.phaseStartMs}|${b.hp}|${b.x}|${b.z}|${b.yaw}|${b.routeStart}`;
      if (last.get(b.id) === key) continue;
      last.set(b.id, key);
      const rec = opts.records.get(b.id) ?? opts.makeRecord();
      rec.archetype = b.archetype;
      rec.x = b.x;
      rec.y = BODY_Y;
      rec.z = b.z;
      rec.yaw = b.yaw;
      rec.state = b.phase;
      rec.stateStart = b.phaseStartMs;
      rec.route = b.route;
      rec.routeStart = b.routeStart;
      rec.hp = b.hp;
      rec.maxHp = b.profile.maxHp;
      opts.records.set(b.id, rec);
    }
  };
  bodies.forEach((first, i) => {
    const cur = (): HostileBody => bodies[i]!;
    opts.combat?.registerTarget(first.id, {
      radiusM: first.profile.radiusM,
      get hp() {
        return cur().hp;
      },
      set hp(v: number) {
        cur().hp = v;
      },
      // Hero melee always staggers (CombatSystem passes stagger: true), so the reel is decided here.
      takeHit: (damage, dirX, dirZ, attackerId, reaction) =>
        void hostileTakeHit(
          world,
          cur(),
          {
            damage,
            stagger: true,
            dirX,
            dirZ,
            attacker: heroes.get(attackerId) ?? null,
            hitstunSec: reaction?.hitstunSec,
            knockback: reaction?.knockback,
          },
          nowLast,
        ),
      // Burst push: a slide only, no reel (solo shove is an impulse with no stagger).
      shove: (dirX, dirZ, impulse) => {
        const b = cur();
        if (b.phase !== 'dead') knockSlide(b, dirX, dirZ, impulse);
      },
    });
  });
  writeRecords();

  return {
    heroDamage,
    step(dt, nowMs) {
      nowLast = nowMs;
      const live: SimHero[] = [];
      for (const [id, p] of opts.players()) {
        if (!p.ready || !p.connected) continue;
        let h = heroes.get(id);
        if (!h) {
          const hero = { id, x: 0, z: 0, yaw: 0, alive: true, isMainCharacter: true, knockedDown: false, openToStrike: false } as SimHero;
          hero.position = () => ({ x: hero.x, y: 0, z: hero.z });
          heroes.set(id, (h = hero));
        }
        h.x = p.x;
        h.z = p.z;
        h.yaw = p.yaw;
        // Downed (0 HP) heroes are not targets and take no token; a knocked-down hero is a live target with the knockdown reach.
        h.alive = !p.downed;
        h.knockedDown = (knockUntil.get(id) ?? 0) > nowMs;
        h.openToStrike = heroOpenToStrike(p, nowMs);
        live.push(h);
      }
      const hits: HitEvent[] = [];
      if (opts.allies) live.push(...opts.allies.heroes());
      stepHostileWorld(world, live, dt, nowMs, hits);
      for (const hit of hits) {
        if (opts.allies?.hurt(hit.heroId, hit.damage, nowMs)) continue;
        if (opts.hurt(hit.heroId, hit.damage, hit.hostileId, nowMs)) {
          heroDamage.set(hit.heroId, (heroDamage.get(hit.heroId) ?? 0) + hit.damage);
          // As the solo hero: a heavy blow knocks down only a hero who is standing.
          if (hit.knockdown && (knockUntil.get(hit.heroId) ?? 0) <= nowMs) knockUntil.set(hit.heroId, nowMs + KNOCK_LIE_MS);
        }
      }
      for (const b of bodies) opts.combat?.record(b.id, { x: b.x, y: BODY_Y, z: b.z, yaw: b.yaw }, nowMs);
      writeRecords();
    },
    foes() {
      return bodies.filter((b) => b.phase !== 'dead').map((b) => ({ id: b.id, x: b.x, z: b.z }));
    },
    strike(hostileId, damage, dirX, dirZ, attacker, nowMs) {
      const b = bodies.find((x) => x.id === hostileId);
      if (!b || b.phase === 'dead') return;
      nowLast = nowMs;
      hostileTakeHit(world, b, { damage, stagger: true, dirX, dirZ, attacker }, nowMs);
    },
    isKnockedDown(heroId, nowMs) {
      return (knockUntil.get(heroId) ?? 0) > nowMs;
    },
    dropNav(id) {
      if (dropped.has(id)) return;
      const gone: TaggedNavBox[] = [];
      for (let i = nav.length - 1; i >= 0; i--) {
        if (nav[i]!.id === id) gone.push(...nav.splice(i, 1));
      }
      if (gone.length > 0) dropped.set(id, gone);
    },
    reset() {
      for (const boxes of dropped.values()) nav.push(...boxes);
      dropped.clear();
      for (let i = 0; i < bodies.length; i++) bodies[i] = bodyAt(i, nowLast);
      world.tokens.clear();
      knockUntil.clear();
      last.clear();
      writeRecords();
    },
  };
}
