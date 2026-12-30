import * as THREE from 'three';

type RubbleBatch = {
  mesh: THREE.BatchedMesh;
  geometryIds: Map<THREE.BufferGeometry, number>;
  vertices: number;
  indices: number;
  free: number[];
  /** Pieces currently drawn from this batch. */
  live: number;
};

type RubblePiece = { batch: RubbleBatch; id: number }[];

export type Rubble = {
  /** Upload a chunk's geometry at load so the first freeze costs nothing. */
  prepare: (chunk: THREE.Object3D) => void;
  /** Copy the chunk's current world pose into the batches; recycles the oldest at the cap. */
  add: (chunk: THREE.Object3D) => void;
  count: () => number;
  clear: () => void;
  /** Mission path, after the boot compile: hide batches with no live piece (they draw nothing). */
  settle: () => void;
};

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) out.push(obj);
  });
  return out;
}

/** BatchedMesh rejects geometries whose attributes differ. */
function layoutKey(geo: THREE.BufferGeometry): string {
  const attrs = Object.entries(geo.attributes)
    .map(([name, a]) => `${name}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}`)
    .sort();
  return `${geo.index ? 'indexed' : 'flat'}|${attrs.join('|')}`;
}

/** Settled debris as static draw-only instances: one BatchedMesh per material + layout. */
export function createRubble(scene: THREE.Scene, cap: number): Rubble {
  const batches = new Map<string, RubbleBatch>();
  const pieces: RubblePiece[] = [];
  let settled = false;
  const sync = (batch: RubbleBatch): void => {
    if (settled) batch.mesh.visible = batch.live > 0;
  };

  const batchFor = (mesh: THREE.Mesh): RubbleBatch => {
    const { geometry: geo, material } = mesh;
    if (Array.isArray(material)) {
      throw new Error(`rubble: multi-material mesh not supported (${mesh.name})`);
    }
    const key = `${material.uuid}|${layoutKey(geo)}`;
    const vertices = geo.attributes.position!.count;
    const indices = geo.index?.count ?? 0;
    let batch = batches.get(key);
    if (!batch) {
      const batched = new THREE.BatchedMesh(cap, vertices, indices, material);
      batched.name = 'rubble';
      batched.castShadow = true;
      batched.receiveShadow = true;
      // Drawn even while empty: that compiles its programs and uploads its textures at boot.
      batched.frustumCulled = false;
      // Without per-piece culling and sorting an unchanged batch costs no CPU.
      batched.perObjectFrustumCulled = false;
      batched.sortObjects = false;
      batched.raycast = () => {};
      scene.add(batched);
      batch = { mesh: batched, geometryIds: new Map(), vertices: 0, indices: 0, free: [], live: 0 };
      batches.set(key, batch);
    }
    if (!batch.geometryIds.has(geo)) {
      batch.vertices += vertices;
      batch.indices += indices;
      if (batch.geometryIds.size > 0) batch.mesh.setGeometrySize(batch.vertices, batch.indices);
      batch.geometryIds.set(geo, batch.mesh.addGeometry(geo));
    }
    return batch;
  };

  const prepare: Rubble['prepare'] = (chunk) => {
    const parts = new Map<RubbleBatch, number>();
    for (const mesh of meshesOf(chunk)) {
      const batch = batchFor(mesh);
      parts.set(batch, (parts.get(batch) ?? 0) + 1);
    }
    for (const [batch, n] of parts) {
      if (batch.mesh.maxInstanceCount < cap * n) batch.mesh.setInstanceCount(cap * n);
    }
  };

  const release = (piece: RubblePiece): void => {
    for (const { batch, id } of piece) {
      batch.mesh.setVisibleAt(id, false);
      batch.free.push(id);
      batch.live -= 1;
      sync(batch);
    }
  };

  return {
    prepare,
    add(chunk) {
      prepare(chunk);
      if (pieces.length >= cap) release(pieces.shift()!);
      chunk.updateWorldMatrix(true, true);
      pieces.push(
        meshesOf(chunk).map((mesh) => {
          const batch = batchFor(mesh);
          const geometryId = batch.geometryIds.get(mesh.geometry)!;
          const id = batch.free.pop() ?? batch.mesh.addInstance(geometryId);
          batch.mesh.setGeometryIdAt(id, geometryId);
          batch.mesh.setMatrixAt(id, mesh.matrixWorld);
          batch.mesh.setVisibleAt(id, true);
          batch.live += 1;
          sync(batch);
          return { batch, id };
        }),
      );
    },
    count: () => pieces.length,
    clear() {
      for (const piece of pieces) release(piece);
      pieces.length = 0;
    },
    settle() {
      settled = true;
      for (const batch of batches.values()) sync(batch);
    },
  };
}
