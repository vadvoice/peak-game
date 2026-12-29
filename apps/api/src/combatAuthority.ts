import { HitRequestSchema, REVENGE_UNARMED_ID, type CoopPlayer, type HitAccepted } from '@peak/contracts';
import { COMBAT_TUNING, COMBO_MOVES, CONFIG, type ComboHit } from '@peak/game-config';

/**
 * Server-owned combat for one co-op room: pose history, hit checks against rewound poses,
 * hero HP, downed, regen and revive. Movement stays with the owner; hits are checked here.
 */

export type Pose = { x: number; y: number; z: number; yaw: number };
type Sample = Pose & { t: number };

/** The room's players (a Colyseus MapSchema satisfies this). */
export type PlayerMap = {
  get(id: string): CoopPlayer | undefined;
  [Symbol.iterator](): Iterator<[string, CoopPlayer]>;
};
export type AuthorityRoom = { state: { players: PlayerMap } };

/** A non-hero thing a hero can hit. Hostiles and dummies register here (Phase 4). */
export type HitTarget = {
  radiusM: number;
  hp: number;
  /** Takes an accepted blow and sets `hp`. Without it the authority subtracts the move's damage. Direction is attacker to target; hostiles use it and the attacker id. */
  takeHit?(damage: number, dirX: number, dirZ: number, attackerId: string, reaction?: { knockback: number; hitstunSec: number }): void;
  /** Slam burst push (no damage): horizontal unit direction away from the hero, and the impulse (m/s). */
  shove?(dirX: number, dirZ: number, impulse: number): void;
};

export type HitVerdict = { ok: true; killed: boolean } | { ok: false; reason: string };
export type BurstVerdict = { ok: true; pushed: number } | { ok: false; reason: string };

export type CombatAuthority = {
  /** Records a pose at server time `nowMs`. The room records heroes; hostiles record theirs. */
  record(id: string, pose: Pose, nowMs: number): void;
  /** Drops a leaving hero's history and hold state. */
  forget(id: string): void;
  registerTarget(id: string, target: HitTarget): void;
  removeTarget(id: string): void;
  targetHp(id: string): number | undefined;
  /** Checks a client's melee hit. Accepted hits lower the target's HP record. */
  hit(attackerId: string, raw: unknown, nowMs: number): HitVerdict;
  /** A hero's slam wind burst: shoves each shovable target inside burstRadiusM. Only while the hero is unarmed. */
  burst(attackerId: string, nowMs: number): BurstVerdict;
  /** A teammate's revive hold. The server times it; the client only says held or not. */
  setReviving(reviverId: string, holding: boolean): void;
  /** Hero damage from a hostile or a teammate's blow. Returns false when the hero cannot take it (down, not ready, no damage). */
  damageHero(heroId: string, amount: number, sourceId: string, nowMs: number): boolean;
  /** Regen and revive timers. Call once per fixed step. */
  step(dt: number, nowMs: number): void;
};

const authorities = new WeakMap<object, CombatAuthority>();

/** Within this distance the bearing is noise, so the arc test is skipped (as CombatSystem's POINT_BLANK_M). */
const POINT_BLANK_M = 0.35;

const fail = (reason: string): HitVerdict => ({ ok: false, reason });
const burstFail = (reason: string): BurstVerdict => ({ ok: false, reason });

/** Minimum gap between two bursts from one hero. shortcut: a fixed gap, not keyed to the slam clip; upgrade when the burst carries the move id. */
const BURST_GAP_MS = 500;

