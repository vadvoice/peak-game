import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

/** One flying coin: arcs from a start point to a moving target, then calls onArrive once. */
export type CoinFx = {
  /** Launch `count` coins from (x, y, z); each calls `onArrive` when it reaches `target()`. */
  burst: (x: number, y: number, z: number, count: number, target: () => THREE.Vector3Like, onArrive: () => void) => void;
  update: (dt: number) => void;
};

type Coin = {
  mesh: THREE.Mesh;
  live: boolean;
  t: number;
  dur: number;
  from: THREE.Vector3;
  target: (() => THREE.Vector3Like) | null;
  onArrive: (() => void) | null;
  delay: number;
};

const POOL = 16;
const ARC_M = 0.9;

/** Pooled matte gold coins for chest payouts and hire payments. No per-coin allocation after boot. */
export function createCoinFx(scene: THREE.Scene): CoinFx {
  const geo = new THREE.CylinderGeometry(0.07, 0.07, 0.02, 10);
  geo.rotateX(Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ color: 0xd9a632, roughness: 0.7, metalness: 0.3 });
  const coins: Coin[] = [];
  for (let i = 0; i < POOL; i++) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.castShadow = false;
    scene.add(mesh);
    coins.push({ mesh, live: false, t: 0, dur: 1, from: new THREE.Vector3(), target: null, onArrive: null, delay: 0 });
  }
  const reduced = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const flyDur = CONFIG.economy.coinCollectSec;
  const pending: Coin[] = [];

  const burst: CoinFx['burst'] = (x, y, z, count, target, onArrive) => {
    for (let i = 0; i < count; i++) {
      const c = coins.find((k) => !k.live);
      // Pool full: credit now so no coin is lost.
      if (!c) {
        onArrive();
        continue;
      }
      c.live = true;
      c.t = 0;
      c.delay = i * 0.12;
      c.dur = flyDur;
      c.from.set(x + (Math.random() - 0.5) * 0.3, y, z + (Math.random() - 0.5) * 0.3);
      c.target = target;
      c.onArrive = onArrive;
      c.mesh.position.copy(c.from);
      c.mesh.visible = true;
      pending.push(c);
    }
  };

  const update = (dt: number): void => {
    for (let i = pending.length - 1; i >= 0; i--) {
      const c = pending[i]!;
      c.t += dt;
      if (c.t < c.delay) continue;
      const u = Math.min(1, (c.t - c.delay) / Math.max(1e-3, c.dur));
      const to = c.target!();
      const e = u * u;
      c.mesh.position.set(
        c.from.x + (to.x - c.from.x) * e,
        c.from.y + (to.y - c.from.y) * e + Math.sin(Math.PI * u) * ARC_M,
        c.from.z + (to.z - c.from.z) * e,
      );
      c.mesh.rotation.y += dt * 12;
      if (u >= 1) {
        c.live = false;
        c.mesh.visible = false;
        pending.splice(i, 1);
        c.onArrive?.();
        c.onArrive = null;
        c.target = null;
      }
    }
  };

  if (reduced) {
    // Reduced motion: no flight; the caller's onArrive still runs once per coin.
    return {
      burst: (_x, _y, _z, count, _t, onArrive) => {
        for (let i = 0; i < count; i++) onArrive();
      },
      update: () => {},
    };
  }
  return { burst, update };
}
