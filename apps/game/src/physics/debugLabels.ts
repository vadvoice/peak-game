import * as THREE from 'three';
import { OBJECT_LIBRARY, type ObjectDef } from '@peak/game-config';
import type { PhysicsWorld } from './world';

/**
 * Name tags for the Shift+Backquote physics view. One tag per body (the name set in `body.userData`), nearest to the camera first.
 * Bodies with no name read `unnamed`, so gaps in naming show up on screen.
 */
const RANGE_M = 40;
const MAX_TAGS = 60;

export type PhysicsDebugLabels = {
  /** Call once a frame after the physics sync. `on` mirrors the wireframe toggle. */
  update: (camera: THREE.Camera, canvas: HTMLCanvasElement, on: boolean) => void;
};

type Candidate = { x: number; y: number; z: number; dist: number; text: string };

export function createPhysicsDebugLabels(
  parent: HTMLElement,
  physics: PhysicsWorld,
): PhysicsDebugLabels {
  const tags: HTMLDivElement[] = [];
  const camPos = new THREE.Vector3();
  const ndc = new THREE.Vector3();
  const candidates: Candidate[] = [];
  const seenBodies = new Set<number>();

  const tagAt = (i: number): HTMLDivElement => {
    let el = tags[i];
    if (!el) {
      el = document.createElement('div');
      el.className = 'physics-debug-label';
      el.setAttribute('aria-hidden', 'true');
      el.hidden = true;
      parent.appendChild(el);
      tags.push(el);
    }
    return el;
  };
  const hideFrom = (from: number): void => {
    for (let i = from; i < tags.length; i++) tags[i].hidden = true;
  };

  return {
    update(camera, canvas, on) {
      if (!on) {
        hideFrom(0);
        return;
      }
      camera.updateMatrixWorld();
      camPos.setFromMatrixPosition(camera.matrixWorld);
      candidates.length = 0;
      seenBodies.clear();
      physics.world.colliders.forEach((c) => {
        const body = c.parent();
        if (body) {
          if (seenBodies.has(body.handle)) return;
          seenBodies.add(body.handle);
        }
        const t = c.translation();
        const dist = Math.hypot(t.x - camPos.x, t.y - camPos.y, t.z - camPos.z);
        if (dist > RANGE_M) return;
        const name = (body?.userData as { name?: string } | undefined)?.name ?? 'unnamed';
        const shape = physics.rapier.ShapeType[c.shapeType()].toLowerCase();
        // A body named `owner › part` (or a bare library id) shows the owner's Atomic Design level (ADR-007).
        const owner = name.split(' › ')[0]!;
        const def = (OBJECT_LIBRARY as Record<string, ObjectDef | undefined>)[owner];
        const label = def ? `${name} · ${def.level}` : name;
        candidates.push({ x: t.x, y: t.y, z: t.z, dist, text: `${label} · ${shape}` });
      });
      candidates.sort((a, b) => a.dist - b.dist);

      const rect = canvas.getBoundingClientRect();
      let shown = 0;
      for (const cand of candidates) {
        if (shown >= MAX_TAGS) break;
        ndc.set(cand.x, cand.y, cand.z).project(camera);
        if (ndc.z > 1 || ndc.z < -1 || Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) continue;
        const el = tagAt(shown);
        el.textContent = cand.text;
        el.style.left = `${rect.left + ((ndc.x + 1) / 2) * rect.width}px`;
        el.style.top = `${rect.top + ((1 - ndc.y) / 2) * rect.height}px`;
        el.hidden = false;
        shown++;
      }
      hideFrom(shown);
    },
  };
}
