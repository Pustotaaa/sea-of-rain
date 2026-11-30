import { itemKey, retiredModules, SPECS, type BlockSize, type BlockType, type Inventory } from './core.ts';

export const QUICK_SLOTS = 6;
export const QUICK_ACCESS_FULL = 'Все ячейки быстрого доступа заняты';
type Item = { type: BlockType; size: BlockSize };
export type QuickStack = Item & { count: number };
export type QuickSlot = QuickStack | null;

export function quickStock(slots: readonly QuickSlot[]): Inventory {
  const stock: Inventory = {};
  for (const slot of slots) if (slot) stock[itemKey(slot.type, slot.size)] = slot.count;
  return stock;
}

export function quickSlotFor(slots: readonly QuickSlot[], type: BlockType, size: BlockSize) {
  const existing = slots.findIndex(slot => slot?.type === type && slot.size === size);
  return existing >= 0 ? existing : slots.indexOf(null);
}

export function arrangeQuickSlots(stock: Inventory = {}, previous: readonly (Item | null)[] = []) {
  const remaining = new Map<string, QuickStack>();
  for (const type of Object.keys(SPECS) as BlockType[]) {
    if (retiredModules.has(type)) continue;
    const sizes: BlockSize[] = SPECS[type].scalable ? [1, 2, 4] : [1];
    for (const size of sizes) {
      const key = itemKey(type, size), count = stock[key];
      if (Number.isSafeInteger(count) && count > 0) remaining.set(key, { type, size, count });
    }
  }
  const slots: QuickSlot[] = Array.from({ length: QUICK_SLOTS }, (_, index) => {
    const old = previous[index];
    if (!old) return null;
    const key = itemKey(old.type, old.size), stack = remaining.get(key);
    remaining.delete(key);
    return stack ?? null;
  });
  for (const old of previous.slice(QUICK_SLOTS)) {
    if (!old) continue;
    const key = itemKey(old.type, old.size), stack = remaining.get(key);
    const index = slots.indexOf(null);
    if (index < 0) break;
    if (stack) { slots[index] = stack; remaining.delete(key); }
  }
  for (const [key, stack] of remaining) {
    const index = slots.indexOf(null);
    if (index < 0) break;
    slots[index] = stack;
    remaining.delete(key);
  }
  const overflow: Inventory = {};
  for (const [key, stack] of remaining) overflow[key] = stack.count;
  return { slots, overflow };
}
