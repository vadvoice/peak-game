import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';
import {
  chunkAabb,
  parseGridChunkId,
  type ProxyRing,
} from './chunkCoordinator';
import type { HeightSampler } from './types';

export type DistanceMass = {
  update(dt: number): void;
  dispose(): void;
};

/** Local instance budgets — keep far proxies cheap (few draw calls). */
const NEAR_RIDGE_COUNT = 28;
/** Extra near ridges hugging the strip min-Z edge (past fort / sky wash). */
const MIN_Z_RIDGE_COUNT = 10;
const FAR_RIDGE_COUNT = 20;
const TREE_CARD_COUNT = 96;
/** Extra tree cards stacked on the min-Z near ring behind the end-cap wall. */
const MIN_Z_TREE_CARD_COUNT = 28;
const NEAR_PAD_M = 14;
const FAR_RING_SCALE = 1.35;

const _dummy = new THREE.Object3D();
const _fogColor = new THREE.Color();

/** Deterministic LCG for stable layout across reloads. */
function makeRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Hemisphere hill — low radial/height segments for silhouette only. */
function createHillGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 7, 4, 0, Math.PI * 2, 0, Math.PI * 0.5);
  geo.translate(0, 0, 0);
  return geo;
}

/** Crossed double-sided card (cheap distant tree mass). */
function createTreeCardGeometry(): THREE.BufferGeometry {
  const w = 0.55;
  const h = 1.2;
  const positions = new Float32Array([
    // plane A (facing +Z)
    -w, 0, 0, w, 0, 0, w, h, 0, -w, 0, 0, w, h, 0, -w, h, 0,
    // plane B (facing +X)
    0, 0, -w, 0, 0, w, 0, h, w, 0, 0, -w, 0, h, w, 0, h, -w,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Point on expanded strip AABB perimeter (u in [0,1) walks the loop).
 * Keeps near silhouettes tight to the play edge so the strip never cliffs into void.
 */
function pointOnExpandedAabb(
  u: number,
  halfW: number,
  halfL: number,
  centerZ: number,
  pad: number,
): { x: number; z: number } {
  const rw = halfW + pad;
  const rl = halfL + pad;
  const peri = 2 * (2 * rw + 2 * rl);
  let d = ((u % 1) + 1) % 1 * peri;
  // Top (+Z)
  if (d < 2 * rw) return { x: -rw + d, z: centerZ + rl };
  d -= 2 * rw;
  // Right (+X)
  if (d < 2 * rl) return { x: rw, z: centerZ + rl - d };
  d -= 2 * rl;
  // Bottom (−Z)
  if (d < 2 * rw) return { x: rw - d, z: centerZ - rl };
  d -= 2 * rw;
  // Left (−X)
  return { x: -rw, z: centerZ - rl + d };
}

/** Ellipse around strip center; radius scaled so points sit past proxyStartM. */
function pointOnFarEllipse(
  angle: number,
  halfW: number,
  halfL: number,
  centerZ: number,
  proxyStartM: number,
  jitter: number,
): { x: number; z: number } {
  const rx = Math.max(halfW + NEAR_PAD_M * 2, proxyStartM * 0.55) * FAR_RING_SCALE;
  const rz = Math.max(halfL + NEAR_PAD_M * 2, proxyStartM * 0.85) * FAR_RING_SCALE;
  const x = Math.cos(angle) * rx * (1 + jitter);
  const z = centerZ + Math.sin(angle) * rz * (1 + jitter);
  const dist = Math.hypot(x, z - centerZ);
  if (dist < proxyStartM) {
    const s = proxyStartM / Math.max(dist, 1e-3);
    return { x: x * s, z: centerZ + (z - centerZ) * s };
  }
  return { x, z };
}

function tintTowardFog(base: number, fogHex: number, t: number): THREE.Color {
  // Fog pull only — extra amber made far masses one ochre smear.
  return new THREE.Color(base).lerp(_fogColor.set(fogHex), t);
}

/**
 * Far hill/tree proxies outside the physics play ring.
 * Visual only — must not add Rapier colliders.
 * Optional `proxyRing` (stream F) seeds extra ridges at proxy-chunk centers.
 */
export function createDistanceMass(
  scene: THREE.Scene,
  sampler: HeightSampler,
  proxyRing?: ProxyRing,
): DistanceMass {
  const { enabled, proxyStartM } = CONFIG.distanceMass;
  if (!enabled) {
    return {
      update(_dt: number): void {},
      dispose(): void {},
    };
  }

  const { stripWidthM, stripLengthM, stripCenterZ } = CONFIG.landform;
  const fogHex = CONFIG.atmosphere.fogColor;
  const halfW = stripWidthM / 2;
  const halfL = stripLengthM / 2;
  const rand = makeRand(0xc15a);

  const root = new THREE.Group();
  root.name = 'distanceMass';
  root.userData.skipCameraCollision = true;

  const hillGeo = createHillGeometry();
  const ridgeMat = new THREE.MeshStandardMaterial({
    color: tintTowardFog(0x7a7468, fogHex, 0.4),
    roughness: 1,
    metalness: 0,
    flatShading: true,
    fog: true,
  });
  // +proxy ring (≤16 Chebyshev-d=2 cells) so F seeds never overflow the pool.
  const proxyBudget = proxyRing?.chunkIds.length ?? 0;
  const ridgeTotal =
    NEAR_RIDGE_COUNT + MIN_Z_RIDGE_COUNT + FAR_RIDGE_COUNT + proxyBudget;
  const ridges = new THREE.InstancedMesh(hillGeo, ridgeMat, ridgeTotal);
  ridges.castShadow = false;
  ridges.receiveShadow = false;
  ridges.frustumCulled = true;
  ridges.userData.skipCameraCollision = true;

  const treeGeo = createTreeCardGeometry();
  const treeMat = new THREE.MeshStandardMaterial({
    color: tintTowardFog(0x4a5a32, fogHex, 0.35),
    roughness: 1,
    metalness: 0,
    flatShading: true,
    side: THREE.DoubleSide,
    fog: true,
  });
  const treeTotal = TREE_CARD_COUNT + MIN_Z_TREE_CARD_COUNT;
  const trees = new THREE.InstancedMesh(treeGeo, treeMat, treeTotal);
  trees.castShadow = false;
  trees.receiveShadow = false;
  trees.frustumCulled = true;
  trees.userData.skipCameraCollision = true;

  let ridgeIdx = 0;
  const placeRidge = (
    x: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    yaw: number,
  ): void => {
    if (ridgeIdx >= ridgeTotal) return;
    const y = sampler.sampleHeight(x, z);
    _dummy.position.set(x, y, z);
    _dummy.rotation.set(0, yaw, 0);
    _dummy.scale.set(sx, sy, sz);
    _dummy.updateMatrix();
    ridges.setMatrixAt(ridgeIdx++, _dummy.matrix);
  };

  // Near chain — hug expanded strip AABB so the play edge never reads as a cliff.
  for (let i = 0; i < NEAR_RIDGE_COUNT; i++) {
    const u = (i + 0.15 * rand()) / NEAR_RIDGE_COUNT;
    const { x, z } = pointOnExpandedAabb(u, halfW, halfL, stripCenterZ, NEAR_PAD_M);
    const dist = Math.hypot(x, z - stripCenterZ);
    // Prefer past proxyStartM; if AABB pad is inside, push radially outward.
    let px = x;
    let pz = z;
    if (dist < proxyStartM) {
      const s = proxyStartM / Math.max(dist, 1e-3);
      px *= s;
      pz = stripCenterZ + (z - stripCenterZ) * s;
    }
    const sx = 9 + rand() * 14;
    const sy = 4.5 + rand() * 7;
    const sz = 7 + rand() * 11;
    placeRidge(px, pz, sx, sy, sz, rand() * Math.PI * 2);
  }

  // Min-Z end-cap ridges — denser hill mass behind fort so sky wash has a soft backstop.
  const minZEdge = stripCenterZ - halfL - NEAR_PAD_M;
  for (let i = 0; i < MIN_Z_RIDGE_COUNT; i++) {
    const t = (i + 0.2 * rand()) / MIN_Z_RIDGE_COUNT;
    let x = -halfW - NEAR_PAD_M * 0.5 + t * (stripWidthM + NEAR_PAD_M);
    let z = minZEdge - 4 - rand() * 12;
    const dist = Math.hypot(x, z - stripCenterZ);
    if (dist < proxyStartM) {
      const s = proxyStartM / Math.max(dist, 1e-3);
      x *= s;
      z = stripCenterZ + (z - stripCenterZ) * s;
    }
    const sx = 11 + rand() * 16;
    const sy = 6 + rand() * 9;
    const sz = 9 + rand() * 14;
    placeRidge(x, z, sx, sy, sz, rand() * Math.PI * 2);
  }

  // Far mass — elliptical ring past proxyStartM for layered silhouettes.
  for (let i = 0; i < FAR_RIDGE_COUNT; i++) {
    const angle = (i / FAR_RIDGE_COUNT) * Math.PI * 2 + rand() * 0.08;
    const { x, z } = pointOnFarEllipse(
      angle,
      halfW,
      halfL,
      stripCenterZ,
      proxyStartM,
      (rand() - 0.5) * 0.12,
    );
    const sx = 14 + rand() * 22;
    const sy = 7 + rand() * 12;
    const sz = 11 + rand() * 18;
    placeRidge(x, z, sx, sy, sz, rand() * Math.PI * 2);
  }

  // F proxy-ring chunk centers — cheap far mass tied to coordinator API (V0 static).
  if (proxyRing) {
    for (const id of proxyRing.chunkIds) {
      const coord = parseGridChunkId(id);
      if (!coord) continue;
      const aabb = chunkAabb(coord);
      const cx = (aabb.minX + aabb.maxX) * 0.5;
      const cz = (aabb.minZ + aabb.maxZ) * 0.5;
      // Skip cells that overlap the authored play strip AABB.
      if (Math.abs(cx) <= halfW && Math.abs(cz - stripCenterZ) <= halfL) {
        continue;
      }
      const sx = 16 + rand() * 20;
      const sy = 8 + rand() * 10;
      const sz = 12 + rand() * 16;
      placeRidge(cx, cz, sx, sy, sz, rand() * Math.PI * 2);
    }
  }
  ridges.count = ridgeIdx;
  ridges.instanceMatrix.needsUpdate = true;

  // Tree cards clustered on both rings, facing strip center (static billboard cards).
  let treeIdx = 0;
  const placeTreeCard = (x0: number, z0: number, near: boolean): void => {
    if (treeIdx >= treeTotal) return;
    let x = x0;
    let z = z0;
    const dist = Math.hypot(x, z - stripCenterZ);
    if (near && dist < proxyStartM * 0.92) {
      const s = (proxyStartM * 0.92) / Math.max(dist, 1e-3);
      x *= s;
      z = stripCenterZ + (z - stripCenterZ) * s;
    }
    const ground = sampler.sampleHeight(x, z);
    const scale = near ? 3.2 + rand() * 4.5 : 5 + rand() * 7;
    // Face strip center (+Z → look at center) so cards read from the play strip.
    const yaw = Math.atan2(-x, stripCenterZ - z);
    _dummy.position.set(x, ground, z);
    _dummy.rotation.set(0, yaw, 0);
    _dummy.scale.set(scale, scale * (0.85 + rand() * 0.4), scale);
    _dummy.updateMatrix();
    trees.setMatrixAt(treeIdx++, _dummy.matrix);
  };

  for (let i = 0; i < TREE_CARD_COUNT; i++) {
    const near = i < TREE_CARD_COUNT * 0.55;
    if (near) {
      const u = (i + rand()) / (TREE_CARD_COUNT * 0.55);
      const p = pointOnExpandedAabb(
        u,
        halfW,
        halfL,
        stripCenterZ,
        NEAR_PAD_M + 4 + rand() * 10,
      );
      placeTreeCard(p.x, p.z, true);
    } else {
      const angle = (i / TREE_CARD_COUNT) * Math.PI * 2 + rand() * 0.2;
      const p = pointOnFarEllipse(
        angle,
        halfW,
        halfL,
        stripCenterZ,
        proxyStartM,
        (rand() - 0.35) * 0.18,
      );
      placeTreeCard(p.x, p.z, false);
    }
  }

  // Dense min-Z tree-card belt behind the real end-cap forest wall.
  for (let i = 0; i < MIN_Z_TREE_CARD_COUNT; i++) {
    const t = (i + rand()) / MIN_Z_TREE_CARD_COUNT;
    let x = -halfW - 6 + t * (stripWidthM + 12) + (rand() - 0.5) * 4;
    let z = minZEdge - 2 - rand() * 18;
    const dist = Math.hypot(x, z - stripCenterZ);
    if (dist < proxyStartM * 0.88) {
      const s = (proxyStartM * 0.88) / Math.max(dist, 1e-3);
      x *= s;
      z = stripCenterZ + (z - stripCenterZ) * s;
    }
    placeTreeCard(x, z, true);
  }
  trees.count = treeIdx;
  trees.instanceMatrix.needsUpdate = true;

  root.add(ridges);
  root.add(trees);
  scene.add(root);

  return {
    update(_dt: number): void {
      // World-fixed outside the strip; no soft-follow until a MainCharacter XZ hook exists.
    },
    dispose(): void {
      scene.remove(root);
      hillGeo.dispose();
      treeGeo.dispose();
      ridgeMat.dispose();
      treeMat.dispose();
      ridges.dispose();
      trees.dispose();
    },
  };
}
