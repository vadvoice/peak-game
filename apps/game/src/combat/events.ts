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
      /** Finisher swing: heavier whoosh. */
      heavy?: boolean;
    }
  /** Main-hero sword strike started (soft foliage part). */
  | { kind: 'slashActive'; source: CombatSource; side?: SaberComboSide }
  /** Hard landing (camera trauma). */
  | { kind: 'land'; impactSpeed?: number }
  /** Hero stamina hit 0 (breath sound, trauma). x/y/z is the head. */
  | { kind: 'staminaExhausted'; x: number; y: number; z: number }
  /** Hero stamina climbed back past the recover mark (second wind). x/y/z is the head. */
  | { kind: 'staminaRecovered'; x: number; y: number; z: number }
  /** Alternating gait plant. */
  | { kind: 'footstep'; foot: 'L' | 'R'; speedRatio: number }
  /** Reverse pivot snap. */
  | { kind: 'pivotTurn'; x: number; y: number; z: number }
  /** Hop launch. */
  | { kind: 'jump'; isDoubleJump: boolean }
  /** Dust kicked up by the hero or a thrown body; y is the soles. */
  | {
      kind: 'groundBurst';
      force: GroundForce;
      x: number;
      y: number;
      z: number;
      /** Way the puffs fly (unit). Only bursts with an arc under 360 need it. */
      dirX?: number;
      dirZ?: number;
      /** 0..1 scale on reach, size and shake; full when absent. */
      power?: number;
    }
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
      /** Hero saber and kicks only. */
      weight?: HitWeight;
      /** Hero blow kind (picks the sound layer). */
      blow?: 'blade' | 'blunt';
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
      /** Hero saber and kicks only. */
      weight?: HitWeight;
      /** Hero blow kind (picks the sound layer). */
      blow?: 'blade' | 'blunt';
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
  /** Hero knocked down by a finisher blow. */
  | { kind: 'mainCharacterKnockdown'; x: number; y: number; z: number }
  /** Hero back on their feet after a knockdown. */
  | { kind: 'mainCharacterGetUp' }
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
  | {
      kind: 'footDust';
      x: number;
      y: number;
      z: number;
      count: 1 | 2;
      /** Co-op seat for step pitch: 0 = local hero, allies use slotIndex + 1. */
      seat?: number;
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
