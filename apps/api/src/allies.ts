import { CONFIG } from '@peak/game-config';
import type { CoopPlayer } from '@peak/contracts';
import {
  allySlot,
  createAllyMelee,
  pickNearestFoeInReach,
  stepAllyFollow,
  stepAllyMelee,
  type AllyMelee,
  type SimHero,
} from '@peak/sim';
import type { HostileService } from './hostiles';

/** Ally record as the client reads it. The contracts type and the Colyseus schema belong in room.ts (lead). */
export type AllyRecord = {
  /** Owner's session id (the hero it follows). */
  owner: string;
  x: number;
  /** Capsule centre height above ground. */
  y: number;
  z: number;
  yaw: number;
  /** follow | windup | active | recover | dead */
  state: string;
  stateStart: number;
  /** Server ms of the last blow that landed (a new value means a flinch). */
  hitStart: number;
  hp: number;
  maxHp: number;
};

/**
 * Allies to spawn: the request, capped so heroes plus allies stay within CONFIG.party.maxIncludingMainCharacter
 * and within the scenario's ally cap when it has one.
 */
export function alliesForRoom(requested: number, heroes: number, scenarioMax?: number): number {
  const want = Number.isFinite(requested) ? Math.max(0, Math.floor(requested)) : 0;
  const room = Math.max(0, CONFIG.party.maxIncludingMainCharacter - heroes);
  return Math.min(want, room, CONFIG.party.slotOffsets.length, scenarioMax ?? Infinity);
}

/** One swing: the first fighter chop (the ally's fighter string) and the ally's cooldown and damage. */
const SWING = CONFIG.combat.fighterMeleeSteps[0]!;
const WINDOWS = { windupMs: SWING.windupMs, activeMs: SWING.activeMs, recoverMs: SWING.recoverMs };
const FOLLOW = {
  maxSpeed: CONFIG.party.formWalk,
  catchUp: CONFIG.party.followCatchUp,
  arriveRadius: CONFIG.party.followArriveRadius,
  leash: CONFIG.party.looseLeash,
};
const BODY_Y = CONFIG.party.capsuleHalfHeight + CONFIG.party.capsuleRadius;

export type AllyService = {
  /** Fixed-tick step: follow, melee, write records. */
  step(dt: number, nowMs: number): void;
  /** Ally bodies as hostile targets (`AllyLink.heroes`). */
  heroes(): readonly SimHero[];
  /** A hostile's blow on an ally; false for ids that are not allies (`AllyLink.hurt`). */
  hurt(id: string, damage: number, nowMs: number): boolean;
};

type AllyBody = {
  id: string;
  index: number;
  hero: SimHero;
  melee: AllyMelee;
  hp: number;
  iFramesUntil: number;
  hitStart: number;
  stateStart: number;
  state: string;
  owner: string;
};

/**
 * Co-op allies: one body per ally, spawned once at the first step with a ready hero. Each ally
 * follows its owner (hero by index, modulo the ready heroes) and swings at the nearest hostile
 * in reach. Hostiles reach allies through the hostile world; hits come back through `hurt`.
 * shortcut: no nav on allies (they walk through props), no ally respawn, and late joiners are not capped (the count is set at spawn).
 */
