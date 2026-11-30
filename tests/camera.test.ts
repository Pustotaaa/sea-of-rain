import { expect, test } from 'vitest';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ShipCamera, SoulCamera, setSoulAimRay, withinSoulReach } from '../src/camera.ts';

test('helm camera can orbit a moving ship while the heading stays fixed', () => {
  const camera = new THREE.PerspectiveCamera(), ship = new THREE.Vector3(), heading = 0;
  const rig = new ShipCamera(camera, () => 0);
  rig.update(ship, heading, 2);
  const initial = camera.position.clone();
  expect(initial.distanceTo(new THREE.Vector3(0, 1.6, 0))).toBeCloseTo(12.5);
  rig.rotate(Math.PI / .0024, 0);
  ship.set(17, 0, 20);
  rig.update(ship, heading, 2);
  expect(camera.position.clone().sub(ship).x).toBeCloseTo(-initial.x);
  expect(camera.position.clone().sub(ship).z).toBeCloseTo(-initial.z);
  expect(camera.getWorldDirection(new THREE.Vector3()).dot(ship.clone().add(new THREE.Vector3(0, 1.6, 0)).sub(camera.position).normalize())).toBeCloseTo(1);
});

test('third-person camera follows behind a visible soul without covering the reticle', () => {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, .065, 450), soul = new THREE.Vector3(10, 3, 20);
  const rig = new SoulCamera(camera, () => [], () => -10); rig.update(soul, 0, -.2, .016);
  assert.ok(camera.position.z > soul.z + 4); assert.ok(camera.position.x > soul.x);
  const screen = soul.clone().project(camera); assert.ok(screen.x < -.01 && screen.x > -.9); assert.ok(Math.abs(screen.y) < .9);
  for (let i = 0; i < 60; i++) rig.update(soul, Math.PI / 2, -.2, 1 / 60);
  assert.ok(camera.position.x > soul.x + 4, 'the orbit must follow a changed look direction');
});
test('camera boom retracts before a wall and extends again when clear', () => {
  const wall = new THREE.Mesh(new THREE.BoxGeometry(6, 6, .3), new THREE.MeshBasicMaterial()); wall.position.set(0, 3, 2.5);
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, .065, 450), soul = new THREE.Vector3(0, 3, 0); let obstacles = [wall];
  const rig = new SoulCamera(camera, () => obstacles, () => -10); rig.update(soul, 0, 0, .016);
  assert.ok(camera.position.z > .3 && camera.position.z < 2.35, 'the camera must stay on the player side of the wall');
  obstacles = []; for (let i = 0; i < 60; i++) rig.update(soul, 0, 0, 1 / 60);
  assert.ok(camera.position.z > 5);
});
test('looking upward keeps the third-person camera above terrain', () => {
  const camera = new THREE.PerspectiveCamera(), rig = new SoulCamera(camera, () => [], () => 4);
  rig.update(new THREE.Vector3(0, 6, 0), 0, 1.3, .016); assert.ok(camera.position.y >= 4.35);
});
test('reticle reaches nearby work from behind the soul but rejects distant interactions', () => {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, .065, 450), soul = new THREE.Vector3(0, 3, 0), rig = new SoulCamera(camera, () => [], () => -10);
  rig.update(soul, 0, 0, .016);
  const target = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()); target.position.set(0, 3, -5); target.updateWorldMatrix(true, true);
  const ray = new THREE.Raycaster(); setSoulAimRay(ray, camera, soul);
  const hits = ray.intersectObject(target); assert.ok(hits.length > 0, 'camera distance must not shorten action reach');
  assert.ok(hits[0].distance > 8); assert.ok(withinSoulReach(hits[0].point, soul));
  assert.equal(withinSoulReach(new THREE.Vector3(0, 3, -9), soul), false);
});
