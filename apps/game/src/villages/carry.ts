// The goods a villager carries: a shipped prop cloned onto the right hand socket (handslotr). Engine glue only; the
// rules are in carryRules.ts. Held position is a first guess: host playtest pending.
import type * as THREE from 'three';
import { loadGltf, placeProp } from '../assets/loadGltf';
import type { CarryKind } from './carryRules';

export type { CarryKind } from './carryRules';

const SOURCE: Record<CarryKind, { url: string; heightM: number }> = {
  sack: { url: '/models/props/sack.gltf', heightM: 0.5 },
  bucket: { url: '/models/props/Bucket_Wooden_1.gltf', heightM: 0.4 },
};
const HAND_SOCKET = 'handslotr';

export type CarryTemplates = Record<CarryKind, THREE.Object3D>;

export async function loadCarryTemplates(): Promise<CarryTemplates> {
  const [sack, bucket] = await Promise.all([loadGltf(SOURCE.sack.url), loadGltf(SOURCE.bucket.url)]);
  return { sack: sack.scene, bucket: bucket.scene };
}

/** A villager's hand state: what it holds now and the object on its socket. */
export type Carrier = {
  visual: THREE.Object3D;
  carried: CarryKind | null;
  carriedObj: THREE.Object3D | null;
};

/** Puts `kind` in the hand (or empty hands for null). A no-op when it already holds that. */
export function setCarried(c: Carrier, kind: CarryKind | null, templates: CarryTemplates): void {
  if (c.carried === kind) return;
  c.carriedObj?.removeFromParent();
  c.carriedObj = null;
  c.carried = kind;
  if (!kind) return;
  const socket = c.visual.getObjectByName(HAND_SOCKET);
  if (!socket) return;
  const inst = templates[kind].clone(true);
  placeProp(inst, { targetHeight: SOURCE[kind].heightM });
  socket.add(inst);
  c.carriedObj = inst;
}
