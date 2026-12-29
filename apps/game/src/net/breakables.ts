import { BREAK_DAMAGE_MAX, type BreakableHit, type CoopBreakable } from '@peak/contracts';
import { NO_HIT, type Damageable, type HitResult, type MeleeHit } from '../combat/melee';

/** Knock on a break the server confirmed; the local blow only sets direction and impulse. */
const BREAK_IMPULSE = 6;
/** Local wobble only: keeps the rock path moving until the server answers. It never decides a break. */
const WOBBLE_DAMAGE = 1e-3;

/** A target that can show its finished state without replaying the break. */
type Settleable = { settleBroken?: (dirX: number, dirZ: number) => void };

type BreakableSession = {
  sessionId: string;
  breakables(): Map<string, CoopBreakable>;
  hitBreakable(hit: BreakableHit): void;
  resetBreakables(): void;
  onBreakablesReset(handler: (serverMs: number) => void): void;
};

export type CoopBreakables = {
  /** Wraps a combat target: a hit goes to the server, and the prop breaks only when the server says so. */
  wrap: (id: string, target: Damageable) => Damageable;
  /** Gives the break ids their local targets (the lab's props). Call once they exist. */
  bind: (targetOf: (id: string) => Damageable | undefined) => void;
  /** Runs on every client when the server clears the book; restores the shared props and posts. */
  onReset: (handler: () => void) => void;
  /** Asks the server to clear the book (the shared reset). The local restore runs when the server answers. */
  requestReset: () => void;
  /** Once per render frame. Applies each new broken record, late joiners included. */
  update: () => void;
};

/** Shared breakables for the co-op lab pad. Cosmetic debris stays local. */
export function createCoopBreakables(session: BreakableSession): CoopBreakables {
  let targetOf: ((id: string) => Damageable | undefined) | null = null;
  let resetHandler: (() => void) | null = null;
  const applied = new Set<string>();
  // Break records started before this server time are from before the last reset.
  let resetAt = -Infinity;
  let counter = 0;
  // The first update after bind is the join sync: breaks already in the book show finished, silently.
  let synced = false;

  session.onBreakablesReset((serverMs) => {
    resetAt = serverMs;
    applied.clear();
    resetHandler?.();
  });

  // One wrapper per target: the lab rebuilds its target list every step, and the swing's
  // per-prop dedupe (CombatSystem hitProps) keys on identity, so a fresh proxy each step re-hits.
  const wrappers = new WeakMap<Damageable, Damageable>();
  const wrap = (id: string, real: Damageable): Damageable => {
    const cached = wrappers.get(real);
    if (cached) return cached;
    const proxy: Damageable = new Proxy(real, {
      get(target, key) {
        if (key !== 'takeHit') return Reflect.get(target, key);
        return (hit: MeleeHit): HitResult => {
          if (!real.alive || !(hit.damage > 0)) return NO_HIT;
          // An ally's blow on a prop is not a hero break: it stays local (wobble only, as below).
          if (hit.ally) return real.takeHit({ ...hit, damage: WOBBLE_DAMAGE });
          counter += 1;
          session.hitBreakable({
            id,
            hitDir: Math.atan2(hit.dirZ, hit.dirX),
            damage: Math.min(hit.damage, BREAK_DAMAGE_MAX),
            eventId: `${session.sessionId}:${counter}`,
            // Hero blows carry their swing (one blow per prop per swing); cannon and keg blows have none.
            swing: hit.swing,
          });
          return real.takeHit({ ...hit, damage: WOBBLE_DAMAGE });
        };
      },
    });
    wrappers.set(real, proxy);
    return proxy;
  };

  return {
    wrap,
    bind(lookup) {
      targetOf = lookup;
    },
    onReset(handler) {
      resetHandler = handler;
    },
    requestReset() {
      session.resetBreakables();
    },
    update() {
      if (!targetOf) return;
      const late = !synced;
      synced = true;
      for (const rec of session.breakables().values()) {
        if (rec.state !== 'broken' || applied.has(rec.id) || rec.startTick < resetAt) continue;
        applied.add(rec.id);
        const target = targetOf(rec.id);
        // A released structure piece may already be down through its wall's local release.
        if (!target?.alive) continue;
        const dirX = Math.cos(rec.fallDir);
        const dirZ = Math.sin(rec.fallDir);
        // Targets without a settle (wall pieces, furniture) keep the replayed break below.
        const settle = (target as Settleable).settleBroken;
        if (late && settle) {
          settle.call(target, dirX, dirZ);
          continue;
        }
        target.takeHit({ damage: Infinity, dirX, dirZ, impulse: BREAK_IMPULSE, stagger: false });
      }
    },
  };
}
