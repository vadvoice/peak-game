import * as THREE from 'three';
import { CONFIG } from '@peak/game-config';

export type ChipKind = 'wood' | 'stone' | 'leaf';

export type ChipField = {
  emit(
    kind: ChipKind,
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    count: number,
  ): void;
  update(dt: number): void;
  clear(): void;
  activeCount(): number;
};

type Chip = {
  kind: ChipKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  tumble: number;
  spin: number;
  size: number;
  age: number;
  bounced: boolean;
  resting: boolean;
};

/** Metres and m/s. Geometry fits a unit box; `sizeM` z is the tumbling length. */
const KINDS = {
  wood: {
    color: 0xa8672f,
    sizeM: [0.035, 0.025, 0.24],
    push: 4,
    spread: 2.2,
    lift: 4.5,
    spin: 16,
    gravity: 1,
    drag: 0.4,
    bounce: 0.35,
    flutter: 0,
  },
  stone: {
    color: 0x857b6d,
    sizeM: [0.11, 0.08, 0.11],
    push: 3,
    spread: 1.8,
    lift: 3.2,
    spin: 10,
    gravity: 1,
    drag: 0.1,
    bounce: 0.25,
    flutter: 0,
  },
  leaf: {
    color: 0xc8662a,
    sizeM: [0.09, 0.02, 0.14],
    push: 2.5,
    spread: 2.5,
    lift: 2.5,
    spin: 5,
    gravity: 0.25,
    drag: 3,
    bounce: 0.1,
    flutter: 0.9,
  },
} as const;

const FLUTTER_RATE = 8;
const SETTLE_RATE = 20;
/** Last share of the life spent shrinking away. */
const SHRINK = 0.3;

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _scale = new THREE.Vector3();
const _mat = new THREE.Matrix4();

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Cosmetic break splinters: no physics bodies, one instanced draw per kind. */
export function createChipField(scene: THREE.Scene): ChipField {
  const { capacity, lifeSec } = CONFIG.destructionPilot.chips;
  const reduced = prefersReducedMotion();

  const createMesh = (kind: ChipKind, geometry: THREE.BufferGeometry) => {
    const mesh = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshLambertMaterial({
        color: KINDS[kind].color,
        flatShading: true,
        side: kind === 'leaf' ? THREE.DoubleSide : THREE.FrontSide,
      }),
      capacity,
    );
    mesh.name = `chips-${kind}`;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Instances move, so the cached bounding sphere would cull them wrongly.
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    mesh.userData.skipCameraCollision = true;
    mesh.count = 0;
    scene.add(mesh);
    return mesh;
  };
  const meshes = {
    wood: createMesh('wood', new THREE.BoxGeometry(1, 1, 1)),
    stone: createMesh('stone', new THREE.CylinderGeometry(0.35, 0.5, 1, 5)),
    leaf: createMesh(
      'leaf',
      new THREE.CircleGeometry(0.5, 4).rotateX(-Math.PI / 2),
    ),
  };

  // Every chip lives equally long, so a ring always expires and recycles the oldest.
  const chips: Chip[] = Array.from({ length: capacity }, () => ({
    kind: 'wood',
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    tumble: 0,
    spin: 0,
    size: 1,
    age: 0,
    bounced: false,
    resting: false,
  }));
  let oldest = 0;
  let live = 0;

  const step = (c: Chip, dt: number): void => {
    const k = KINDS[c.kind];
    if (c.resting) {
      const flat = Math.round(c.tumble / Math.PI) * Math.PI;
      c.tumble += (flat - c.tumble) * (1 - Math.exp(-SETTLE_RATE * dt));
    } else {
      const keep = Math.exp(-k.drag * dt);
      c.vx *= keep;
      c.vy = c.vy * keep + CONFIG.physics.gravity * k.gravity * dt;
      c.vz *= keep;
      // Leaves sway across their heading; yaw differs per chip, so they desync.
      const sway = k.flutter * Math.sin(c.age * FLUTTER_RATE + c.yaw);
      c.x += (c.vx + Math.cos(c.yaw) * sway) * dt;
      c.y += c.vy * dt;
      c.z += (c.vz - Math.sin(c.yaw) * sway) * dt;
      c.tumble += c.spin * dt;
    }

    const size = c.size * Math.min(1, (1 - c.age / lifeSec) / SHRINK);
    _scale.fromArray(k.sizeM).multiplyScalar(size);
    // shortcut: flat ground at y = 0, sample the heightfield before strip use
    const floor =
      (Math.abs(Math.cos(c.tumble)) * _scale.y +
        Math.abs(Math.sin(c.tumble)) * _scale.z) /
      2;
    if (c.resting) {
      c.y = floor;
    } else if (c.y <= floor) {
      c.y = floor;
      if (c.vy < 0) {
        c.resting = c.bounced;
        c.bounced = true;
        c.vx *= 0.5;
        c.vy *= -k.bounce;
        c.vz *= 0.5;
        c.spin *= 0.5;
      }
    }

    const mesh = meshes[c.kind];
    _quat.setFromEuler(_euler.set(c.tumble, c.yaw, 0));
    _mat.compose(_pos.set(c.x, c.y, c.z), _quat, _scale);
    mesh.setMatrixAt(mesh.count++, _mat);
    mesh.instanceMatrix.needsUpdate = true;
  };

  const resetCounts = (): void => {
    meshes.wood.count = 0;
    meshes.stone.count = 0;
    meshes.leaf.count = 0;
  };

  return {
    emit(kind, x, y, z, dirX, dirZ, count) {
      if (reduced) return;
      const k = KINDS[kind];
      const len = Math.hypot(dirX, dirZ) || 1;
      for (let i = 0; i < count; i += 1) {
        const c = chips[(oldest + live) % capacity]!;
        if (live < capacity) live += 1;
        else oldest = (oldest + 1) % capacity;
        const push = (k.push * (0.4 + Math.random() * 0.9)) / len;
        const angle = Math.random() * Math.PI * 2;
        const spread = k.spread * Math.random();
        c.kind = kind;
        c.x = x + (Math.random() - 0.5) * 0.3;
        c.y = y + (Math.random() - 0.5) * 0.3;
        c.z = z + (Math.random() - 0.5) * 0.3;
        c.vx = dirX * push + Math.cos(angle) * spread;
        c.vy = k.lift * (0.3 + Math.random() * 0.9);
        c.vz = dirZ * push + Math.sin(angle) * spread;
        // Local z faces the travel, so a positive tumble rolls forward.
        c.yaw = Math.atan2(c.vx, c.vz) + (Math.random() - 0.5);
        c.tumble = Math.random() * Math.PI * 2;
        c.spin = k.spin * (0.5 + Math.random());
        c.size = 0.6 + Math.random() * 0.8;
        c.age = 0;
        c.bounced = false;
        c.resting = false;
      }
    },
    update(dt) {
      resetCounts();
      for (let i = 0; i < live; i += 1) {
        chips[(oldest + i) % capacity]!.age += dt;
      }
      while (live > 0 && chips[oldest]!.age >= lifeSec) {
        oldest = (oldest + 1) % capacity;
        live -= 1;
      }
      for (let i = 0; i < live; i += 1) {
        step(chips[(oldest + i) % capacity]!, dt);
      }
    },
    clear() {
      live = 0;
      resetCounts();
    },
    activeCount: () => live,
  };
}
