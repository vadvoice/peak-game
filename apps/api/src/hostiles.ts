import { CONFIG, SCALE_TABLE, type HostileSpawn } from '@peak/game-config';
import type { CoopHostile, CoopPlayer } from '@peak/contracts';
import {
  BARREL_COLLIDER,
  OAK_COLLIDER,
  SHATTER_COLLIDER,
  createDutyState,
  createHostileWorld,
  makeHostileBody,
  hostileTakeHit,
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
// The lab pad's layout is the one the client builds, so hostile spawns and nav match across the wire.
import { LAB_SCENES, type LabSceneConfig } from '../../game/src/lab/config';
import type { CombatAuthority } from './combatAuthority';
import { readFileSync } from 'node:fs';

type ArchetypeId = keyof typeof CONFIG.enemy.archetypes;
export type HostileSpawnLike = HostileSpawn & { archetype: string };

/** Plain numbers from CONFIG.enemy and the archetype row. Every `meleeSteps` entry is one beat of the string. */
export function hostileProfileFor(archetype: string): HostileProfile {
  const base = CONFIG.enemy;
  const row = base.archetypes[archetype as ArchetypeId];
  if (!row || row.meleeSteps.length === 0) throw new Error(`hostiles: no archetype row or melee steps for ${archetype}`);
  const awarenessM = base.awarenessRingM + CONFIG.player.awarenessRingM;
  return {
    maxHp: base.maxHp * row.maxHpMult,
    moveSpeed: base.moveSpeed * row.moveSpeedMult,
    postSpeed: base.duty.postSpeed,
    patrolSpeed: base.duty.patrolSpeed,
    ringRadius: base.ringRadius,
    reachM: base.attackRange * 0.95,
    beats: row.meleeSteps.map((step) => ({
      windows: { windupMs: step.windupMs, activeMs: step.activeMs, recoverMs: step.recoverMs },
      damage: base.attackDamage * row.attackDamageMult * step.damageScale,
    })),
    stringRestSec: base.stringRestSec,
    staggerSec: base.staggerMs / 1000,
    flankBearingRad: (row.flankBearingDeg * Math.PI) / 180,
    awarenessM,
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

/** Axis-aligned box of a scale-table collider placed at (x, z) with heading `rotY`; the rotated footprint's AABB. */
function halfBox(id: string, x: number, z: number, out: NavBox[], rotY = 0): void {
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
  out.push({ minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez });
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
 * footprint's AABB. Ground is y = 0. Town, walls and cannon come from `lab-nav.json` (the destruction layout only).
 * shortcut: houses and towers still use the reference mesh box; measure them into lab-nav.json when their nav matters.
 */
export function labNavBoxes(scene: LabSceneConfig = LAB_SCENES.destruction): NavBox[] {
  const out: NavBox[] = [];
  const oakR = SCALE_TABLE.colliders[OAK_COLLIDER]?.capsuleRadius ?? 0;
  for (const o of scene.oaks) out.push({ minX: o.x - oakR, maxX: o.x + oakR, minZ: o.z - oakR, maxZ: o.z + oakR });
  for (const p of [...scene.barrels, ...(scene.kegs ?? [])]) halfBox(BARREL_COLLIDER, p.x, p.z, out);
  for (const p of scene.shatterProps) halfBox(SHATTER_COLLIDER[p.kind]!, p.x, p.z, out, p.rotY ?? 0);
  for (const p of scene.houses) halfBox('prop-house', p.x, p.z, out);
  for (const p of scene.towers) halfBox('prop-destruction-watchtower-section', p.x, p.z, out);
  if (scene === LAB_SCENES.destruction) {
    const g = labNavJson();
    for (const b of [...g.town, ...g.walls, ...g.cannon]) yawedAabb(b, out);
  }
  return out;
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
  records: { get(id: string): HostileRecord | undefined; set(id: string, record: HostileRecord): unknown };
  makeRecord: () => HostileRecord;
  players: () => Iterable<[string, Pick<CoopPlayer, 'x' | 'z' | 'yaw' | 'ready' | 'connected' | 'downed'>]>;
  spawns?: readonly HostileSpawnLike[];
  nav?: readonly NavBox[];
  /** Hero damage from a hostile; the room's combat authority decides (`applyHeroDamage`). */
  hurt: (heroId: string, damage: number, sourceId: string, nowMs: number) => boolean;
  /** Hostiles are hit targets and leave a pose history here, so `hero:hit` can reach them. */
  combat?: Pick<CombatAuthority, 'registerTarget' | 'record'>;
  allies?: AllyLink;
}): HostileService {
  const spawns = opts.spawns ?? LAB_SCENES.destruction.hostiles;
  const nav = opts.nav ?? labNavBoxes();
  const bodies: HostileBody[] = spawns.map((s, i) =>
    makeHostileBody({
      id: `hostile:${i}`,
      index: i + 1,
      archetype: s.archetype,
      profile: hostileProfileFor(s.archetype),
      duty: dutyFor(s),
      x: s.x,
      z: s.z,
      nowMs: 0,
    }),
  );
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
  for (const b of bodies) {
    opts.combat?.registerTarget(b.id, {
      radiusM: b.profile.radiusM,
      get hp() {
        return b.hp;
      },
      set hp(v: number) {
        b.hp = v;
      },
      // Hero melee always staggers (CombatSystem passes stagger: true), so the reel is decided here.
      takeHit: (damage, dirX, dirZ, attackerId) =>
        void hostileTakeHit(
          world,
          b,
          { damage, stagger: true, dirX, dirZ, attacker: heroes.get(attackerId) ?? null },
          nowLast,
        ),
    });
  }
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
        h.knockedDown = p.downed;
        live.push(h);
      }
      const hits: HitEvent[] = [];
      if (opts.allies) live.push(...opts.allies.heroes());
      stepHostileWorld(world, live, dt, nowMs, hits);
      for (const hit of hits) {
        if (opts.allies?.hurt(hit.heroId, hit.damage, nowMs)) continue;
        if (opts.hurt(hit.heroId, hit.damage, hit.hostileId, nowMs)) {
          heroDamage.set(hit.heroId, (heroDamage.get(hit.heroId) ?? 0) + hit.damage);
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
  };
}
