import { CONVERSIONS, SPECS, type BlockType, type Resources } from './core.ts';
import type { ItemIcon } from './item-icons.ts';

export const RECIPE_GROUPS = [
  { id: 'all', label: 'Все рецепты', icon: 'chart' },
  { id: 'hull', label: 'Корпус и конструкции', icon: 'wood' },
  { id: 'ship', label: 'Корабельные модули', icon: 'helm' },
  { id: 'support', label: 'Оборудование', icon: 'workbench' },
  { id: 'weapon', label: 'Оружие', icon: 'turret' },
  { id: 'smelting', label: 'Плавка', icon: 'furnace' },
] as const;

type RecipeGroup = Exclude<typeof RECIPE_GROUPS[number]['id'], 'all'>;
type RecipeDetails = { id: string; title: string; description: string; icon: ItemIcon; group: RecipeGroup };
export type Recipe = RecipeDetails & (
  { type: BlockType } |
  { station: BlockType; input: Partial<Resources>; output: typeof CONVERSIONS[number]['output'] }
);

const hull = new Set<BlockType>(['wood', 'stone', 'armor', 'stairs']);
const ship = new Set<BlockType>(['sail', 'propeller', 'float', 'helm']);

export const RECIPES: Recipe[] = [
  ...CONVERSIONS.map(({ id, station, label, description, input, output }): Recipe => ({
    id, station, input, output, title: label, description,
    icon: `resource-${output.resource}`, group: station === 'furnace' ? 'smelting' : 'hull',
  })),
  ...(Object.keys(SPECS) as BlockType[]).map((type): Recipe => ({
    id: type, type, title: SPECS[type].label, description: SPECS[type].description, icon: type,
    group: hull.has(type) ? 'hull' : ship.has(type) ? 'ship' : SPECS[type].weapon ? 'weapon' : 'support',
  })),
];
