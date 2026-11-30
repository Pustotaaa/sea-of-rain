import { expect, test } from 'vitest';
import { itemKey } from '../src/core.ts';
import { arrangeQuickSlots, quickSlotFor, quickStock, type QuickSlot } from '../src/quick-access.ts';

test('the quick panel starts with six empty slots', () => {
  const { slots } = arrangeQuickSlots();
  expect(slots).toEqual([null, null, null, null, null, null]);
  expect(quickSlotFor(slots, 'wood', 1)).toBe(0);
});

test('a full panel accepts more of the same item but needs a free slot for a different item', () => {
  const stock = { 'helm:1': 2, 'wood:1': 3, 'stone:1': 1, 'armor:1': 1, 'torch:1': 1, 'stairs:1': 2 };
  const { slots } = arrangeQuickSlots(stock);
  expect(quickSlotFor(slots, 'wood', 1)).toBe(0);
  expect(quickSlotFor(slots, 'wood', 2)).toBe(-1);
  expect(quickSlotFor(slots, 'turret', 1)).toBe(-1);
  const afterPlacement = [...slots];
  afterPlacement[3] = null;
  expect(quickSlotFor(afterPlacement, 'turret', 1)).toBe(3);
});

test('old stock keeps preferred positions and returns any excess for the save migration', () => {
  const old = { 'helm:1': 2, 'wood:1': 3, 'stone:1': 1, 'armor:1': 1, 'torch:1': 1, 'stairs:1': 2, 'sail:1': 2 };
  const previous: QuickSlot[] = [null, { type: 'helm', size: 1, count: 60 }];
  const { slots, overflow } = arrangeQuickSlots(old, previous);
  expect(slots[1]).toEqual({ type: 'helm', size: 1, count: 2 });
  expect(quickStock(slots)[itemKey('helm')]).toBe(2);
  expect(Object.keys(overflow)).toHaveLength(1);
  expect({ ...quickStock(slots), ...overflow }).toEqual(old);
});
