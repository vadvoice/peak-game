// Castle palisade (docs/architecture/settlement-build-rules.md, Castle siting): a round ring of fence runs on the
// castle's flat top, with one gate on the bridge bearing. The ring sits outside the castle walls and inside the
// flat-top edge, so every run stands on level ground. Pure math: the lab only reads the runs and the gate.
import { CONFIG } from '@peak/game-config';
import type { LabPoint } from '../lab';

/** Bridge bearing: the +z side of the castle (radians from +x, counter-clockwise toward +z). */
export const PALISADE_BRIDGE_BEARING = Math.PI / 2;

/** A fence run: centre, heading (its long axis along local z), and stretch to close the ring. */
export type PalisadeRun = LabPoint & { stretch: number };

/**
 * The palisade ring for a castle at `centre`: runs around the whole circle, with a gap of `gateWidthM` centred
 * on the bridge bearing. The gate sits in that gap, facing along the ring. Run count is the nearest whole number
 * that fits the arc; each run is stretched to fill its share of it.
 */
export function palisadeRing(centre: LabPoint): { runs: PalisadeRun[]; gate: LabPoint } {
  const p = CONFIG.castleSite.palisade;
  const R = p.radiusM;
  // Angles, not arcs: run ends meet on the chord, so the spacing is the chord of one run length.
  const gateAngle = 2 * Math.asin(Math.min(1, p.gateWidthM / (2 * R)));
  const runAngle = 2 * Math.asin(Math.min(1, p.runLengthM / (2 * R)));
  const count = Math.max(1, Math.round((2 * Math.PI - gateAngle) / runAngle));
  const step = (2 * Math.PI - gateAngle) / count;
  const chord = 2 * R * Math.sin(step / 2);
  const stretch = chord / p.runLengthM;

  /** Centre and tangent heading at angle `phi` from the bridge bearing (counter-clockwise). */
  const at = (phi: number): LabPoint => {
    const theta = PALISADE_BRIDGE_BEARING + phi;
    // Tangent of the circle at theta is (-sin, cos); rotY = atan2(dx, dz).
    return {
      x: centre.x + R * Math.cos(theta),
      z: centre.z + R * Math.sin(theta),
      rotY: Math.atan2(-Math.sin(theta), Math.cos(theta)),
    };
  };

  const runs: PalisadeRun[] = [];
  for (let j = 0; j < count; j++) {
    const pos = at(gateAngle / 2 + (j + 0.5) * step);
    runs.push({ x: pos.x, z: pos.z, rotY: pos.rotY, stretch });
  }
  const gateAt = at(0);
  return { runs, gate: { x: gateAt.x, z: gateAt.z, rotY: gateAt.rotY } };
}
