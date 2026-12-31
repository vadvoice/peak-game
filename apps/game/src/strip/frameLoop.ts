import * as THREE from 'three';
import type { StripRuntime } from './boot';
import { countAwakeDynamicBodies } from '../lab/destruction/statsHud';

/** Strip frame loop: the frame timer, the ordered frame systems, then the stats readout. */
export function startFrameLoop(rt: StripRuntime): void {
  const { frame, frameSystems, renderer, debris, physics, statsHud } = rt;
  const timer = new THREE.Timer();
  timer.connect(document);
  let lastFrameMs = performance.now();
  renderer.setAnimationLoop(() => {
    frame.hornPressed = false;
    const cpuStart = performance.now();
    const frameIntervalMs = cpuStart - lastFrameMs;
    lastFrameMs = cpuStart;
    timer.update();
    const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);
    for (const system of frameSystems) system.update(dt);
    const info = renderer.info.render;
    statsHud.set({
      drawCalls: info.calls,
      triangles: info.triangles,
      activeDebris: debris.activeCount(),
      debrisCapacity: debris.capacity(),
      rubble: debris.rubbleCount(),
      rigidBodies: physics.world.bodies.len(),
      colliders: physics.world.colliders.len(),
      awakeBodies: countAwakeDynamicBodies(physics.world),
      frameMs: frameIntervalMs,
      cpuMs: performance.now() - cpuStart,
    });
    renderer.info.reset();
  });
}
