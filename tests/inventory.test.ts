import { test, expect } from 'vitest';
import { emptyInventory, emptyResources, itemKey, SPECS } from '../src/core.ts';
import { inventorySlots } from '../src/inventory.ts';

test('consuming the last item empties its cell without moving neighboring stacks', () => {
  const resources = { ...emptyResources(), log: 3, metal: 7 };
  const blocks = { ...emptyInventory(), [itemKey('wood')]: 1 };
  const initial = inventorySlots(resources, blocks);
  expect(initial).toHaveLength(40);
  expect(initial.filter(Boolean)).toHaveLength(3);

  const updated = inventorySlots({ ...resources, log: 0 }, { ...blocks, [itemKey('wood')]: 0 }, initial);
  expect(updated[0]).toBeNull();
  expect(updated[1]).toMatchObject({ resource: 'metal', count: 7 });
  expect(updated[2]).toBeNull();
  expect(updated.filter(Boolean)).toHaveLength(1);
});

test('all obtainable block sizes and resources fit in the grid', () => {
  const resources = emptyResources();
  const blocks = emptyInventory();
  for (const resource of Object.keys(resources) as (keyof typeof resources)[]) resources[resource] = 1;
  let expected = Object.keys(resources).length;
  for (const type of Object.keys(SPECS) as (keyof typeof SPECS)[]) {
    blocks[itemKey(type)] = 1;
    expected++;
    if (SPECS[type].scalable) {
      blocks[itemKey(type, 2)] = blocks[itemKey(type, 4)] = 1;
      expected += 2;
    }
  }
  expect(inventorySlots(resources, blocks).filter(Boolean)).toHaveLength(expected);
});
