import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

/**
 * Vault afterimages: a fixed pool of translucent hero copies that freeze the body's
 * pose at spawn and fade out. The pool is cloned once at creation; spawn copies the
 * source's node transforms into a ghost (no clone, no allocation). Round-robin reuse,
 * so a fast lunge recycles the oldest ghost when the pool is full.
 *
 * Pose: every node's local transform in the source subtree is copied. The ghost root is
 * placed at `pos` with heading `yaw` (Y axis) and keeps the source root's own local tilt
 * (the vault flip). Ancestors of `source` are not read, so pass the world position and
 * heading of the source's parent frame.
 */

export type VaultGhostOpts = {
  /** Pool size. */
  count?: number;
  /** Seconds from spawn until a ghost is hidden. */
  fadeSec: number;
  /** Opacity of a freshly spawned ghost (0..1); fades linearly to 0. */
  opacity: number;
  /** Optional colour override for every ghost material; omit to keep the hero's colours. */
  tint?: THREE.ColorRepresentation;
};

export type VaultGhosts = {
  spawn: (pos: THREE.Vector3Like, yaw: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
};

type Ghost = {
  root: THREE.Object3D;
  /** Matching node list of the clone (index-aligned with the source's). */
  nodes: THREE.Object3D[];
  mats: THREE.Material[];
  skeletons: THREE.Skeleton[];
  /** Seconds since spawn; >= fadeSec means hidden. */
  age: number;
  live: boolean;
};

const NOOP: VaultGhosts = { spawn() {}, update() {}, dispose() {} };

const _up = new THREE.Vector3(0, 1, 0);
const _yaw = new THREE.Quaternion();

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function collect(root: THREE.Object3D): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  root.traverse((obj) => out.push(obj));
  return out;
}

export function createVaultGhosts(
  scene: THREE.Object3D,
  source: THREE.Object3D,
  opts: VaultGhostOpts,
): VaultGhosts {
  if (prefersReducedMotion()) return NOOP;

  const count = Math.max(1, Math.floor(opts.count ?? 4));
  const fadeSec = Math.max(1e-3, opts.fadeSec);
  const peak = opts.opacity;
  const tint = opts.tint !== undefined ? new THREE.Color(opts.tint) : null;
  const srcNodes = collect(source);

  const ghosts: Ghost[] = [];
  for (let g = 0; g < count; g += 1) {
    const root = SkeletonUtils.clone(source);
    const nodes = collect(root);
    if (nodes.length !== srcNodes.length) {
      throw new Error('vaultGhosts: SkeletonUtils clone node count differs from source');
    }
    const mats: THREE.Material[] = [];
    const skeletons: THREE.Skeleton[] = [];
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i]!;
      const srcNode = srcNodes[i]!;
      if (node instanceof THREE.SkinnedMesh) {
        node.frustumCulled = false;
        skeletons.push(node.skeleton);
      }
      if (!(node instanceof THREE.Mesh) || !(srcNode instanceof THREE.Mesh)) continue;
      node.castShadow = false;
      node.receiveShadow = false;
      const srcMat = srcNode.material;
      const list = Array.isArray(srcMat) ? srcMat : [srcMat];
      const ghostMats = list.map((m) => {
        const c = m.clone();
        c.transparent = true;
        c.depthWrite = false;
        c.opacity = 0;
        if (tint && 'color' in c && c.color instanceof THREE.Color) c.color.copy(tint);
        mats.push(c);
        return c;
      });
      node.material = Array.isArray(srcMat) ? ghostMats : ghostMats[0]!;
    }
    root.visible = false;
    scene.add(root);
    ghosts.push({ root, nodes, mats, skeletons, age: 0, live: false });
  }

  let next = 0;

  const setOpacity = (ghost: Ghost, a: number): void => {
    for (const m of ghost.mats) m.opacity = a;
  };

  return {
    spawn(pos, yaw) {
      const ghost = ghosts[next]!;
      next = (next + 1) % ghosts.length;

      // Node-by-node pose copy; index 0 is the root, placed below.
      for (let i = 1; i < ghost.nodes.length; i += 1) {
        const src = srcNodes[i]!;
        const dst = ghost.nodes[i]!;
        dst.position.copy(src.position);
        dst.quaternion.copy(src.quaternion);
        dst.scale.copy(src.scale);
      }
      const srcRoot = srcNodes[0]!;
      _yaw.setFromAxisAngle(_up, yaw);
      ghost.root.position.set(pos.x, pos.y, pos.z);
      ghost.root.quaternion.copy(_yaw).multiply(srcRoot.quaternion);
      ghost.root.scale.copy(srcRoot.scale);
      for (const s of ghost.skeletons) s.update();

      ghost.age = 0;
      ghost.live = true;
      ghost.root.visible = true;
      setOpacity(ghost, peak);
    },

    update(dt) {
      for (const ghost of ghosts) {
        if (!ghost.live) continue;
        ghost.age += dt;
        if (ghost.age >= fadeSec) {
          ghost.live = false;
          ghost.root.visible = false;
          setOpacity(ghost, 0);
          continue;
        }
        setOpacity(ghost, peak * (1 - ghost.age / fadeSec));
      }
    },

    dispose() {
      for (const ghost of ghosts) {
        scene.remove(ghost.root);
        for (const m of ghost.mats) m.dispose();
        for (const s of ghost.skeletons) s.dispose();
      }
      ghosts.length = 0;
    },
  };
}
