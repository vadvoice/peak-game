import { CONFIG } from '@peak/game-config';

export type JumpPhase = 'idle' | 'plant' | 'rise' | 'air' | 'land';

export type JumpTick = {
  launch: boolean;
  enteredAir: boolean;
  enteredLand: boolean;
  endedLand: boolean;
};

export type HeroJump = {
  phase: () => JumpPhase;
  active: () => boolean;
  airborne: () => boolean;
  blocksMove: () => boolean;
  blocksDash: () => boolean;
  tryBegin: (startClipDuration: number) => { timeScale: number } | null;
  /** Coyote / double jump: skip plant, launch on this tick. */
  beginAirLaunch: (startClipDuration: number) => { timeScale: number } | null;
  enterAir: () => void;
  tick: (dt: number, grounded: boolean, vy: number) => JumpTick;
  noteGrounded: (grounded: boolean) => JumpTick;
  reset: () => void;
};

const emptyTick = (): JumpTick => ({
  launch: false,
  enteredAir: false,
  enteredLand: false,
  endedLand: false,
});

/** Fit Jump_Start into plant + rise so takeoff finishes near apex. */
export function jumpStartTimeScale(clipDuration: number): number {
  const j = CONFIG.player.jump;
  const riseSec =
    CONFIG.player.jumpVelocity / Math.max(1e-3, Math.abs(j.airGravity));
  const window = j.plantMs / 1000 + riseSec;
  return clipDuration / Math.max(0.25, window);
}

export function createHeroJump(): HeroJump {
  let phase: JumpPhase = 'idle';
  let elapsed = 0;
  let leftGround = false;

  const enterLand = (out: JumpTick): void => {
    if (phase !== 'rise' && phase !== 'air') return;
    phase = 'land';
    elapsed = 0;
    leftGround = false;
    out.enteredLand = true;
  };

  return {
    phase: () => phase,
    active: () => phase !== 'idle',
    airborne: () => phase === 'rise' || phase === 'air',
    blocksMove: () => phase === 'land',
    blocksDash: () => phase === 'plant' || phase === 'land',
    tryBegin(startClipDuration) {
      if (phase !== 'idle') return null;
      phase = 'plant';
      elapsed = 0;
      leftGround = false;
      return { timeScale: jumpStartTimeScale(startClipDuration) };
    },
    beginAirLaunch(startClipDuration) {
      if (phase === 'plant' || phase === 'land') return null;
      phase = 'rise';
      elapsed = 0;
      leftGround = true;
      return { timeScale: jumpStartTimeScale(startClipDuration) };
    },
    enterAir() {
      if (phase !== 'idle') return;
      phase = 'air';
      elapsed = 0;
      leftGround = true;
    },
    tick(dt, grounded, vy) {
      const out = emptyTick();
      if (phase === 'idle') return out;
      elapsed += dt;
      if ((phase === 'rise' || phase === 'air') && !grounded) {
        leftGround = true;
      }

      if (phase === 'plant') {
        if (elapsed >= CONFIG.player.jump.plantMs / 1000) {
          phase = 'rise';
          elapsed = 0;
          out.launch = true;
        }
        return out;
      }

      if (phase === 'rise') {
        if (grounded && leftGround) {
          enterLand(out);
          return out;
        }
        // Hop never left the floor (ceiling / snap) — abort after a short window.
        if (grounded && elapsed > 0.12) {
          enterLand(out);
          return out;
        }
        if (!grounded && vy <= 0) {
          phase = 'air';
          elapsed = 0;
          out.enteredAir = true;
        }
        return out;
      }

      if (phase === 'air') {
        if (grounded && leftGround) enterLand(out);
        return out;
      }

      if (elapsed >= CONFIG.player.jump.landRecoverMs / 1000) {
        phase = 'idle';
        elapsed = 0;
        out.endedLand = true;
      }
      return out;
    },
    noteGrounded(grounded) {
      const out = emptyTick();
      if (phase !== 'rise' && phase !== 'air') return out;
      if (!grounded) {
        leftGround = true;
        return out;
      }
      if (leftGround) enterLand(out);
      return out;
    },
    reset() {
      phase = 'idle';
      elapsed = 0;
      leftGround = false;
    },
  };
}
