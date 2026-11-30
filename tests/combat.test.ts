import { expect, test } from 'vitest';
import * as THREE from 'three';
import { Combat } from '../src/combat.ts';
import type { Block } from '../src/core.ts';

function setup(dir = 0) {
  const scene = new THREE.Scene(), ship = new THREE.Group();
  scene.add(ship);
  const turret: Block = { id: 1, type: 'turret', x: 0, y: 1, z: 0, size: 1, dir, hp: 100, cooldown: 0 };
  const blocks = [turret];
  const shots: string[] = [];
  const combat = new Combat(scene, ship, () => blocks, () => {}, () => {}, () => {}, type => shots.push(type));
  const camera = new THREE.PerspectiveCamera();
  const enemy = new THREE.Group();
  const bar = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
  enemy.add(bar);
  scene.add(enemy);
  combat.enemies.push({ group: enemy, rider: enemy, oars: [], hp: 100, maxHp: 100, speed: 0, attack: 0, burn: 0, kind: 'normal', phase: 0, bar });
  const targetAt = (degrees: number) => {
    const yaw = THREE.MathUtils.degToRad(degrees);
    enemy.position.set(-Math.sin(yaw) * 10, .1, -Math.cos(yaw) * 10);
  };
  return { combat, shots, turret, blocks, targetAt, advance: (dt: number) => combat.tick(dt, 0, camera) };
}

test('a tower rotates towards an enemy behind it and fires only after the 2.5 second half-turn', () => {
  const { combat, shots, turret, targetAt, advance } = setup();
  targetAt(180);
  for (let i = 0; i < 49; i++) advance(.05);
  expect(Math.abs(combat.weaponYaw(turret.id))).toBeCloseTo(Math.PI * .98);
  expect(shots).toHaveLength(0);
  advance(.05);
  expect(Math.abs(combat.weaponYaw(turret.id))).toBeCloseTo(Math.PI);
  expect(shots).toEqual(['turret']);
});

test('the head takes the short path across the angle boundary even during cooldown', () => {
  const { combat, shots, turret, targetAt, advance } = setup(2);
  targetAt(179);
  advance(.02);
  const yaw = combat.weaponYaw(turret.id);
  targetAt(-179);
  advance(.01);
  expect(combat.weaponYaw(turret.id) - yaw).toBeCloseTo(THREE.MathUtils.degToRad(.72));
  advance(.02);
  expect(combat.weaponYaw(turret.id) - yaw).toBeCloseTo(THREE.MathUtils.degToRad(2));
  expect(shots).toHaveLength(1);
});

test('an aligned tower waits when a hull block crosses the line of fire', () => {
  const { shots, blocks, turret, targetAt, advance } = setup();
  targetAt(0);
  blocks.push({ ...turret, id: 2, type: 'wood', z: -3 });
  advance(.05);
  expect(shots).toHaveLength(0);
  blocks.pop();
  advance(.05);
  expect(shots).toEqual(['turret']);
});
