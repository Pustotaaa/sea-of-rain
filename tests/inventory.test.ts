import { test, expect } from 'vitest';
import { emptyInventory, itemKey, SPECS } from '../src/core.ts';
import { inventorySlots } from '../src/inventory.ts';

test('consuming the last item empties its cell without moving neighboring stacks', () => {
  const blocks = { ...emptyInventory(), [itemKey('wood')]: 1, [itemKey('sail')]: 7, [itemKey('helm')]: 1 };
  const initial = inventorySlots(blocks);
  expect(initial).toHaveLength(40);
  expect(initial.filter(Boolean)).toHaveLength(3);

  const updated = inventorySlots({ ...blocks, [itemKey('wood')]: 0, [itemKey('helm')]: 0 }, initial);
  expect(updated[0]).toBeNull();
  expect(updated[1]).toMatchObject({ type: 'sail', count: 7 });
  expect(updated[2]).toBeNull();
  expect(updated.filter(Boolean)).toHaveLength(1);
});

test('all supported block sizes fit in the grid', () => {
  const blocks = emptyInventory();
  let expected = 0;
  for (const type of Object.keys(SPECS) as (keyof typeof SPECS)[]) {
    blocks[itemKey(type)] = 1;
    expected++;
    if (SPECS[type].scalable) {
      blocks[itemKey(type, 2)] = blocks[itemKey(type, 4)] = 1;
      expected += 2;
    }
  }
  expect(inventorySlots(blocks).filter(Boolean)).toHaveLength(expected);
});
