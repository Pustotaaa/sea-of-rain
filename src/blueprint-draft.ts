import { itemKey, placementError, SHIP_MIN_Y, SHIP_MAX_Y, SHIP_LIMIT, shipStats, SPECS, overlaps, adjacent, type Block, type BlockSize, type BlockType, type Inventory } from './core.ts';
import { QUICK_ACCESS_FULL, QUICK_SLOTS } from './quick-access.ts';

export type Cell = Pick<Block, 'x' | 'y' | 'z'>;
type Draft = { blocks: Block[]; inventory: Inventory };
type Part = Omit<Block, 'id' | 'hp' | 'cooldown'>;
export type Region = { min: Cell; max: Cell };

export function blockRegion(a: Block, b: Block): Region {
  return {
    min: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), z: Math.min(a.z, b.z) },
    max: { x: Math.max(a.x + a.size - 1, b.x + b.size - 1), y: Math.max(a.y, b.y), z: Math.max(a.z + a.size - 1, b.z + b.size - 1) },
  };
}

export class BlueprintDraft {
  private past: Draft[] = [];
  private future: Draft[] = [];
  private clipboard: Part[] = [];
  private state: Draft;

  constructor(blocks: Block[], inventory: Inventory, public nextId: number) {
    this.state = { blocks: [...blocks], inventory: { ...inventory } };
  }

  get blocks() { return this.state.blocks; }
  get inventory() { return this.state.inventory; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  get hasCopy() { return this.clipboard.length > 0; }

  undo() {
    const previous = this.past.pop();
    if (!previous) return;
    this.future.push(this.state);
    this.state = previous;
  }

  redo() {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(this.state);
    this.state = next;
  }

  placeError(cell: Cell, type: BlockType, size: BlockSize) {
    return placementError(this.blocks, { ...cell, size }) || this.stockError(type, size);
  }

  place(cell: Cell, type: BlockType, size: BlockSize, dir: number) {
    return this.placeError(cell, type, size) || this.edit([], [{ ...cell, type, size, dir }]);
  }

  remove(block: Block) { return this.edit([block], []); }

  copy({ min, max }: Region) {
    this.clipboard = this.blocks.filter(b => b.y >= min.y && b.y <= max.y && b.x <= max.x && b.x + b.size > min.x && b.z <= max.z && b.z + b.size > min.z)
      .map(({ x, y, z, size, type, dir }) => ({ x: x - min.x, y: y - min.y, z: z - min.z, size, type, dir }));
    return this.clipboard.length;
  }

  pasteParts(cell: Cell) { return this.clipboard.map(p => ({ ...p, x: p.x + cell.x, y: p.y + cell.y, z: p.z + cell.z })); }

  paste(cell: Cell) { return this.edit([], this.pasteParts(cell)); }

  mirror() {
    const starboard = this.blocks.filter(b => b.x >= 0);
    const port = this.blocks.filter(b => b.x + b.size <= 0);
    if (!port.length) return 'На левом борту нет блоков для отражения';
    const replacements = port.map(({ x, y, z, size, type, dir }) => ({ x: -x - size, y, z, size, type, dir: (4 - dir) % 4 }));
    const additions = replacements.filter(part => !starboard.some(b => b.type === part.type && b.size === part.size && b.dir === part.dir && b.x === part.x && b.y === part.y && b.z === part.z));
    return this.edit(starboard.filter(b => additions.some(part => overlaps(part, b))), additions);
  }

  private stockError(type: BlockType, size: BlockSize) {
    return (this.inventory[itemKey(type, size)] ?? 0) > 0 ? '' : 'Нет готового блока этого размера';
  }

  private edit(removed: readonly Block[], added: readonly Part[]) {
    if (!removed.length && !added.length) return '';
    const list = this.blocks.filter(b => !removed.includes(b));
    const inventory = { ...this.inventory };
    for (const b of removed) {
      if (b.hp < SPECS[b.type].hp * b.size ** 2 * .999) continue;
      const key = itemKey(b.type, b.size);
      inventory[key] = (inventory[key] ?? 0) + 1;
    }
    if (list.length + added.length > SHIP_LIMIT) return 'Достигнут лимит 200 блоков';
    let nextId = this.nextId;
    for (const b of added) {
      if (b.x < -5 || b.x + b.size > 5 || b.z < -10 || b.z + b.size > 10 || b.y < SHIP_MIN_Y || b.y > SHIP_MAX_Y) return 'За пределами сетки 10×20';
      if (list.some(other => overlaps(other, b))) return 'Здесь уже есть блок';
      const key = itemKey(b.type, b.size);
      if ((inventory[key] ?? 0) < 1) return `Не хватает готовых блоков: ${SPECS[b.type].label} ${b.size}×${b.size}`;
      inventory[key]--;
      list.push({ ...b, id: nextId++, hp: SPECS[b.type].hp * b.size ** 2, cooldown: 0 });
    }
    if (Object.values(inventory).filter(count => count > 0).length > QUICK_SLOTS) return QUICK_ACCESS_FULL;
    if (shipStats(list).hullArea < 12) return 'Слишком мало корпуса на ватерлинии';
    const visited = new Set([list[0].id]);
    const queue = [list[0]];
    for (const block of queue) for (const other of list) {
      if (!visited.has(other.id) && adjacent(block, other)) { visited.add(other.id); queue.push(other); }
    }
    if (visited.size !== list.length) return 'Часть блоков останется без связи с кораблём';
    this.past.push(this.state);
    this.future = [];
    this.state = { blocks: list, inventory };
    this.nextId = nextId;
    return '';
  }
}
