import type {
  GroundForce,
  HitWeight,
  HostileArchetype,
  SaberComboSide,
} from '@peak/game-config';
import type { Damageable } from './melee';

export type CombatSource = 'mainCharacter' | 'ally' | 'enemy';

/** Optional fight-role tag so drain can pick SFX without guessing the mesh. */
export type CombatRoleTag = 'fighter' | 'archer' | 'mage' | 'rogue' | 'hero';

/**
 * Plain facts emitted by the fixed step. Presentation (juice, SFX, HUD,
 * objective) reacts when main drains the queue once per rendered frame.
 * On `hit` / `kill`, x/y/z is the contact point on the target.
 */
export type CombatEvent =
  /** A swing started (whoosh), whether or not it will connect. */
  | {
      kind: 'swing';
      source: CombatSource;
      side?: SaberComboSide;
      role?: CombatRoleTag;
      hostileArchetype?: HostileArchetype;
    }
  /** Main-hero melee entered the active window (soft foliage part). */
  | { kind: 'slashActive'; source: CombatSource; side?: SaberComboSide }
  /** Hard landing (camera trauma). */
  | { kind: 'land'; impactSpeed?: number }
  /** Alternating gait plant. */
  | { kind: 'footstep'; foot: 'L' | 'R'; speedRatio: number }
  /** Reverse pivot snap. */
  | { kind: 'pivotTurn'; x: number; y: number; z: number }
  /** Hop launch. */
  | { kind: 'jump'; isDoubleJump: boolean }
  /** Hero shoved off or into the ground; y is the soles. */
  | { kind: 'groundBurst'; force: GroundForce; x: number; y: number; z: number }
  /** Mid-air second hop puff. */
  | { kind: 'airPuff'; x: number; y: number; z: number }
  /** A swing finished its active window without touching anything. */
  | {
      kind: 'miss';
      source: CombatSource;
      role?: CombatRoleTag;
      hostileArchetype?: HostileArchetype;
    }
  | {
      kind: 'hit';
      source: CombatSource;
      target: Damageable;
      x: number;
      y: number;
      z: number;
      dirX: number;
      dirZ: number;
      /** Charge contact / stagger weight — not juice hitstop (see main event drain). */
      heavy: boolean;
      role?: CombatRoleTag;
      hostileArchetype?: HostileArchetype;
      blocked?: boolean;
      /** Hopak kicks only. */
      weight?: HitWeight;
      /** Damage dealt to a character. */
      amount?: number;
      /** Launcher, air hit, or counter-hit during a windup. */
      boosted?: boolean;
    }
  | {
      kind: 'kill';
      source: CombatSource;
      target: Damageable;
      x: number;
      y: number;
      z: number;
      dirX: number;
      dirZ: number;
      role?: CombatRoleTag;
      hostileArchetype?: HostileArchetype;
      blocked?: boolean;
      /** Hopak kicks only. */
      weight?: HitWeight;
      /** Damage dealt to a character. */
      amount?: number;
      /** Launcher, air hit, or counter-hit during a windup. */
      boosted?: boolean;
    }
  | {
      kind: 'bowDraw';
      source: CombatSource;
      x?: number;
      y?: number;
      z?: number;
    }
  | {
      kind: 'bowRelease';
      source: CombatSource;
      x?: number;
      y?: number;
      z?: number;
    }
  | {
      kind: 'staffRaise';
      source: CombatSource;
      x?: number;
      y?: number;
      z?: number;
    }
  | {
      kind: 'spellCast';
      source: CombatSource;
      x?: number;
      y?: number;
      z?: number;
    }
  /** An enemy began its telegraphed attack. */
  | {
      kind: 'windup';
      source?: CombatSource;
      hostileArchetype?: HostileArchetype;
      x: number;
      y: number;
      z: number;
    }
  /** Duty guard spotted the party (pre-chase). */
  | {
      kind: 'hostileAlert';
      hostileArchetype: HostileArchetype;
      x: number;
      y: number;
      z: number;
    }
  | {
      kind: 'mainCharacterHurt';
      damage: number;
      x: number;
      y: number;
      z: number;
      dirX: number;
      dirZ: number;
    }
  | { kind: 'heal'; amount: number; x: number; y: number; z: number }
  | { kind: 'mainCharacterDown' }
  | {
      kind: 'propBreak';
      source: CombatSource;
      target: Damageable;
      x: number;
      y: number;
      z: number;
      dirX: number;
      dirZ: number;
    }
  | {
      kind: 'dashStart';
      x: number;
      y: number;
      z: number;
      dirX: number;
      dirZ: number;
    }
  | {
      kind: 'dashEnd';
      x: number;
      y: number;
      z: number;
      dirX: number;
      dirZ: number;
    }
  | { kind: 'dashGhost'; x: number; y: number; z: number; yaw: number }
  | {
      kind: 'footDust';
      x: number;
      y: number;
      z: number;
      count: 1 | 2;
    };

export type CombatEvents = {
  push: (ev: CombatEvent) => void;
  /** Deliver queued events in order, then clear. */
  drain: (handle: (ev: CombatEvent) => void) => void;
};

export function createCombatEvents(): CombatEvents {
  let queue: CombatEvent[] = [];
  let spare: CombatEvent[] = [];
  return {
    push(ev) {
      queue.push(ev);
    },
    drain(handle) {
      if (queue.length === 0) return;
      // Swap so handlers may push follow-up events without re-entrancy issues.
      const batch = queue;
      queue = spare;
      for (let i = 0; i < batch.length; i++) handle(batch[i]!);
      batch.length = 0;
      spare = batch;
    },
  };
}
