import { expect, test } from 'vitest';
import { starterBlocks, emptyInventory, itemKey, shipStats, type Block } from '../src/core.ts';
import { ShipGrid } from '../src/ship-grid.ts';
import { BlueprintDraft, blockRegion } from '../src/blueprint-draft.ts';

test('the two-layer starter has connected rails, a clear deck and an open stern', () => {
  const blocks = starterBlocks();
  const grid = new ShipGrid(); grid.rebuild(blocks);
  expect(grid.detached()).toEqual([]);
  expect(grid.cells.get('-3,1,2')?.type).toBe('wood');
  expect(grid.cells.get('2,1,2')?.type).toBe('wood');
  expect(grid.cells.has('1,1,3')).toBe(false);
  for (const x of [-1, 0]) {
    expect(grid.cells.get(`${x},0,5`)?.type).toBe('wood');
    expect(grid.cells.has(`${x},1,5`)).toBe(false);
  }
  expect(shipStats(blocks).mass).toBeLessThan(shipStats(blocks).buoyancy);
});

test('undo and redo restore the construction and the corresponding inventory', () => {
  const blocks = starterBlocks(), stock = { ...emptyInventory(), [itemKey('wood')]: 2 };
  const draft = new BlueprintDraft(blocks, stock, blocks.length + 1);
  const cell = { x: 0, y: 1, z: 5 };
  expect(draft.place(cell, 'wood', 1, 3)).toBe('');
  expect(draft.blocks.at(-1)).toMatchObject({ ...cell, type: 'wood', dir: 3 });
  expect(draft.inventory[itemKey('wood')]).toBe(1);
  expect(stock[itemKey('wood')]).toBe(2);
  draft.undo();
  expect(draft.blocks).toEqual(blocks);
  expect(draft.inventory).toEqual(stock);
  draft.redo();
  expect(draft.blocks).toHaveLength(blocks.length + 1);
  expect(draft.inventory[itemKey('wood')]).toBe(1);
  expect(draft.blocks).toHaveLength(blocks.length + 1);
});

test('a copied region consumes stock atomically and can attach below the waterline', () => {
  const blocks = starterBlocks();
  const draft = new BlueprintDraft(blocks, { ...emptyInventory(), [itemKey('wood')]: 1 }, blocks.length + 1);
  const keel = blocks[0];
  expect(draft.copy(blockRegion(keel, keel))).toBe(1);
  expect(draft.paste({ x: -1, y: -4, z: -3 })).toMatch(/пределами/);
  expect(draft.paste({ x: -1, y: -1, z: -5 })).toBe('');
  expect(draft.blocks.at(-1)).toMatchObject({ y: -1, size: 1 });
  expect(draft.inventory[itemKey('wood')]).toBe(0);
});

test('mirroring turns blocks toward the opposite side, then undo restores both sides', () => {
  const blocks = starterBlocks();
  const torch: Block = { id: blocks.length + 1, type: 'torch', x: -2, y: 2, z: 5, size: 1, dir: 1, hp: 65, cooldown: 0 };
  const stock = { ...emptyInventory(), [itemKey('torch')]: 1, [itemKey('sail')]: 1, [itemKey('workbench')]: 1, [itemKey('helm')]: 1, [itemKey('turret')]: 1 };
  const draft = new BlueprintDraft([...blocks, torch], stock, torch.id + 1);
  expect(draft.mirror()).toBe('');
  expect(draft.blocks.some(b => b.type === 'torch' && b.x === 1 && b.y === 2 && b.z === 5 && b.dir === 3)).toBe(true);
  expect(draft.blocks.some(b => b.type === 'helm')).toBe(true);
  draft.undo();
  expect(draft.blocks).toEqual([...blocks, torch]);
  expect(draft.inventory).toEqual(stock);
});

test('a dismantle that needs a seventh slot leaves the blueprint intact', () => {
  const blocks = starterBlocks();
  const stock = { 'wood:1': 2, 'stone:1': 1, 'armor:1': 1, 'torch:1': 1, 'sail:1': 1, 'helm:1': 1 };
  const draft = new BlueprintDraft(blocks, stock, blocks.length + 1);
  expect(draft.remove(blocks.find(block => block.type === 'turret')!)).toMatch(/ячейки/);
  expect(draft.blocks).toEqual(blocks);
  expect(draft.inventory).toEqual(stock);
});
