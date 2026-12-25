import type * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import type { Ally } from '../units/ally';
import { createHelpFeedback, type HelpFeedback } from './helpFeedback';
import {
  completeRituals,
  createHelpBoard,
  offerAnswers,
  pruneBoard,
  startRitual,
  tolokaBoonActive,
  tolokaDamageMult,
  type HelpBoard,
  type HelpRequest,
  type Responder,
} from './helpRequests';
import { createHelpVisuals, type HelpVisuals } from './helpVisuals';

/**
 * Glue for help requests: owns the board, drives visuals and feedback, and reads
 * the squad each frame. Pure rules stay in helpRequests.ts.
 */
export type HelpControllerDeps = {
  app: HTMLElement;
  scene: THREE.Scene;
  /** Hero ground position. */
  hero: () => { x: number; z: number };
  /** Current squad; the first `swornCount` by index are sworn brothers. */
  allies: () => readonly Ally[];
  /** Hero raises their arms for the kindling ritual. Returns false if the hero cannot gesture now. */
  gesture: () => boolean;
};

export type HelpController = {
  /** Start kindling a beacon at the hero. Returns false if a ritual is already running. */
  startBeacon: (now: number) => boolean;
  /** Call once per frame. */
  tick: (now: number, dt: number) => void;
  /** Squad damage multiplier from toloka boons (1 when none is running). */
  damageMult: (now: number) => number;
  dispose: () => void;
};

export function createHelpController(deps: HelpControllerDeps): HelpController {
  const board: HelpBoard = createHelpBoard();
  const visuals: HelpVisuals = createHelpVisuals(deps.scene);
  const feedback: HelpFeedback = createHelpFeedback(deps.app);
  /** Reused every frame; grown only when the squad grows. */
  const responders: Responder[] = [];
  /** Per request: responder indices already announced, and whether the boon was announced. */
  const announced = new WeakMap<HelpRequest, Set<number>>();
  const boonAnnounced = new WeakSet<HelpRequest>();

  function syncResponders(): void {
    const allies = deps.allies();
    const sworn = CONFIG.help.answer.swornCount;
    while (responders.length < allies.length) responders.push({ id: '', x: 0, z: 0, sworn: false });
    responders.length = allies.length;
    for (let i = 0; i < allies.length; i++) {
      const t = allies[i]!.body.translation();
      const r = responders[i]!;
      r.id = String(i);
      r.x = t.x;
      r.z = t.z;
      r.sworn = i < sworn;
    }
  }

  return {
    startBeacon(now) {
      const h = deps.hero();
      const ritual = startRitual(board, h.x, h.z, now);
      if (!ritual) return false;
      deps.gesture();
      visuals.showRitual(ritual);
      feedback.kindling();
      return true;
    },

    tick(now, dt) {
      for (const req of completeRituals(board, now)) {
        visuals.showRequest(req);
        feedback.raised(req.kind);
      }
      for (const req of board.requests) {
        if (now >= req.expiresAt) feedback.expired(req.kind);
      }
      pruneBoard(board, now);

      syncResponders();
      offerAnswers(board, responders, now);

      const allies = deps.allies();
      for (const req of board.requests) {
        let seen = announced.get(req);
        if (!seen) {
          seen = new Set();
          announced.set(req, seen);
        }
        for (const [id, t] of req.answers) {
          const index = Number(id);
          if (t > now || seen.has(index)) continue;
          seen.add(index);
          const ally = allies[index];
          if (ally) visuals.markAnswer(req, id, ally.mesh);
          feedback.answered(req.kind, seen.size);
        }
        if (!boonAnnounced.has(req) && tolokaBoonActive(req, now)) {
          boonAnnounced.add(req);
          feedback.tolokaStarted();
        }
      }

      visuals.update(now, dt);
    },

    damageMult(now) {
      let mult = 1;
      for (const req of board.requests) mult = Math.max(mult, tolokaDamageMult(req, now));
      return mult;
    },

    dispose() {
      visuals.dispose();
      feedback.dispose();
    },
  };
}