/** `onAccepted` fires once per accepted melee blow (the room broadcasts it so clients play hit effects). */
export function createCombatAuthority(
  room: AuthorityRoom,
  onAccepted?: (ev: HitAccepted) => void,
): CombatAuthority {
  const players = room.state.players;
  const windowMs = CONFIG.net.poseHistoryMs;
  const history = new Map<string, Sample[]>();
  const targets = new Map<string, HitTarget>();
  // `${attacker}:${eventId}` -> the ms after which the id can no longer be in the window.
  const seen = new Map<string, number>();
  const lastHurt = new Map<string, number>();
  const holding = new Set<string>();
  const progress = new Map<string, { targetId: string; sinceMs: number }>();
  const lastBurst = new Map<string, number>();
  // attacker -> the swing it is in and the targets that swing has already hit (one blow per target per swing).
  const swings = new Map<string, { id: number; targets: Set<string> }>();

  /** The newest pose at or before `tick`; the oldest kept one when `tick` predates the window. */
  const poseAt = (id: string, tick: number): Pose | null => {
    const samples = history.get(id);
    if (!samples?.length) return null;
    let best = samples[0];
    for (const s of samples) {
      if (s.t > tick) break;
      best = s;
    }
    return best;
  };

  const nearestDowned = (reviver: CoopPlayer, reviverId: string): string | undefined => {
    let best: string | undefined;
    let bestD = CONFIG.net.reviveReachM;
    for (const [id, p] of players) {
      if (id === reviverId || !p.downed || !p.ready) continue;
      const d = Math.hypot(p.x - reviver.x, p.z - reviver.z);
      if (d <= bestD) {
        best = id;
        bestD = d;
      }
    }
    return best;
  };

  /** A hero as a melee target (friendly fire on): its HP is the pose record's own, and a blow lands through damageHero. */
  const heroTarget = (id: string, p: CoopPlayer, attackerId: string, nowMs: number): HitTarget => ({
    radiusM: CONFIG.player.capsuleRadius,
    get hp() {
      return p.hp;
    },
    takeHit: (damage) => {
      api.damageHero(id, damage, attackerId, nowMs);
    },
  });

  const api: CombatAuthority = {
    record(id, pose, nowMs) {
      let samples = history.get(id);
      if (!samples) history.set(id, (samples = []));
      samples.push({ ...pose, t: nowMs });
      // Keep one sample at or before the window start, so a rewind to the window edge has a pose.
      while (samples.length > 1 && samples[1].t <= nowMs - windowMs) samples.shift();
    },

    forget(id) {
      history.delete(id);
      lastHurt.delete(id);
      holding.delete(id);
      progress.delete(id);
      lastBurst.delete(id);
      swings.delete(id);
    },

    registerTarget(id, target) {
      targets.set(id, target);
    },

    removeTarget(id) {
      targets.delete(id);
    },

    targetHp: (id) => targets.get(id)?.hp,

    hit(attackerId, raw, nowMs) {
      const parsed = HitRequestSchema.safeParse(raw);
      if (!parsed.success) return fail('malformed hit');
      const msg = parsed.data;

      for (const [k, expires] of seen) if (expires < nowMs) seen.delete(k);
      const key = `${attackerId}:${msg.eventId}`;
      if (seen.has(key)) return fail('duplicate');
      seen.set(key, nowMs + windowMs);

      const attacker = players.get(attackerId);
      if (!attacker?.ready) return fail('no pose yet');
      if (attacker.downed) return fail('attacker down');

      const hit: ComboHit | undefined = (COMBO_MOVES as Record<string, { hit?: ComboHit } | undefined>)[msg.kind]?.hit;
      if (!hit) return fail('not a melee move');
      // A revenge blow carries the revenge multiplier; any other blow is capped at the move's own damage.
      // shortcut: attacker.revenge is client-reported in the pose; this cap bounds what a client can claim.
      const cap = attacker.revenge === REVENGE_UNARMED_ID ? hit.damage * COMBAT_TUNING.revenge.damageMul : hit.damage;
      if (msg.damage > cap) return fail('damage above move');

      if (msg.attackTick < nowMs - windowMs) return fail('attack tick outside window');
      if (msg.attackTick > nowMs + CONFIG.net.hitClockSlackMs) return fail('attack tick ahead of clock');

      // A hero cannot hit itself; a teammate is a valid melee target (friendly fire on).
      if (msg.targetId === attackerId) return fail('self hit');
      const teammate = players.get(msg.targetId);
      const target = teammate ? heroTarget(msg.targetId, teammate, attackerId, nowMs) : targets.get(msg.targetId);
      if (!target) return fail('unknown target');
      if (target.hp <= 0) return fail('target already down');

      const tick = Math.min(msg.attackTick, nowMs);
      const a = poseAt(attackerId, tick);
      const b = poseAt(msg.targetId, tick);
      if (!a || !b) return fail('no pose history');

      if (Math.abs(b.y - a.y) > CONFIG.combat.meleeMaxDy) return fail('out of range');
      const fx = Math.sin(a.yaw);
      const fz = Math.cos(a.yaw);
      // The swing's sphere sits `reachM` ahead, as in CombatSystem.sweep.
      const cx = a.x + fx * hit.reachM;
      const cz = a.z + fz * hit.reachM;
      if (Math.hypot(b.x - cx, b.z - cz) > hit.radiusM + target.radiusM + CONFIG.net.hitSlackM) {
        return fail('out of range');
      }
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dz);
      if (dist > POINT_BLANK_M && (dx * fx + dz * fz) / dist < hit.arcDot) return fail('out of arc');

      // One blow per target per swing. Checked last, so a refused blow does not use up the swing.
      let swing = swings.get(attackerId);
      if (!swing || swing.id !== msg.swingId) {
        if (swing && msg.swingId < swing.id) return fail('stale swing');
        swings.set(attackerId, (swing = { id: msg.swingId, targets: new Set() }));
      }
      if (swing.targets.has(msg.targetId)) return fail('swing already hit target');
      swing.targets.add(msg.targetId);

      if (target.takeHit) {
        target.takeHit(msg.damage, dist > 1e-3 ? dx / dist : fx, dist > 1e-3 ? dz / dist : fz, attackerId, {
          knockback: hit.knockback,
          hitstunSec: hit.hitstunSec,
        });
      }
      else target.hp -= msg.damage;
      const killed = target.hp <= 0;
      onAccepted?.({ attacker: attackerId, targetId: msg.targetId, kind: msg.kind, x: b.x, y: b.y, z: b.z, killed });
      return { ok: true, killed };
    },

    burst(attackerId, nowMs) {
      const hero = players.get(attackerId);
      if (!hero?.ready || hero.downed) return burstFail('attacker down');
      if (hero.revenge !== REVENGE_UNARMED_ID) return burstFail('not revenge');
      const last = lastBurst.get(attackerId);
      if (last !== undefined && nowMs - last < BURST_GAP_MS) return burstFail('burst too soon');
      lastBurst.set(attackerId, nowMs);

      const { burstRadiusM, burstImpulse } = COMBAT_TUNING.revenge;
      let pushed = 0;
      for (const [id, target] of targets) {
        if (!target.shove || target.hp <= 0) continue;
        const b = poseAt(id, nowMs);
        if (!b) continue;
        const dx = b.x - hero.x;
        const dz = b.z - hero.z;
        const dist = Math.hypot(dx, dz);
        if (dist > burstRadiusM) continue;
        // Dead centre has no bearing: push along the hero's facing.
        target.shove(dist > 1e-3 ? dx / dist : Math.sin(hero.yaw), dist > 1e-3 ? dz / dist : Math.cos(hero.yaw), burstImpulse);
        pushed++;
      }
      return { ok: true, pushed };
    },

    setReviving(reviverId, hold) {
      if (hold) holding.add(reviverId);
      else {
        holding.delete(reviverId);
        progress.delete(reviverId);
      }
    },

    damageHero(heroId, amount, _sourceId, nowMs) {
      const hero = players.get(heroId);
      if (!hero?.ready || hero.downed || !(amount > 0)) return false;
      hero.hp = Math.max(0, hero.hp - amount);
      lastHurt.set(heroId, nowMs);
      hero.hitTick = nowMs;
      if (hero.hp <= 0) {
        hero.hp = 0;
        hero.downed = true;
        hero.knockTick = nowMs;
      }
      return true;
    },

    step(dt, nowMs) {
      for (const [id, hero] of players) {
        if (hero.downed || !hero.ready || hero.hp >= hero.maxHp) continue;
        const hurt = lastHurt.get(id);
        if (hurt !== undefined && nowMs - hurt < CONFIG.hp.regenDelaySec * 1000) continue;
        hero.hp = Math.min(hero.maxHp, hero.hp + CONFIG.hp.regenPerSec * dt);
      }

      for (const reviverId of holding) {
        const reviver = players.get(reviverId);
        if (!reviver?.ready || reviver.downed) {
          holding.delete(reviverId);
          progress.delete(reviverId);
          continue;
        }
        const targetId = nearestDowned(reviver, reviverId);
        if (!targetId) {
          progress.delete(reviverId);
          continue;
        }
        let run = progress.get(reviverId);
        if (!run || run.targetId !== targetId) progress.set(reviverId, (run = { targetId, sinceMs: nowMs }));
        if (nowMs - run.sinceMs < CONFIG.net.reviveHoldSec * 1000) continue;
        const downed = players.get(targetId)!;
        downed.downed = false;
        downed.hp = downed.maxHp * CONFIG.net.reviveHpFrac;
        lastHurt.set(targetId, nowMs);
        // Each revive takes a fresh press: the hold ends here.
        progress.delete(reviverId);
        holding.delete(reviverId);
      }
    },
  };

  authorities.set(room, api);
  return api;
}

/**
 * Hero damage from a hostile or a teammate's blow. Phase 4's hostile authority calls this
 * with the room. Returns false when the hit is refused.
 */
export function applyHeroDamage(
  room: AuthorityRoom,
  heroId: string,
  amount: number,
  sourceId: string,
  nowMs = Date.now(),
): boolean {
  const authority = authorities.get(room);
  if (!authority) throw new Error('applyHeroDamage: room has no combat authority');
  return authority.damageHero(heroId, amount, sourceId, nowMs);
}
