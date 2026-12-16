export type TrailPoint = { x: number; z: number };

export type Trail = {
  /** Record MainCharacter XZ when moved ≥ sampleSpacing from last sample. */
  push: (x: number, z: number) => void;
  /** Clear samples and seed with a single point (respawn / reform). */
  reset: (x: number, z: number) => void;
  /** World XZ that is `meters` behind the newest sample along the polyline. */
  pointBehind: (meters: number) => TrailPoint | null;
  /** True when at least one sample exists. */
  ready: () => boolean;
};

/**
 * Ring-buffer breadcrumb of MainCharacter XZ for choke-aware Follow.
 * Newest sample is at the write head; `pointBehind` walks toward older samples.
 */
export function createTrail(
  capacity: number,
  sampleSpacing: number,
): Trail {
  const xs = new Float64Array(capacity);
  const zs = new Float64Array(capacity);
  let count = 0;
  let head = 0; // index of newest sample when count > 0
  let lastX = 0;
  let lastZ = 0;
  let hasLast = false;

  const push = (x: number, z: number): void => {
    if (!hasLast) {
      xs[0] = x;
      zs[0] = z;
      head = 0;
      count = 1;
      lastX = x;
      lastZ = z;
      hasLast = true;
      return;
    }
    const dx = x - lastX;
    const dz = z - lastZ;
    if (dx * dx + dz * dz < sampleSpacing * sampleSpacing) return;

    if (count < capacity) {
      head = count;
      count += 1;
    } else {
      head = (head + 1) % capacity;
    }
    xs[head] = x;
    zs[head] = z;
    lastX = x;
    lastZ = z;
  };

  const reset = (x: number, z: number): void => {
    xs[0] = x;
    zs[0] = z;
    head = 0;
    count = 1;
    lastX = x;
    lastZ = z;
    hasLast = true;
  };

  const ready = (): boolean => count > 0;

  /** Index of sample `steps` older than newest (0 = newest). */
  const indexAt = (stepsBack: number): number => {
    const clamped = Math.min(Math.max(0, stepsBack), count - 1);
    return (head - clamped + capacity * 2) % capacity;
  };

  const pointBehind = (meters: number): TrailPoint | null => {
    if (count === 0) return null;
    if (meters <= 0 || count === 1) {
      return { x: xs[head]!, z: zs[head]! };
    }

    let remaining = meters;
    let iNewest = 0;
    while (iNewest < count - 1) {
      const a = indexAt(iNewest);
      const b = indexAt(iNewest + 1);
      const ax = xs[a]!;
      const az = zs[a]!;
      const bx = xs[b]!;
      const bz = zs[b]!;
      const seg = Math.hypot(ax - bx, az - bz);
      if (seg < 1e-6) {
        iNewest += 1;
        continue;
      }
      if (remaining <= seg) {
        const t = remaining / seg;
        return {
          x: ax + (bx - ax) * t,
          z: az + (bz - az) * t,
        };
      }
      remaining -= seg;
      iNewest += 1;
    }

    const oldest = indexAt(count - 1);
    return { x: xs[oldest]!, z: zs[oldest]! };
  };

  return { push, reset, pointBehind, ready };
}
