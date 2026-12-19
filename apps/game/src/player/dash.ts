import { CONFIG } from '@peak/game-config';
import type { CombatEvents } from '../combat/events';
import type { OneShotName } from '../units/characterAnimator';

export type DashPhase = 'idle' | 'windup' | 'burst' | 'recover';

export type DashCameraLead = {
  dirX: number;
  dirZ: number;
  strength: number;
};

export type DashBegin = {
  yaw: number;
  clip: OneShotName;
  timeScale: number;
  iFrameSec: number;
};

export type HeroDash = {
  phase: () => DashPhase;
  active: () => boolean;
  dir: () => { x: number; z: number };
  cooldownRemaining: () => number;
  cameraLead: () => DashCameraLead;
  tryBegin: (
    axes: { x: number; z: number },
    cameraYaw: number,
    clipDuration: (name: OneShotName) => number,
  ) => DashBegin | null;
  tick: (
    dt: number,
    pos: { x: number; y: number; z: number },
    yaw: number,
    events: CombatEvents,
    reducedMotion: boolean,
  ) => { segment: number };
  /** After KCC: cut burst short when PROP/GROUND eat the step. */
  noteTravel: (
    movedX: number,
    movedZ: number,
    pos: { x: number; y: number; z: number },
    events: CombatEvents,
  ) => void;
  tickIdle: (dt: number) => void;
  /** Drop the verb without clearing remaining cooldown. */
  interrupt: () => void;
  reset: () => void;
};

/** Pick dodge clip from dash dir vs camera-facing yaw. */
export function dodgeClipForDash(
  facingYaw: number,
  dirX: number,
  dirZ: number,
): OneShotName {
  const fx = Math.sin(facingYaw);
  const fz = Math.cos(facingYaw);
  const forwardDot = dirX * fx + dirZ * fz;
  const cross = fx * dirZ - fz * dirX;
  if (forwardDot >= 0.45) return 'dodgeForward';
  if (forwardDot <= -0.45) return 'dodgeBack';
  // KayKit Barbarian left is +X; same mirror as A/D strafe.
  return cross > 0 ? 'dodgeRight' : 'dodgeLeft';
}

export function dashVerbSec(): number {
  const d = CONFIG.player.dash;
  return (d.windupMs + d.burstMs + d.recoverMs) / 1000;
}

/** Metres travelled on ease-out curve (u = 1 − t/duration)^k. */
export function dashEaseSegment(
  elapsed: number,
  dt: number,
  duration: number,
  distance: number,
  k: number,
): number {
  if (duration <= 1e-6) return 0;
  const t1 = Math.min(duration, elapsed + dt);
  const u0 = 1 - elapsed / duration;
  const u1 = 1 - t1 / duration;
  const frac0 = Math.pow(Math.max(0, u0), k);
  const frac1 = Math.pow(Math.max(0, u1), k);
  return distance * (frac0 - frac1);
}

const BLOCKED_RATIO = 0.18;

