import { test } from 'vitest';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { starterBlocks, placementError, adjacent, shipStats, horizontalLocalToWorld, hashCell, SPECS, type Block } from '../src/core.ts';
import { rollChestLoot } from '../src/island-generator.ts';
import { Anglerfish } from '../src/anglerfish.ts';
import { OceanWorld } from '../src/world.ts';
import { Combat } from '../src/combat.ts';

test('the starter uses only unit blocks on two levels and keeps its equipment', () => {
  const blocks = starterBlocks();
  assert.ok(blocks.every(block => block.size === 1));
  assert.deepEqual([...new Set(blocks.map(block => block.y))], [0, 1]);
  assert.deepEqual(blocks.filter(b => b.type !== 'wood').map(b => b.type).sort(), ['helm', 'sail', 'torch', 'torch', 'turret', 'turret']);
  assert.equal(new Set(blocks.map(b => `${b.x},${b.y},${b.z}`)).size, blocks.length);
});
test('large construction respects footprint, adjacency and grid limits', () => {
  const blocks = starterBlocks();
  assert.equal(placementError(blocks, { x: -1, y: 0, z: -7, size: 2 }), '');
  assert.equal(placementError(blocks, { x: -2, y: 0, z: -9, size: 4 }), '');
  assert.match(placementError(blocks, { x: 3, y: 0, z: -4, size: 4 }), /пределами/);
  assert.match(placementError(blocks, { x: 0, y: 0, z: 0, size: 2 }), /есть блок/);
  assert.match(placementError(blocks, { x: 3, y: 4, z: 4, size: 1 }), /связь/);
  assert.ok(!adjacent({ x: 0, y: 0, z: 0, size: 1 }, { x: 1, y: 0, z: 1, size: 1 }), 'diagonals do not grant support');
  assert.ok(adjacent({ x: 0, y: 0, z: 0, size: 4 }, { x: 4, y: 0, z: 2, size: 1 }), 'large blocks connect along all faces');
});
test('chest rolls three times and uses the 70 percent building cutoff for each item', () => {
  const values = [.699, 0, .7, 0, .01, .999];
  assert.deepEqual(rollChestLoot(() => values.shift()!), ['wood', 'sail', 'stairs']);
  assert.equal(values.length, 0);
});
test('propulsion, weight, buoyancy and rotated movement affect the same ship', () => {
  const initial = starterBlocks(), base = shipStats(initial);
  assert.ok(Math.abs(base.topSpeed - .8 * 5.5 / Math.sqrt(base.mass / 65)) < 1e-6);
  const sail: Block = { id: 100, x: 0, y: 1, z: 4, size: 1, type: 'sail', hp: SPECS.sail.hp, cooldown: 0, dir: 0 };
  const faster = shipStats([...initial, sail]);
  assert.ok(faster.topSpeed > base.topSpeed);
  assert.ok(faster.turnRate > base.turnRate);
  const armor: Block = { ...sail, type: 'armor', size: 4 };
  assert.ok(shipStats([...initial, armor]).draft > base.draft);
  assert.ok(shipStats(initial.filter(b => b.type !== 'sail')).topSpeed === 0);
  assert.ok(shipStats([...initial, { ...sail, type: 'float' }]).buoyancy > base.buoyancy);
  const world = horizontalLocalToWorld(0, -5, Math.PI / 2, 100, 200); assert.ok(Math.abs(world.x - 95) < .001); assert.ok(Math.abs(world.z - 200) < .001);
});
test('island streaming retains looted chests and deterministic terrain after unloading', async () => {
  const scene = new THREE.Scene(), world = new OceanWorld(scene, 724), ship = new THREE.Vector3(), soul = new THREE.Vector3();
  await world.ready; for (let i = 0; i < 12; i++) { world.stream(ship, soul); await world.whenIdle(); }
  assert.equal(world.islands.size, 9);
  const home = world.islands.get('0,0')!, initialHeights = [...home.heights], chest = home.chest!;
  assert.equal(world.openChest(chest), true);
  chest.tick(1);
  assert.equal(world.collectChest(chest, 0), true);
  ship.set(512, 0, 512); soul.copy(ship); for (let i = 0; i < 12; i++) { world.stream(ship, soul); await world.whenIdle(); }
  assert.equal(world.islands.has('0,0'), false);
  ship.set(0, 0, 0); soul.copy(ship); for (let i = 0; i < 12; i++) { world.stream(ship, soul); await world.whenIdle(); }
  const returned = world.islands.get('0,0')!; assert.deepEqual([...returned.heights], initialHeights);
  assert.equal(returned.chest?.canCollect(0), false);
  assert.equal(returned.chest?.canCollect(1), true);
  assert.equal(hashCell(-3, 5), hashCell(-3, 5)); assert.notEqual(hashCell(-3, 5), hashCell(5, -3));
  assert.ok(world.groundAt(22, -27) > 0); assert.equal(world.groundAt(0, 0), -10);
});
test('marine skeleton waves and autonomous towers run without UI commands', () => {
  const scene = new THREE.Scene(), ship = new THREE.Group(); scene.add(ship); const blocks = starterBlocks();
  const combat = new Combat(scene, ship, () => blocks, () => {}, () => {}, () => {});
  const oldRandom = Math.random; let seed = 42; Math.random = () => { seed = Math.imul(seed, 1664525) + 1013904223 | 0; return (seed >>> 0) / 4294967296; };
  try { combat.rebuildSupport(); const camera = new THREE.PerspectiveCamera(); combat.tick(.1, 110, camera);
    assert.ok(combat.enemies.length > 0 && combat.enemies.every(enemy => enemy.group.getObjectByName('skiff') && enemy.oars.length === 2));
    assert.ok(Math.abs(combat.enemies.find(enemy => enemy.kind === 'captain')!.speed - 1.14) < 1e-8);
    assert.ok(combat.enemies.filter(enemy => enemy.kind !== 'captain').every(enemy => enemy.speed >= 1.44 && enemy.speed < 1.92));
    for (let i = 1; i < 800; i++) combat.tick(.1, 110 + i * .1, camera); assert.equal(combat.wave, 1); assert.ok(combat.kills > 0, 'towers should kill approaching enemies automatically'); assert.ok(combat.enemies.length <= 40); } finally { Math.random = oldRandom; }
});

