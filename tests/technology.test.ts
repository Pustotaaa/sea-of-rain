import { test, beforeAll } from 'vitest';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import 'fake-indexeddb/auto';
import { ShipGrid } from '../src/ship-grid.ts';
import { starterBlocks, SPECS, SYNERGY_RULES, type Block } from '../src/core.ts';
import { greedyMesh } from '../src/greedy-mesh.ts';
import { generateIsland, islandTransfers } from '../src/island-generator.ts';
import { ShipPhysics, initializePhysics } from '../src/physics.ts';
import { storeWorld, loadWorld, deleteWorld } from '../src/storage.ts';
import type { Island } from '../src/world.ts';

beforeAll(async () => { await initializePhysics(); });
const block = (id: number, x: number, y: number, z: number, type: Block['type'] = 'wood'): Block => ({ id, x, y, z, type, size: 1, dir: 0, hp: SPECS[type].hp, cooldown: 0 });
test('grid maps all cells and detaches a tower after its supporting bridge is destroyed', () => {
  const root = block(1, 0, 0, 0), bridge = block(2, 1, 0, 0), island = block(3, 2, 0, 0), tower = block(4, 2, 1, 0, 'turret');
  const grid = new ShipGrid(); grid.rebuild([root, bridge, island, tower]); assert.equal(grid.detached().length, 0);
  grid.rebuild([root, island, tower]); assert.deepEqual(grid.detached().map(b => b.id).sort(), [3, 4]);
  assert.equal(grid.cells.get('2,1,0'), tower);
});
test('large modules count as one neighbor and JSON synergy limits are respected', () => {
  const tower = block(1, 0, 1, 0, 'turret'), grid = new ShipGrid();
  grid.rebuild([tower, block(2, 1, 1, 0, 'amplifier'), block(3, -1, 1, 0, 'amplifier'), block(4, 0, 1, 1, 'amplifier'), block(5, 0, 1, -1, 'furnace')]);
  const rule = SYNERGY_RULES.find(r => r.effect === 'fireRate')!; assert.equal(grid.bonuses.get(1)!.fireRate, rule.amount * rule.stackLimit); assert.equal(grid.bonuses.get(1)!.fire, false);
  const large = { ...block(10, 1, 1, 0, 'amplifier'), size: 2 as const }; grid.rebuild([tower, large]); assert.equal(grid.bonuses.get(1)!.fireRate, rule.amount);
});
test('greedy meshing reduces a solid voxel box to six correctly wound faces', () => {
  const mesh = greedyMesh((x, y, z) => x >= 0 && x < 4 && y >= 0 && y < 3 && z >= 0 && z < 5 ? 1 : 0, [0, 0, 0], [4, 3, 5]);
  assert.equal(mesh.indices.length, 36); assert.equal(mesh.positions.length / 3, 24);
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const points = [0, 1, 2].map(k => new THREE.Vector3().fromArray(mesh.positions, mesh.indices[i + k] * 3));
    const normal = points[1].sub(points[0]).cross(points[2].sub(points[0])).normalize(), expected = new THREE.Vector3().fromArray(mesh.normals, mesh.indices[i] * 3); assert.ok(normal.dot(expected) > .999);
  }
});
test('neighboring terrain chunks do not add internal boundary faces', () => {
  const sample = (x: number, y: number, z: number) => x >= 0 && x < 4 && y >= 0 && y < 2 && z >= 0 && z < 2 ? 1 : 0;
  const a = greedyMesh(sample, [0, 0, 0], [2, 2, 2]), b = greedyMesh(sample, [2, 0, 0], [2, 2, 2]);
  assert.equal(a.indices.length + b.indices.length, 60);
});
test('worker payloads are deterministic, transferable and much smaller than isolated cubes', () => {
  const a = generateIsland(0, 0, 724), b = generateIsland(0, 0, 724);
  assert.deepEqual(a.heights, b.heights); assert.deepEqual(a.scenery, b.scenery); assert.ok(a.chunks.length <= 4);
  const triangles = a.chunks.reduce((sum, c) => sum + c.mesh.indices.length / 3, 0); assert.ok(triangles < a.voxelCount * 6);
  const transferred = structuredClone(a, { transfer: islandTransfers(a) }); assert.ok(transferred.chunks[0].mesh.positions.byteLength > 0); assert.equal(a.chunks[0].mesh.positions.byteLength, 0);
});
test('Rapier uses one body with compound colliders and recomputes center of mass on construction', () => {
  const physics = new ShipPhysics(), initial = starterBlocks(); physics.rebuild(initial);
  assert.equal(physics.colliderCount, initial.length); const previous = physics.centerOfMass.x;
  physics.rebuild([...initial, block(100, 4, 2, 0, 'armor')]); assert.ok(physics.centerOfMass.x > previous);
  const revision = physics.rebuilds, mass = physics.mass; physics.updateCargo(100); assert.ok(physics.mass > mass);
  for (let i = 0; i < 120; i++) physics.step(1 / 60, { throttle: 0, steering: 0, anchored: true }); assert.equal(physics.rebuilds, revision); physics.dispose();
});
test('physical buoyancy settles an intact ship on the water instead of falling or flying away', () => {
  const physics = new ShipPhysics(); physics.rebuild(starterBlocks());
  for (let i = 0; i < 600; i++) physics.step(1 / 60, { throttle: 0, steering: 0, anchored: true });
  const p = physics.body.translation(); assert.ok(p.y > -1 && p.y < -.1, `settled height ${p.y}`); assert.ok(Math.abs(physics.body.linvel().y) < .2); physics.dispose();
});
test('Rapier shoreline collision stops forward movement and permits reverse thrust', () => {
  const physics = new ShipPhysics(); physics.rebuild(starterBlocks());
  const positions = new Float32Array([-20, -5, -8, 20, -5, -8, 20, 5, -8, -20, 5, -8]), indices = new Uint32Array([0, 1, 2, 0, 2, 3]);
  const shore = { center: new THREE.Vector3(), chunks: [{ key: 'shore', mesh: { positions, indices } }] } as unknown as Island;
  physics.addIsland(shore); let contact = false;
  for (let i = 0; i < 600; i++) { physics.step(1 / 60, { throttle: 1, steering: 0, anchored: false }); contact ||= physics.grounded; }
  const stopped = physics.body.translation().z; assert.ok(contact); assert.ok(stopped > -6, `ship passed shoreline: ${stopped}`);
  for (let i = 0; i < 240; i++) physics.step(1 / 60, { throttle: -1, steering: 0, anchored: false });
  assert.ok(physics.body.translation().z > stopped + 1); physics.removeIsland(shore); assert.equal(physics.terrainColliderCount, 0); physics.dispose();
});
test('idb preserves ordered immutable snapshots, including existing version 2 saves', async () => {
  await deleteWorld(); const snapshot = { version: 2, resources: { wood: 10 } }; const first = storeWorld(snapshot); snapshot.resources.wood = 99; await first;
  assert.equal((await loadWorld<typeof snapshot>())!.resources.wood, 10);
  await Promise.all([storeWorld({ version: 2, counter: 1 }), storeWorld({ version: 2, counter: 2 })]); assert.equal((await loadWorld<{ counter: number }>())!.counter, 2); await deleteWorld(); assert.equal(await loadWorld(), undefined);
});

