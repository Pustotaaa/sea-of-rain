import { adjacent, blockCenter, SYNERGY_RULES, type Block } from './core.ts';

export type Synergy = { fireRate: number; fire: boolean; repair: number };
export class ShipGrid {
  readonly cells = new Map<string, Block>();
  readonly blocks = new Map<number, Block>();
  readonly neighbors = new Map<number, Set<number>>();
  readonly bonuses = new Map<number, Synergy>();
  revision = 0;
  rebuild(blocks: Block[]) {
    this.cells.clear(); this.blocks.clear(); this.neighbors.clear(); this.bonuses.clear();
    for (const b of blocks) {
      if (this.blocks.has(b.id)) throw new Error(`Duplicate block ID ${b.id}`);
      this.blocks.set(b.id, b); this.neighbors.set(b.id, new Set());
      for (let x = b.x; x < b.x + b.size; x++) for (let z = b.z; z < b.z + b.size; z++) {
        const key = `${x},${b.y},${z}`; if (this.cells.has(key)) throw new Error(`Overlapping blocks at ${key}`); this.cells.set(key, b);
      }
    }
    for (const b of blocks) {
      const ids = this.neighbors.get(b.id)!;
      for (let x = b.x; x < b.x + b.size; x++) for (let z = b.z; z < b.z + b.size; z++) for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const other = this.cells.get(`${x + dx},${b.y + dy},${z + dz}`); if (other && other.id !== b.id) ids.add(other.id);
      }
      const bonus: Synergy = { fireRate: 0, fire: false, repair: 0 };
      for (const rule of SYNERGY_RULES) {
        const count = Math.min(rule.stackLimit, [...ids].filter(id => this.blocks.get(id)?.type === rule.source).length);
        if (rule.effect === 'fire') bonus.fire ||= count > 0;
        else if (rule.effect === 'fireRate') bonus.fireRate += rule.amount * count;
        else bonus.repair += rule.amount * count;
      }
      this.bonuses.set(b.id, bonus);
    }
    this.revision++;
  }
  detached() {
    const hull = [...this.blocks.values()].filter(b => b.y === 0);
    if (!hull.length) return [...this.blocks.values()];
    // The keel at the grid origin anchors the ship. If destroyed, keep the
    // nearest surviving hull cell, rather than treating every fragment as a root.
    const root = this.cells.get('0,0,0') ?? hull.sort((a, b) => { const x = blockCenter(a), y = blockCenter(b); return Math.hypot(x.x, x.z) - Math.hypot(y.x, y.z) || a.id - b.id; })[0];
    const seen = new Set([root.id]), queue = [root.id];
    for (let i = 0; i < queue.length; i++) for (const id of this.neighbors.get(queue[i]) ?? []) if (!seen.has(id)) { seen.add(id); queue.push(id); }
    return [...this.blocks.values()].filter(b => !seen.has(b.id));
  }
}

export function connectedTo(a: Block, b: Block) { return adjacent(a, b); }
