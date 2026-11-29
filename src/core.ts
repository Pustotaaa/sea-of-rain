import blockData from './data/blocks.json';
import recipeData from './data/recipes.json';
import synergyData from './data/synergies.json';

export type Resource = 'log' | 'plank' | 'stone' | 'ore' | 'metal' | 'crystal';
export type Resources = Record<Resource, number>;
export const RESOURCE_NAMES: Record<Resource, string> = { log: 'Древесина', plank: 'Доски', stone: 'Камень', ore: 'Руда', metal: 'Металл', crystal: 'Кристаллы' };
export const emptyResources = (): Resources => ({ log: 0, plank: 0, stone: 0, ore: 0, metal: 0, crystal: 0 });
export const totalResources = (r: Resources) => Object.values(r).reduce((a, b) => a + b, 0);
export type BlockType = 'wood' | 'stone' | 'armor' | 'turret' | 'ballista' | 'tesla' | 'flame' | 'catapult' | 'amplifier' | 'repair' | 'furnace' | 'float' | 'sail' | 'propeller' | 'helm' | 'workbench' | 'cargo' | 'torch' | 'stairs';
export type BlockSize = 1 | 2 | 4;
export type Block = { id: number; x: number; y: number; z: number; type: BlockType; size: BlockSize; dir: number; hp: number; cooldown: number };
export type BlockSpec = { label: string; description: string; color: number; weight: number; hp: number; cost: Partial<Resources>; weapon?: boolean; range?: number; damage?: number; rate?: number; scalable?: boolean; atlasTile?: number };
export const SPECS = Object.fromEntries(Object.entries(blockData).map(([id, data]) => [id, { ...data, cost: recipeData.blocks[id as BlockType] }])) as Record<BlockType, BlockSpec>;
export const CONVERSIONS = recipeData.conversions as { id: string; station: BlockType; label: string; description: string; input: Partial<Resources>; output: { resource: Resource; amount: number } }[];
export const SYNERGY_RULES = synergyData as { source: BlockType; effect: 'fireRate' | 'fire' | 'repair'; amount: number; stackLimit: number }[];
export type Inventory = Record<string, number>;
export const itemKey = (type: BlockType, size: BlockSize = 1) => `${type}:${size}`;
export function emptyInventory(): Inventory { return Object.fromEntries(Object.keys(SPECS).flatMap(k => [1, 2, 4].map(size => [`${k}:${size}`, 0]))); }
export const SHIP_MIN_Y = -3;
export const SHIP_MAX_Y = 4;
export const SHIP_LIMIT = 200;
export function starterBlocks(): Block[] {
  const blocks: Block[] = [];
  const add = (type: BlockType, x: number, y: number, z: number, size: BlockSize = 1, dir = 0) =>
    blocks.push({ id: blocks.length + 1, type, x, y, z, size, dir, hp: SPECS[type].hp * size * size, cooldown: 0 });
  for (const z of [-3, -1, 1]) add('wood', -1, -3, z, 2);
  for (const x of [-2, 0]) for (const z of [-3, -1, 1, 3]) add('wood', x, -2, z, 2);
  for (const x of [-3, -1, 1]) for (const z of [-4, -2, 0, 2, 4]) add('wood', x, -1, z, 2);
  for (const x of [-4, 0]) for (const z of [-4, 0]) add('wood', x, 0, z, 4);
  for (const x of [-2, 0]) add('wood', x, 0, 4, 2);
  for (const x of [-4, 0]) add('wood', x, 1, -4, 4);
  for (const x of [-4, 2]) for (const z of [0, 2]) add('wood', x, 1, z, 2);
  for (const x of [-2, 0]) add('wood', x, 1, 4, 2);

  add('stairs', 0, 1, 0);
  add('stairs', -1, 1, 3, 1, 2);
  add('cargo', 1, 1, 2);
  add('wood', 1, 2, 2, 2);
  add('helm', 0, 2, -2);
  add('workbench', -2, 2, -1);
  add('furnace', 2, 2, -1);
  add('sail', -3, 2, -3);
  add('turret', -3, 2, -4, 1, 3);
  add('turret', 3, 2, -4, 1, 1);
  addStarterTorches(blocks, blocks.length + 1, true);
  return blocks;
}
export function addStarterTorches(blocks: Block[], firstId: number, deep: boolean) {
  const y = deep ? 2 : 1;
  const z = deep ? 5 : 4;
  for (const [offset, x] of (deep ? [-2, 1] : [-2, 2]).entries()) {
    const spot = { x, y, z, size: 1 } as const;
    const hasDeck = blocks.some(block => overlaps(block, { ...spot, y: y - 1 }));
    if (hasDeck && !placementError(blocks, spot)) {
      blocks.push({ ...spot, id: firstId + offset, type: 'torch', dir: 0, hp: SPECS.torch.hp, cooldown: 0 });
    }
  }
}
export function blockCenter(b: Block) { return { x: b.x + (b.size - 1) / 2, y: b.y + .5, z: b.z + (b.size - 1) / 2 }; }
export function overlaps(a: Pick<Block, 'x' | 'y' | 'z' | 'size'>, b: Pick<Block, 'x' | 'y' | 'z' | 'size'>) { return a.y === b.y && a.x < b.x + b.size && a.x + a.size > b.x && a.z < b.z + b.size && a.z + a.size > b.z; }
export function adjacent(a: Pick<Block, 'x' | 'y' | 'z' | 'size'>, b: Pick<Block, 'x' | 'y' | 'z' | 'size'>) {
  const xOverlap = a.x < b.x + b.size && a.x + a.size > b.x;
  const zOverlap = a.z < b.z + b.size && a.z + a.size > b.z;
  return (Math.abs(a.y - b.y) === 1 && xOverlap && zOverlap) || (a.y === b.y && ((xOverlap && (a.z + a.size === b.z || b.z + b.size === a.z)) || (zOverlap && (a.x + a.size === b.x || b.x + b.size === a.x))));
}
export function placementError(list: Block[], b: Pick<Block, 'x' | 'y' | 'z' | 'size'>, limit = SHIP_LIMIT) {
  if (list.length >= limit) return 'Достигнут лимит 200 блоков';
  if (b.x < -5 || b.x + b.size > 5 || b.z < -10 || b.z + b.size > 10 || b.y < SHIP_MIN_Y || b.y > SHIP_MAX_Y) return 'За пределами сетки 10×20';
  if (list.some(o => overlaps(o, b))) return 'Здесь уже есть блок';
  if (!list.some(o => adjacent(o, b))) return 'Нужна связь с кораблём';
  return '';
}
export function sizeUnits(size: BlockSize) { return size * size; }
export function craftCost(type: BlockType, size: BlockSize): Partial<Resources> { return Object.fromEntries(Object.entries(SPECS[type].cost).map(([k, v]) => [k, v * sizeUnits(size)])); }
export function pay(resources: Resources, cost: Partial<Resources>) {
  if (Object.entries(cost).some(([k, v]) => !Number.isFinite(v) || v! < 0 || !Number.isFinite(resources[k as Resource]) || resources[k as Resource] < v!)) return false;
  for (const [k, v] of Object.entries(cost)) resources[k as Resource] -= v!;
  return true;
}
export function addResource(resources: Resources, kind: Resource, amount: number, capacity: number) { const accepted = Math.max(0, Math.min(amount, capacity - totalResources(resources))); resources[kind] += accepted; return accepted; }
export function transferResources(from: Resources, to: Resources, capacity: number) { let moved = 0; for (const k of Object.keys(from) as Resource[]) { const accepted = addResource(to, k, from[k], capacity); from[k] -= accepted; moved += accepted; } return moved; }
export function shipStats(blocks: Block[], cargoWeight = 0) {
  const mass = blocks.reduce((s, b) => s + SPECS[b.type].weight * sizeUnits(b.size), 0) + cargoWeight * .025;
  const hullArea = blocks.filter(b => b.y === 0).reduce((s, b) => s + sizeUnits(b.size), 0);
  const submergedArea = blocks.filter(b => b.y < 0).reduce((s, b) => s + sizeUnits(b.size), 0);
  const buoyancy = hullArea * 3.6 + submergedArea * .8 + blocks.filter(b => b.type === 'float').reduce((s, b) => s + 18 * sizeUnits(b.size), 0);
  const sails = blocks.filter(b => b.type === 'sail').length, propellers = blocks.filter(b => b.type === 'propeller').length;
  const thrust = sails * (5.5 + Math.min(3.6, submergedArea * .036)) + propellers * 8;
  const draft = Math.min(1.6, .12 + mass / Math.max(buoyancy, 1) * .62);
  const moment = blocks.reduce((s, b) => s + blockCenter(b).x * SPECS[b.type].weight * sizeUnits(b.size), 0);
  const heel = Math.max(-.28, Math.min(.28, moment / Math.max(mass, 1) * .085));
  const topSpeed = Math.min(22, thrust / (Math.sqrt(Math.max(.5, mass / 65)) * (1 + Math.max(0, mass / Math.max(buoyancy, 1) - .55) * 2)));
  return { mass, buoyancy, draft, heel, topSpeed, sails, propellers, hullArea };
}
export function horizontalLocalToWorld(x: number, z: number, yaw: number, px: number, pz: number) { return { x: px + Math.cos(yaw) * x + Math.sin(yaw) * z, z: pz - Math.sin(yaw) * x + Math.cos(yaw) * z }; }
export function hashCell(x: number, z: number, seed = 724) { let h = Math.imul(x ^ seed, 374761393) ^ Math.imul(z, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return (h ^ h >>> 16) >>> 0; }
