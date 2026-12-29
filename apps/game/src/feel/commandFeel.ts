import { CONFIG } from '@peak/game-config';
import type { CombatEvents } from '../combat/events';
import type { Ally } from '../units/ally';

export type CommandFeel = {
  /** Staggered ack hops across the current squad (Follow / Hold / Charge). */
  queueAckHops: (allies: readonly Ally[]) => void;
  update: (dt: number) => void;
  clear: () => void;
};

type PendingHop = {
  ally: Ally;
  delay: number;
};

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function createCommandFeel(events: CombatEvents): CommandFeel {
  const pending: PendingHop[] = [];
  const reduced = prefersReducedMotion();
  const feetY = CONFIG.party.capsuleHalfHeight + CONFIG.party.capsuleRadius;

  const fireHop = (ally: Ally): void => {
    ally.motion.impulseHop();
    const p = ally.body.translation();
    events.push({
      kind: 'footDust',
      x: p.x,
      y: p.y - feetY,
      z: p.z,
      // Two puffs per ack hop: a visible small kick, still one dust.emit call per ally.
      count: 2,
      seat: ally.slotIndex + 1,
    });
  };

  return {
    queueAckHops(allies) {
      pending.length = 0;
      if (reduced || allies.length === 0) return;
      const cmd = CONFIG.juice.command;
      const step =
        (cmd.hopStaggerMinMs + cmd.hopStaggerMaxMs) / 2 / 1000;
      for (let i = 0; i < allies.length; i++) {
        pending.push({ ally: allies[i]!, delay: i * step });
      }
    },
    update(dt) {
      if (pending.length === 0) return;
      for (let i = pending.length - 1; i >= 0; i--) {
        const hop = pending[i]!;
        hop.delay -= dt;
        if (hop.delay > 0) continue;
        fireHop(hop.ally);
        pending.splice(i, 1);
      }
    },
    clear() {
      pending.length = 0;
    },
  };
}