export function createHeroDash(): HeroDash {
  let phase: DashPhase = 'idle';
  let phaseElapsed = 0;
  let burstElapsed = 0;
  let cooldownRem = 0;
  let dirX = 0;
  let dirZ = 0;
  let ghostTimer = 0;
  let ghostsSpawned = 0;
  let leadStrength = 0;
  let lastBurstSeg = 0;

  const enterRecover = (
    pos: { x: number; y: number; z: number },
    events: CombatEvents,
  ): void => {
    if (phase !== 'burst') return;
    phase = 'recover';
    phaseElapsed = 0;
    lastBurstSeg = 0;
    events.push({
      kind: 'dashEnd',
      x: pos.x,
      y: pos.y,
      z: pos.z,
      dirX,
      dirZ,
    });
  };

  return {
    phase: () => phase,
    active: () => phase !== 'idle',
    dir: () => ({ x: dirX, z: dirZ }),
    cooldownRemaining: () => cooldownRem,
    cameraLead: () => ({
      dirX,
      dirZ,
      strength: leadStrength,
    }),
    tryBegin(axes, cameraYaw, clipDuration) {
      if (phase !== 'idle' || cooldownRem > 0) return null;
      const fx = -Math.sin(cameraYaw);
      const fz = -Math.cos(cameraYaw);
      const rx = Math.cos(cameraYaw);
      const rz = -Math.sin(cameraYaw);
      let x = rx * axes.x + fx * -axes.z;
      let z = rz * axes.x + fz * -axes.z;
      const len = Math.hypot(x, z);
      if (len < 1e-6) return null;
      x /= len;
      z /= len;
      dirX = x;
      dirZ = z;
      const yaw = Math.atan2(fx, fz);
      const clip = dodgeClipForDash(yaw, dirX, dirZ);
      const verb = dashVerbSec();
      const d = CONFIG.player.dash;
      phase = 'windup';
      phaseElapsed = 0;
      burstElapsed = 0;
      ghostTimer = 0;
      ghostsSpawned = 0;
      lastBurstSeg = 0;
      cooldownRem = d.cooldownSec;
      leadStrength = 1;
      return {
        yaw,
        clip,
        timeScale: clipDuration(clip) / Math.max(0.25, verb),
        iFrameSec: (d.windupMs + d.burstMs) / 1000,
      };
    },
    tick(dt, pos, yaw, events, reducedMotion) {
      if (phase === 'idle') return { segment: 0 };
      const d = CONFIG.player.dash;
      phaseElapsed += dt;

      if (phase === 'windup') {
        if (phaseElapsed >= d.windupMs / 1000) {
          phase = 'burst';
          phaseElapsed = 0;
          burstElapsed = 0;
          events.push({
            kind: 'dashStart',
            x: pos.x,
            y: pos.y,
            z: pos.z,
            dirX,
            dirZ,
          });
        }
        return { segment: 0 };
      }

      if (phase === 'burst') {
        const burstSec = d.burstMs / 1000;
        const segment = dashEaseSegment(
          burstElapsed,
          dt,
          burstSec,
          d.distance,
          d.easeK,
        );
        burstElapsed += dt;
        lastBurstSeg = segment;
        ghostTimer += dt;
        const ghostInterval = CONFIG.juice.dashGhostIntervalMs / 1000;
        if (
          !reducedMotion &&
          ghostsSpawned < d.ghostCount &&
          ghostTimer >= ghostInterval
        ) {
          ghostTimer = 0;
          ghostsSpawned += 1;
          events.push({
            kind: 'dashGhost',
            x: pos.x,
            y: pos.y,
            z: pos.z,
            yaw,
          });
        }
        if (burstElapsed >= burstSec) {
          enterRecover(pos, events);
        }
        return { segment };
      }

      if (phaseElapsed >= d.recoverMs / 1000) {
        phase = 'idle';
        phaseElapsed = 0;
      }
      return { segment: 0 };
    },
    noteTravel(movedX, movedZ, pos, events) {
      if (phase !== 'burst' || lastBurstSeg <= 1e-5) return;
      const along = movedX * dirX + movedZ * dirZ;
      if (along < lastBurstSeg * BLOCKED_RATIO) {
        enterRecover(pos, events);
      }
    },
    tickIdle(dt) {
      cooldownRem = Math.max(0, cooldownRem - dt);
      if (leadStrength > 0 && phase !== 'burst' && phase !== 'windup') {
        const decay = CONFIG.camera.dashLeadDecayMs / 1000;
        leadStrength = Math.max(0, leadStrength - dt / Math.max(1e-3, decay));
      }
    },
    interrupt() {
      phase = 'idle';
      phaseElapsed = 0;
      burstElapsed = 0;
      lastBurstSeg = 0;
    },
    reset() {
      phase = 'idle';
      phaseElapsed = 0;
      burstElapsed = 0;
      cooldownRem = 0;
      dirX = 0;
      dirZ = 0;
      ghostTimer = 0;
      ghostsSpawned = 0;
      leadStrength = 0;
      lastBurstSeg = 0;
    },
  };
}
