import * as THREE from 'three';
import { COMBAT_TUNING, type GroundBurstTuning } from '@peak/game-config';
import type { CombatEvent } from '../combat/events';
import { createParticlePool } from './CombatJuice';
import { billboardInstanced, softPuffTexture } from './softSprites';

/** What the ground under a burst is made of. Filled in place per burst. */
export type DustGround = {
  /** Painted colour, linear. */
  color: THREE.Color;
  kind: 'dry' | 'grass' | 'wet';
  /** Water surface; puffs never start below it. -Infinity on land. */
  surfaceY: number;
};

export type DustPool = {
  /** Small puffs: footsteps, hops, falling debris. */
  emit: (x: number, y: number, z: number, count: 1 | 2) => void;
  burst: (ev: Omit<Extract<CombatEvent, { kind: 'groundBurst' }>, 'kind'>) => void;
  update: (dt: number) => void;
  clear: () => void;
};

const PUFF_DRAG = 6;
const BIT_DRAG = 1.5;
const BIT_GRAVITY = 9;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Every ground puff in the game: jump rings, sprint fans, skids, footsteps.
 * `sampleGround` colours them by the terrain; without it the pad is bare earth.
 */
export function createDustPool(
  scene: THREE.Scene,
  sampleGround?: (x: number, z: number, out: DustGround) => void,
): DustPool {
  const { dust: cfg, ground: bursts } = COMBAT_TUNING.juice;
  const reduced = prefersReducedMotion();
  // Soft billboard quads instead of faceted icosahedra. Size 2 matches the old unit-radius sphere.
  const puffMat = new THREE.MeshBasicMaterial({
    map: softPuffTexture(),
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  billboardInstanced(puffMat);
  const puffs = createParticlePool(
    new THREE.PlaneGeometry(2, 2),
    puffMat,
    cfg.puffPool,
    true,
  );
  const bits = createParticlePool(
    new THREE.OctahedronGeometry(1).scale(1, 0.35, 0.6),
    new THREE.MeshLambertMaterial({ flatShading: true }),
    cfg.bitPool,
    true,
  );
  scene.add(puffs.mesh, bits.mesh);

  const base = new THREE.Color(cfg.color);
  const air = new THREE.Color(cfg.airColor);
  const wet = new THREE.Color(cfg.wetPuffColor);
  const drop = new THREE.Color(cfg.dropColor);
  const leaves = cfg.leafColors.map((hex) => new THREE.Color(hex));
  const accent = new THREE.Color();
  const dustColor = new THREE.Color();
  const ground: DustGround = {
    color: new THREE.Color(),
    kind: 'dry',
    surfaceY: -Infinity,
  };

  /** Read the ground at a point into `ground` and `dustColor`. */
  const readGround = (x: number, z: number): void => {
    ground.color.copy(base);
    ground.kind = 'dry' as DustGround['kind'];
    ground.surfaceY = -Infinity;
    sampleGround?.(x, z, ground);
    if (ground.kind === 'wet') dustColor.copy(wet);
    else dustColor.copy(ground.color).lerp(base, cfg.lighten);
  };

  const spawnPuff = (
    x: number,
    y: number,
    z: number,
    angle: number,
    reachM: number,
    size: number,
    color: THREE.Color,
    lift: number,
  ): void => {
    // Drag eats the speed, so v/drag is the distance covered.
    const speed = reachM * PUFF_DRAG * (0.85 + Math.random() * 0.3);
    const p = puffs.take();
    p.x = x;
    p.y = y + 0.08;
    p.z = z;
    p.vx = Math.cos(angle) * speed;
    // A lifted burst (impact plume) throws puffs up; otherwise a low ring.
    p.vy = lift > 0 ? lift * (0.7 + Math.random() * 0.6) : 0.5 + Math.random() * 0.8;
    p.vz = Math.sin(angle) * speed;
    p.size = cfg.puffM * size * (0.7 + Math.random() * 0.6);
    p.spin = Math.random() * Math.PI;
    p.spinRate = 0;
    p.age = 0;
    p.life = cfg.puffSec * (0.8 + Math.random() * 0.4);
    p.color.copy(color).multiplyScalar(0.88 + Math.random() * 0.24);
  };

  const spawnBit = (
    x: number,
    y: number,
    z: number,
    angle: number,
    reachM: number,
  ): void => {
    const speed = reachM * (1.5 + Math.random() * 1.5);
    const p = bits.take();
    p.x = x;
    p.y = y + 0.08;
    p.z = z;
    p.vx = Math.cos(angle) * speed;
    p.vy = 2 + Math.random() * 1.5;
    p.vz = Math.sin(angle) * speed;
    p.size = cfg.bitM * (0.7 + Math.random() * 0.6);
    p.spin = Math.random() * Math.PI;
    p.spinRate = (Math.random() - 0.5) * 16;
    p.age = 0;
    p.life = cfg.bitSec * (0.8 + Math.random() * 0.4);
    p.color.copy(
      ground.kind === 'wet'
        ? drop
        : leaves[Math.floor(Math.random() * leaves.length)]!,
    );
  };

  return {
    emit(x, y, z, count) {
      if (reduced) return;
      readGround(x, z);
      const y0 = Math.max(y, ground.surfaceY);
      for (let i = 0; i < count; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        spawnPuff(x, y0, z, angle, 0.18, cfg.stepSize, dustColor, 0);
      }
    },
    burst(ev) {
      if (reduced) return;
      const g: GroundBurstTuning = bursts[ev.force];
      const power = ev.power ?? 1;
      readGround(ev.x, ev.z);
      if (g.air) dustColor.copy(air);
      const y = g.air ? ev.y : Math.max(ev.y, ground.surfaceY);
      if (g.tint !== undefined) accent.set(g.tint);
      const heading = Math.atan2(ev.dirZ ?? 0, ev.dirX ?? 1);
      const arc = THREE.MathUtils.degToRad(g.arcDeg);
      const reach = g.reachM * power;
      const count = Math.max(1, Math.round(g.puffs * power));
      for (let i = 0; i < count; i += 1) {
        // Even slots across the arc, each jittered inside its own slot.
        const u = (i + 0.3 + Math.random() * 0.4) / count - 0.5;
        const a = heading + u * arc;
        spawnPuff(
          ev.x + Math.cos(a) * 0.2,
          y,
          ev.z + Math.sin(a) * 0.2,
          a,
          reach,
          g.size * power,
          g.tint !== undefined && i % 2 === 1 ? accent : dustColor,
          g.lift ?? 0,
        );
      }
      if (g.air || ground.kind === 'dry') return;
      const chips = Math.round(g.bits * power);
      for (let i = 0; i < chips; i += 1) {
        const a = heading + (Math.random() - 0.5) * arc;
        spawnBit(ev.x, y, ev.z, a, reach);
      }
    },
    update(dt) {
      puffs.update(dt, PUFF_DRAG, 0, null);
      bits.update(dt, BIT_DRAG, BIT_GRAVITY, null);
    },
    clear() {
      puffs.clear();
      bits.clear();
    },
  };
}
