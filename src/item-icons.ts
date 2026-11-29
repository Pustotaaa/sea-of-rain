import type { BlockType, Resource } from './core.ts';

export type ItemIcon = BlockType | `resource-${Resource}` | 'hand' | 'chart';

// Cells of item-icons.webp in reading order, starting at the top left.
const atlasCells: Record<Exclude<ItemIcon, 'torch' | 'stairs'>, number> = {
  hand: 0, wood: 1, stone: 2, armor: 3, turret: 4,
  ballista: 5, tesla: 6, flame: 7, catapult: 8, sail: 9,
  propeller: 10, float: 11, amplifier: 12, repair: 13, helm: 14,
  workbench: 15, cargo: 16, furnace: 17, 'resource-log': 18, 'resource-plank': 19,
  'resource-stone': 20, 'resource-ore': 21, 'resource-metal': 22, 'resource-crystal': 23, chart: 24,
};

export function icon(item: ItemIcon, className: string) {
  if (item === 'torch') return `<span class="item-icon torch-icon ${className}" aria-hidden="true"></span>`;
  const cell = atlasCells[item === 'stairs' ? 'wood' : item];
  const x = cell % 5 * 25;
  const y = Math.floor(cell / 5) * 25;
  return `<span class="item-icon ${className}" style="--icon-x:${x}%;--icon-y:${y}%" aria-hidden="true"></span>`;
}