export function createAllyService(opts: {
  records: { get(id: string): AllyRecord | undefined; set(id: string, record: AllyRecord): unknown };
  makeRecord: () => AllyRecord;
  players: () => Iterable<[string, Pick<CoopPlayer, 'x' | 'z' | 'yaw' | 'ready' | 'connected'>]>;
  /** Requested count from `?allies=N` (see `alliesForRoom`). */
  requested: () => number;
  /** The scenario's ally cap, if it sets one. */
  scenarioMax?: number;
  /** Read lazily: the hostile service is built after this one. */
  hostiles: () => Pick<HostileService, 'foes' | 'strike'>;
}): AllyService {
  let bodies: AllyBody[] | null = null;
  const byId = new Map<string, AllyBody>();

  const spawn = (liveCount: number): AllyBody[] => {
    const n = alliesForRoom(opts.requested(), liveCount, opts.scenarioMax);
    const out: AllyBody[] = [];
    for (let i = 0; i < n; i++) {
      const id = `ally:${i}`;
      const hero: SimHero = {
        id,
        x: 0,
        z: 0,
        yaw: 0,
        alive: true,
        isMainCharacter: false,
        knockedDown: false,
        openToStrike: false,
        position: () => ({ x: hero.x, y: BODY_Y, z: hero.z }),
      };
      const b: AllyBody = {
        id,
        index: i,
        hero,
        melee: createAllyMelee(),
        hp: CONFIG.combat.allyMaxHp,
        iFramesUntil: 0,
        hitStart: 0,
        stateStart: 0,
        state: 'follow',
        owner: '',
      };
      out.push(b);
      byId.set(id, b);
    }
    return out;
  };

  return {
    heroes: () => (bodies ?? []).map((b) => b.hero),
    hurt(id, damage, nowMs) {
      const b = byId.get(id);
      if (!b) return false;
      if (b.hp <= 0 || nowMs < b.iFramesUntil) return true;
      b.hp = Math.max(0, b.hp - damage);
      b.iFramesUntil = nowMs + CONFIG.combat.allyIFramesMs;
      b.hitStart = nowMs;
      if (b.hp <= 0) b.hero.alive = false;
      return true;
    },
    step(dt, nowMs) {
      const live: { x: number; z: number; yaw: number; id: string }[] = [];
      for (const [id, p] of opts.players()) {
        if (p.ready && p.connected) live.push({ x: p.x, z: p.z, yaw: p.yaw, id });
      }
      if (!bodies) {
        if (live.length === 0) return;
        bodies = spawn(live.length);
      }
      if (live.length === 0) return;
      const h = opts.hostiles();
      const foes = h.foes();
      for (const b of bodies) {
        const owner = live[b.index % live.length]!;
        b.owner = owner.id;
        const rec = opts.records.get(b.id) ?? opts.makeRecord();
        if (b.hp <= 0) {
          if (b.state !== 'dead') {
            b.state = 'dead';
            b.stateStart = nowMs;
          }
        } else {
          const offset = CONFIG.party.slotOffsets[b.index % CONFIG.party.slotOffsets.length]!;
          const slot = allySlot(owner, offset);
          const foe = pickNearestFoeInReach(b.hero.x, b.hero.z, foes, CONFIG.combat.allyRange);
          const hit = stepAllyMelee(b.melee, foe, dt, { windows: WINDOWS, cooldownSec: CONFIG.combat.allyCooldown });
          if (hit && foe) {
            const d = Math.hypot(foe.x - b.hero.x, foe.z - b.hero.z) || 1;
            h.strike(foe.id, CONFIG.combat.allyDamage, (foe.x - b.hero.x) / d, (foe.z - b.hero.z) / d, b.hero, nowMs);
          }
          if (!b.melee.clock.active()) {
            const f = stepAllyFollow(b.hero, owner, slot, dt, FOLLOW);
            b.hero.x = f.x;
            b.hero.z = f.z;
          }
          b.hero.yaw = foe ? Math.atan2(foe.x - b.hero.x, foe.z - b.hero.z) : owner.yaw;
          const phase = b.melee.clock.phase();
          const state = phase === 'idle' ? 'follow' : phase;
          if (state !== b.state) {
            b.state = state;
            b.stateStart = nowMs;
          }
        }
        rec.owner = b.owner;
        rec.x = b.hero.x;
        rec.y = BODY_Y;
        rec.z = b.hero.z;
        rec.yaw = b.hero.yaw;
        rec.state = b.state;
        rec.stateStart = b.stateStart;
        rec.hitStart = b.hitStart;
        rec.hp = b.hp;
        rec.maxHp = CONFIG.combat.allyMaxHp;
        opts.records.set(b.id, rec);
      }
    },
  };
}
