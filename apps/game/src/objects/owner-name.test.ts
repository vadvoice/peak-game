// Body names carry their owner (`citadel › Block_07`), so the dev label can read the level from the owner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { seatBodyName } from '../world/seatSolid';

test('a part under a tagged root is named owner › part', () => {
  const root = new THREE.Group();
  root.userData.objectId = 'citadel';
  const group = new THREE.Group();
  const block = new THREE.Mesh();
  block.name = 'Block_07';
  group.add(block);
  root.add(group);
  assert.equal(seatBodyName(block), 'citadel › Block_07');
});

test('the tagged root itself reads as its owner id, not owner › owner', () => {
  const root = new THREE.Group();
  root.name = 'lumbermill';
  root.userData.objectId = 'lumbermill';
  assert.equal(seatBodyName(root), 'lumbermill');
});

test('an untagged part keeps its own name, and an unnamed one reads prop', () => {
  const named = new THREE.Mesh();
  named.name = 'loose';
  assert.equal(seatBodyName(named), 'loose');
  assert.equal(seatBodyName(new THREE.Mesh()), 'prop');
});

test('a generic glTF scene name adds no part: the body reads as its owner', () => {
  const root = new THREE.Group();
  root.userData.objectId = 'table';
  const scene = new THREE.Group();
  scene.name = 'Scene';
  root.add(scene);
  assert.equal(seatBodyName(scene), 'table');
});
