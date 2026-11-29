import { expect, test } from 'vitest';
import * as THREE from 'three';
import { sampleDaylight, snapShadowCenter } from '../src/lighting.ts';
import { greedyMesh } from '../src/greedy-mesh.ts';
import { shoreDistances } from '../src/water.ts';
import { LocalLighting } from '../src/local-lighting.ts';
import { equipment } from '../src/equipment.ts';
import { OceanWorld } from '../src/world.ts';

test('the day curve loops smoothly and reserves bloom for night', () => {
  const noon = sampleDaylight((.25 - .23) * 1200);
  const dusk = sampleDaylight((.5 - .23) * 1200);
  const midnight = sampleDaylight((.75 - .23) * 1200);
  expect(noon.sunIntensity).toBeGreaterThan(dusk.sunIntensity);
  expect(noon.sunDirection.y).toBeGreaterThan(dusk.sunDirection.y);
  expect(noon.bloom).toBe(0);
  expect(dusk.bloom).toBe(0);
  expect(midnight.sunIntensity).toBeCloseTo(0);
  expect(midnight.bloom).toBeGreaterThan(.4);
  const dawn = (1 - .23) * 1200;
  const before = sampleDaylight(dawn - .001), after = sampleDaylight(dawn + .001);
  expect(before.sunIntensity).toBeCloseTo(after.sunIntensity);
  expect(before.sunDirection.distanceTo(after.sunDirection)).toBeLessThan(.001);
});

test('the shadow frustum moves in full light-space texels', () => {
  const direction = new THREE.Vector3(.4, .8, -.38).normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(direction).normalize();
  const texel = 50 / 2048;
  const subpixel = snapShadowCenter(right.clone().multiplyScalar(texel * .25), direction);
  const pixel = snapShadowCenter(right.clone().multiplyScalar(texel * .75), direction);
  expect(subpixel.length()).toBeLessThan(1e-10);
  expect(pixel.dot(right)).toBeCloseTo(texel, 9);
});

test('a voxel corner gets darker next to a raised neighboring cell', () => {
  const solo = greedyMesh((x, y, z) => Number(x === 0 && y === 0 && z === 0), [0, 0, 0], [2, 2, 2]);
  expect([...solo.ao].every(value => value === 1)).toBe(true);
  const stepped = greedyMesh((x, y, z) => Number(z === 0 && (x === 0 && y === 0 || x === 1 && y === 1)), [0, 0, 0], [2, 2, 2]);
  expect(stepped.ao).toHaveLength(stepped.positions.length / 3);
  expect(Math.min(...stepped.ao)).toBeLessThan(.99);
});

test('the shore mask follows world coastline instead of making distant water shallow', () => {
  const distances = new Float32Array(128 ** 2), pixels = new Uint8Array(distances.length);
  const origin = new THREE.Vector2(100, -200);
  shoreDistances([{ center: new THREE.Vector3(140, 0, -160), heights: new Map([['0,0', .405]]) }], origin, distances, pixels);
  const coast = 20 + 20 * 128;
  expect(pixels[coast]).toBe(0);
  expect(distances[coast + 1]).toBeCloseTo(2);
  expect(pixels[coast + 4]).toBeGreaterThan(pixels[coast + 1]);
  expect(pixels[coast + 15]).toBe(255);
});

test('torch light moves with the deck and uses a ten metre cutoff', () => {
  const scene = new THREE.Scene(), lights = new LocalLighting(scene);
  const ship = new THREE.Group(), torch = equipment('torch');
  scene.add(ship); ship.add(torch);
  const anchor = torch.getObjectByName('torch-light')!;
  ship.position.set(0, 0, 7);
  lights.update(ship.position, [anchor], [], 0);
  expect(lights.positions[0].toArray()).toEqual([0, 1.46, 7, 10]);
  expect(lights.radiance[0].length()).toBeGreaterThan(0);
  lights.update(ship.position, [], [], 0);
  expect(lights.positions[0].w).toBe(0);
  expect(lights.radiance[0].length()).toBe(0);
});

test('a depleted crystal source stops illuminating its island', async () => {
  const scene = new THREE.Scene(), world = new OceanWorld(scene);
  await world.ready;
  const crystal = world.nodes.find(node => node.kind === 'crystal')!;
  expect(world.crystalLights()).toContain(crystal.lightPosition);
  const lights = new LocalLighting(scene);
  lights.update(crystal.position, [], world.crystalLights(), 0);
  expect(lights.positions.some(position => position.w === 13)).toBe(true);
  crystal.amount = 0;
  world.record(crystal);
  expect(crystal.group.visible).toBe(false);
  expect(world.crystalLights()).not.toContain(crystal.lightPosition);
});
