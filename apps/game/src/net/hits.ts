import { HIT_DAMAGE_MAX, type CoopActionName, type HitRequest } from '@peak/contracts';
import { NO_HIT, type Damageable, type HitResult, type MeleeHit } from '../combat/melee';

/** Local blow for the hit reaction only: the target's HP waits for the server. */
const WOBBLE_DAMAGE = 1e-3;

type HitSession = {
  sessionId: string;
  serverNow(): number;
  hit(req: HitRequest): void;
};

/**
 * Client hits on a non-hero target in co-op. The blow goes to the server as a request, and the
 * local hit reaction (hit-stop, sparks) plays at once. `moveNow` names the combo move the
 * hero is in when the blow lands.
 */
export function createCoopHits(session: HitSession, moveNow: () => CoopActionName | null) {
  let counter = 0;
  return {
    wrap: (id: string, real: Damageable): Damageable =>
      new Proxy(real, {
        get(target, key) {
          if (key !== 'takeHit') return Reflect.get(target, key);
          return (hit: MeleeHit): HitResult => {
            // Only the hero's own swing is a hero blow. Ally and other blows on this target stay local:
            // the server's allies strike hostiles themselves, so forwarding them would count twice.
            if (hit.swing === undefined) return real.takeHit(hit);
            const kind = moveNow();
            // No move, no request: nothing is claimed, so nothing lands.
            if (!real.alive || !(hit.damage > 0) || !kind) return NO_HIT;
            counter += 1;
            session.hit({
              targetId: id,
              kind,
              damage: Math.min(hit.damage, HIT_DAMAGE_MAX),
              attackTick: session.serverNow(),
              eventId: `${session.sessionId}:${counter}`,
              swingId: hit.swing,
            });
            return real.takeHit({ ...hit, damage: WOBBLE_DAMAGE });
          };
        },
      }),
  };
}
