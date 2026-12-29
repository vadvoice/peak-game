import type { ComboMoveId } from '@peak/game-config';

/**
 * Pure clip timing for the revenge spirit and the hero's swing choice. No three, no DOM, so
 * `check-revenge` can assert it. The sidecar is `public/models/revenge/spirit.json`: per clip
 * `duration`, `fps` and `contactFrame` (0-based, clip-relative; time = frame / fps).
 */

/** Walk loops: `loopM` metres per loop at the authored pace; `footFrac` [left, right] contact as a loop fraction. */
export type ClipMeta = {
  duration: number;
  fps: number;
  contactFrame?: number;
  loopM?: number;
  footFrac?: [number, number];
};
export type ClipSheet = { clips: Record<string, ClipMeta> };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Validates the sidecar at the fetch boundary; throws on a malformed sheet. */
export function parseClipSheet(raw: unknown): ClipSheet {
  const clips = (raw as { clips?: unknown } | null)?.clips;
  if (!clips || typeof clips !== 'object') throw new Error('clip sheet: missing clips');
  const out: Record<string, ClipMeta> = {};
  for (const [name, m] of Object.entries(clips as Record<string, Partial<ClipMeta>>)) {
    if (!isNum(m.duration) || m.duration <= 0 || !isNum(m.fps) || m.fps <= 0) {
      throw new Error(`clip sheet: ${name} needs duration and fps > 0`);
    }
    if (m.contactFrame !== undefined && !(isNum(m.contactFrame) && m.contactFrame >= 0)) {
      throw new Error(`clip sheet: ${name} contactFrame must be >= 0`);
    }
    if (m.loopM !== undefined && !(isNum(m.loopM) && m.loopM > 0)) {
      throw new Error(`clip sheet: ${name} loopM must be > 0`);
    }
    const ff = m.footFrac;
    if (ff !== undefined && !(Array.isArray(ff) && ff.length === 2 && ff.every((f) => isNum(f) && f >= 0 && f < 1))) {
      throw new Error(`clip sheet: ${name} footFrac must be two fractions in [0, 1)`);
    }
    out[name] = { duration: m.duration, fps: m.fps, contactFrame: m.contactFrame, loopM: m.loopM, footFrac: ff };
  }
  return { clips: out };
}

/** Clip seconds of the contact frame. */
export function contactSec(meta: ClipMeta): number {
  if (meta.contactFrame === undefined) throw new Error('clip has no contactFrame');
  return meta.contactFrame / meta.fps;
}

/**
 * Hero move progress → clip time. The move's hit start (`strikeU`) maps to the clip's contact
 * time, so the spirit's blow lands on the frame the strike fires.
 */
export function clipTime(u: number, strikeU: number, contact: number, duration: number): number {
  const k =
    u < strikeU
      ? contact * (strikeU > 0 ? u / strikeU : 1)
      : contact + (duration - contact) * ((u - strikeU) / Math.max(1e-6, 1 - strikeU));
  return Math.min(duration, Math.max(0, k));
}

/**
 * The F press's swing. `random` is injected (Math.random in play, a seeded source in checks).
 * Returns the hero move id; COMBO_MOVES maps it to the clip and the hit window.
 */
export function pickSwingMove(
  random: () => number,
  horizontalChance: number,
): Extract<ComboMoveId, 'spiritSlash' | 'spiritSlam'> {
  return random() < horizontalChance ? 'spiritSlash' : 'spiritSlam';
}
