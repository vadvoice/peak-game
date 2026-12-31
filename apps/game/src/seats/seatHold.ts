/**
 * Hold E beside a free chair or stool to sit. Pure timing and reach: the caller reads the seat poses
 * (`seats/seats.ts`), so `check-sit` can drive this without the renderer.
 */
import type { SeatPose } from '../player/mainCharacterController';

export type SeatCandidate = { pose: SeatPose; tipY: number };

export type SeatHoldFrame = {
  /** Prompt anchor while a free seat is in reach, else null. */
  hint: { x: number; y: number; z: number } | null;
  /** Hold progress 0..1 while E is down and the seat is not yet taken. */
  progress: number | null;
  /** Set on the frame the hold completes: sit here. */
  sit: SeatPose | null;
};

export type SeatHoldTune = { holdSec: number; reachM: number };

/** One hold per press: a completed hold must see E released before it can fire again. */
export function createSeatHold() {
  let heldSec = 0;
  let spent = false;
  return {
    update(
      dt: number,
      seats: readonly SeatCandidate[],
      hero: { x: number; z: number },
      held: boolean,
      open: boolean,
      tune: SeatHoldTune,
    ): SeatHoldFrame {
      let best: SeatCandidate | null = null;
      let bestD = tune.reachM;
      if (open) {
        for (const s of seats) {
          const d = Math.hypot(s.pose.x - hero.x, s.pose.z - hero.z);
          if (d <= bestD) {
            best = s;
            bestD = d;
          }
        }
      }
      if (!best) {
        heldSec = 0;
        if (!held) spent = false;
        return { hint: null, progress: null, sit: null };
      }
      const hint = { x: best.pose.x, y: best.tipY, z: best.pose.z };
      if (!held) {
        heldSec = 0;
        spent = false;
        return { hint, progress: null, sit: null };
      }
      if (spent) return { hint, progress: null, sit: null };
      heldSec += dt;
      if (heldSec >= tune.holdSec) {
        spent = true;
        heldSec = 0;
        return { hint, progress: null, sit: best.pose };
      }
      return { hint, progress: heldSec / tune.holdSec, sit: null };
    },
  };
}
