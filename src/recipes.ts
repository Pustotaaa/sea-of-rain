import { CONVERSIONS, SPECS, craftableBlocks, type BlockType, type Resources } from './core.ts';
import type { ItemIcon } from './item-icons.ts';

export const RECIPE_GROUPS = [
  { id: 'hull', label: 'Корпус и конструкции', icon: 'wood' },
  { id: 'ship', label: 'Корабельные модули', icon: 'helm' },
] as const;

type RecipeGroup = typeof RECIPE_GROUPS[number]['id'];
type RecipeDetails = { id: string; title: string; description: string; icon: ItemIcon; group: RecipeGroup };
export type Recipe = RecipeDetails & (
  { type: BlockType } |
  { station: BlockType; input: Partial<Resources>; output: typeof CONVERSIONS[number]['output'] }
);

export const RECIPES: Recipe[] = [
  ...CONVERSIONS.map(({ id, station, label, description, input, output }): Recipe => ({
    id, station, input, output, title: label, description, icon: `resource-${output.resource}`, group: 'hull',
  })),
  ...craftableBlocks.map((type): Recipe => ({
    id: type, type, title: SPECS[type].label, description: SPECS[type].description, icon: type,
    group: type === 'sail' || type === 'helm' ? 'ship' : 'hull',
  })),
];