test('a starter run and its reset leave the existing sandbox save intact', async () => {
  await storeWorld({ boat: 'existing' });
  await storeWorld({ boat: 'starter' }, 'starter');
  assert.deepEqual(await loadWorld(), { boat: 'existing' });
  assert.deepEqual(await loadWorld('starter'), { boat: 'starter' });
  await deleteWorld('starter');
  assert.equal(await loadWorld('starter'), undefined);
  assert.deepEqual(await loadWorld(), { boat: 'existing' });
  await deleteWorld();
});

test('a second sail increases actual forward speed and the turn angle', () => {
  const starter = starterBlocks();
  const measure = (blocks: Block[]) => {
    const physics = new ShipPhysics();
    try {
      physics.rebuild(blocks);
      for (let frame = 0; frame < 180; frame++) physics.step(1 / 60, { throttle: 1, steering: 0, anchored: false });
      const speed = physics.speed;
      for (let frame = 0; frame < 75; frame++) physics.step(1 / 60, { throttle: 1, steering: 1, anchored: false });
      return { speed, yaw: physics.yaw };
    } finally {
      physics.dispose();
    }
  };
  const one = measure(starter), two = measure([...starter, block(100, 0, 1, 2, 'sail')]);
  assert.ok(two.speed > one.speed);
  assert.ok(Math.abs(two.yaw) > Math.abs(one.yaw));
});
