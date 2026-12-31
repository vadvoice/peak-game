/** Live perf readout for the destruction lab pad. */

export type LabStatsSample = {
  drawCalls: number;
  triangles: number;
  activeDebris: number;
  debrisCapacity: number;
  /** Landed pieces drawn without a body. */
  rubble: number;
  /** Total rigid bodies in the Rapier world. */
  rigidBodies: number;
  /** Total colliders in the Rapier world. */
  colliders: number;
  /** Awake dynamic rigid bodies. */
  awakeBodies: number;
  /**
   * requestAnimationFrame interval (ms). p50/p95 and the 16.7 ms budget
   * use this series (vsync jitter expected).
   */
  frameMs: number;
  /** JS work inside the frame callback (ms). */
  cpuMs: number;
  frameMsP50: number;
  frameMsP95: number;
};

const HISTORY = 120;

export type LabStatsHud = {
  root: HTMLElement;
  pushFrameMs: (ms: number) => void;
  set: (
    sample: Omit<LabStatsSample, 'frameMsP50' | 'frameMsP95'> & {
      frameMs: number;
      cpuMs: number;
    },
  ) => void;
  dispose: () => void;
};

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[i]!;
}

export function createLabStatsHud(app: HTMLElement): LabStatsHud {
  const root = document.createElement('div');
  root.className = 'lab-chrome lab-stats';
  root.style.top = 'auto';
  root.style.bottom = '12px';
  root.style.left = '14px';
  root.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  root.style.fontSize = '12px';
  root.style.whiteSpace = 'pre';
  app.appendChild(root);

  const frames: number[] = [];
  // vsync hides headroom in `frame`; cpu p95 does not.
  const cpu: number[] = [];

  const pushFrameMs = (ms: number): void => {
    frames.push(ms);
    if (frames.length > HISTORY) frames.shift();
  };

  const set: LabStatsHud['set'] = (sample) => {
    pushFrameMs(sample.frameMs);
    cpu.push(sample.cpuMs);
    if (cpu.length > HISTORY) cpu.shift();
    const cpuP95 = percentile(cpu.slice().sort((a, b) => a - b), 0.95);
    const sorted = frames.slice().sort((a, b) => a - b);
    const p50 = percentile(sorted, 0.5);
    const p95 = percentile(sorted, 0.95);
    root.textContent =
      `draw ${sample.drawCalls}  tri ${sample.triangles}\n` +
      `debris ${sample.activeDebris}/${sample.debrisCapacity}  rubble ${sample.rubble}\n` +
      `rb ${sample.rigidBodies}  col ${sample.colliders}  awake ${sample.awakeBodies}\n` +
      `frame ${sample.frameMs.toFixed(1)} ms  p50 ${p50.toFixed(1)}  p95 ${p95.toFixed(1)}\n` +
      `cpu ${sample.cpuMs.toFixed(1)} ms  p95 ${cpuP95.toFixed(1)}`;
  };

  const dispose = (): void => {
    root.remove();
  };

  return { root, pushFrameMs, set, dispose };
}

/** Awake dynamic rigid bodies (the stats readout). */
export function countAwakeDynamicBodies(world: {
  forEachRigidBody: (
    f: (body: { isDynamic(): boolean; isEnabled(): boolean; isSleeping(): boolean }) => void,
  ) => void;
}): number {
  let n = 0;
  world.forEachRigidBody((b) => {
    if (b.isDynamic() && b.isEnabled() && !b.isSleeping()) n += 1;
  });
  return n;
}
