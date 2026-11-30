import { itemKey, SPECS, type BlockSize, type BlockType, type Inventory } from './core.ts';

export const INVENTORY_SLOTS = 5 * 8;
export type InventoryStack = { key: string; type: BlockType; size: BlockSize; count: number };

export function inventorySlots(blocks: Inventory, previous: (InventoryStack | null)[] = []) {
  const stacks = new Map<string, InventoryStack>();
  for (const type of Object.keys(SPECS) as BlockType[]) {
    const sizes: BlockSize[] = SPECS[type].scalable ? [1, 2, 4] : [1];
    for (const size of sizes) {
      const key = itemKey(type, size), count = blocks[key] ?? 0;
      if (count > 0) stacks.set(key, { key, type, size, count });
    }
  }
  let lastOccupied = previous.length - 1;
  while (lastOccupied >= 0 && !stacks.has(previous[lastOccupied]?.key ?? '')) lastOccupied--;
  const capacity = Math.ceil(Math.max(INVENTORY_SLOTS, stacks.size, lastOccupied + 1) / INVENTORY_SLOTS) * INVENTORY_SLOTS;
  const slots = Array.from({ length: capacity }, (_, index) => {
    const key = previous[index]?.key;
    const stack = key ? stacks.get(key) ?? null : null;
    if (stack) stacks.delete(stack.key);
    return stack;
  });
  for (let index = 0; index < slots.length && stacks.size; index++) {
    if (slots[index]) continue;
    const next = stacks.values().next().value!;
    slots[index] = next;
    stacks.delete(next.key);
  }
  return slots;
}
