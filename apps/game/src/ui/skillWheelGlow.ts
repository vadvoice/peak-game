/**
 * three.js layer for the skill wheel's particles: sparks as additive GL points on their own overlay canvas.
 * The 2D wheel (rim, labels, constellations, rings) draws on its canvas underneath; this layer only shows sparks.
 * Positions are CSS px in an orthographic camera with y down, so they line up with the 2D overlay.
 * Nothing is allocated per frame: the buffers are sized to the pool and rewritten in place.
 */

import * as THREE from 'three';
import type { SparkPool } from './skillWheelMath';

export type WheelGlow = {
  /** Draw the pool's alive sparks. Pass alive=0 to hide the layer. */
  render: (pool: SparkPool, color: THREE.ColorRepresentation) => void;
  resize: (vw: number, vh: number, dpr: number) => void;
  show: (on: boolean) => void;
  dispose: () => void;
};

export function createWheelGlow(parent: HTMLElement, max: number): WheelGlow {
  const canvas = document.createElement('canvas');
  canvas.id = 'skill-wheel-glow';
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
    zIndex: '13',
    display: 'none',
  });
  parent.appendChild(canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, premultipliedAlpha: false });
  renderer.setClearColor(0x000000, 0);
  // Orthographic in CSS px, y down: top = 0, bottom = vh. Updated on resize.
  const camera = new THREE.OrthographicCamera(0, 1, 0, 1, -1, 1);

  /** Packed (x, y) and fade from the pool; the GL position buffer is 3-stride (z = 0). */
  const packed = new Float32Array(max * 2);
  const fade = new Float32Array(max);
  const pos = new Float32Array(max * 3);
  const col = new Float32Array(max * 3);
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3);
  const colAttr = new THREE.BufferAttribute(col, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  geo.setDrawRange(0, 0);
  // Additive: a spark's colour is multiplied by its fade, so it glows and then vanishes.
  const mat = new THREE.PointsMaterial({
    size: 5,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(points);

  const base = new THREE.Color();
  let vw = 1;
  let vh = 1;

  const resize = (w: number, h: number, dpr: number): void => {
    vw = w;
    vh = h;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.left = 0;
    camera.right = w;
    camera.top = 0;
    camera.bottom = h;
    camera.updateProjectionMatrix();
  };

  const show = (on: boolean): void => {
    canvas.style.display = on ? 'block' : 'none';
  };

  const render = (pool: SparkPool, color: THREE.ColorRepresentation): void => {
    const n = pool.write(packed, fade);
    base.set(color);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = packed[i * 2];
      pos[i * 3 + 1] = packed[i * 2 + 1];
      pos[i * 3 + 2] = 0;
      col[i * 3] = base.r * fade[i];
      col[i * 3 + 1] = base.g * fade[i];
      col[i * 3 + 2] = base.b * fade[i];
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    geo.setDrawRange(0, n);
    renderer.render(scene, camera);
  };

  resize(vw, vh, 1);

  return {
    render,
    resize,
    show,
    dispose() {
      geo.dispose();
      mat.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