test('a chest saves each of its three rewards independently', async () => {
  const world = new OceanWorld(new THREE.Scene());
  await world.ready;
  const chest = world.islands.get('0,0')?.chest;
  assert.ok(chest);
  assert.equal(chest.closed, true);
  assert.equal(chest.rewards.length, 3);
  assert.equal(world.openChest(chest), true);
  assert.equal(world.openChest(chest), false);
  chest.tick(.25);
  assert.ok(chest.rewards.every(reward => reward.group.visible && reward.group.position.y > .5));
  assert.equal(world.collectChest(chest, 0), false);
  chest.tick(1);
  assert.equal(world.collectChest(chest, 0), true);
  assert.equal(world.collectChest(chest, 0), false);

  const reloaded = new OceanWorld(new THREE.Scene(), world.seed, { ...world.chestProgress });
  await reloaded.ready;
  const pending = reloaded.islands.get('0,0')?.chest;
  assert.ok(pending);
  assert.deepEqual(pending.rewards.map(reward => reward.type), chest.rewards.map(reward => reward.type));
  assert.ok(!pending.canCollect(0) && pending.canCollect(1) && pending.canCollect(2));
  assert.equal(reloaded.collectChest(pending, 1), true);
  assert.equal(reloaded.collectChest(pending, 2), true);
  assert.deepEqual(reloaded.chestProgress['0,0'], { collected: 7 });

  const legacy = new OceanWorld(new THREE.Scene(), world.seed, { '0,0': 2 });
  await legacy.ready;
  const empty = legacy.islands.get('0,0')?.chest;
  assert.ok(empty && !empty.closed && empty.rewards.every(reward => !reward.group.visible));
});

test('an angler starts pursuing only after 30 stationary seconds and swims slowly', () => {
  const ship = new THREE.Vector3(), fish = new Anglerfish(new THREE.Scene(), () => true);
  for (let step = 0; step < 290; step++) assert.equal(fish.update(.1, ship, 0), false);
  ship.x += 1;
  for (let step = 0; step < 299; step++) assert.equal(fish.update(.1, ship, 0), false);
  assert.equal(fish.update(.1, ship, 0), true);
  const start = fish.group.position.z;
  fish.update(1, ship, 0);
  assert.ok(fish.group.position.z < start && start - fish.group.position.z < 1);
  ship.z = -100;
  fish.update(.1, ship, 0);
  assert.equal(fish.group.visible, false);
});

test('an angler winds up, accelerates and hits once before retreating', () => {
  const ship = new THREE.Vector3(), fish = new Anglerfish(new THREE.Scene(), () => true);
  fish.update(30, ship, 0);
  fish.group.position.z = 9.5;
  let hits = 0;
  const bite = (point: THREE.Vector3) => {
    if (point.z > 5.5) return false;
    hits++;
    return true;
  };
  fish.update(.05, ship, 0, bite);
  assert.equal(fish.attackPhase, 'windup');
  for (let i = 0; i < 10; i++) fish.update(.05, ship, 0, bite);
  assert.equal(hits, 0);
  for (let i = 0; i < 13; i++) fish.update(.05, ship, 0, bite);
  assert.equal(fish.attackPhase, 'charge');

  const start = fish.group.position.z;
  fish.update(.05, ship, 0, bite);
  const afterFirst = fish.group.position.z;
  fish.update(.05, ship, 0, bite);
  assert.ok(afterFirst - fish.group.position.z > start - afterFirst);
  for (let i = 0; i < 30; i++) fish.update(.05, ship, 0, bite);
  assert.equal(hits, 1);
  assert.equal(fish.attackPhase, 'recover');
});

test('a ship can move sideways out of the committed charge', () => {
  const ship = new THREE.Vector3(), fish = new Anglerfish(new THREE.Scene(), () => true);
  fish.update(30, ship, 0);
  fish.group.position.z = 9.5;
  for (let i = 0; i < 24; i++) fish.update(.05, ship, 0);
  assert.equal(fish.attackPhase, 'charge');
  ship.x = 6;
  let hits = 0;
  for (let i = 0; i < 40; i++) fish.update(.05, ship, 0, point => {
    if (Math.abs(ship.x - point.x) > 2 || Math.abs(ship.z - point.z) > 4) return false;
    hits++;
    return true;
  });
  assert.equal(hits, 0);
  assert.equal(fish.attackPhase, 'recover');
});
