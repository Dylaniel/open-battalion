/**
 * Made-up units with items that change a statline, for tests (`itemEffects.ts`). Every name and
 * number is invented.
 */
import type { ModelGroup, Unit, UnitStats } from '../types/army';

export const itemStats = (extra: Partial<UnitStats> = {}): UnitStats => ({
  movement: 6,
  toughness: 5,
  save: '4+',
  wounds: 4,
  leadership: '7+',
  objectiveControl: 2,
  ...extra,
});

/** A choice slot of a model: its option ids, `id:2` for an option one model can take twice. */
export interface TestSlot {
  id: string;
  options: string[];
  /** The option every model starts with. */
  fallback?: string;
  /** Picks per model; 1 when absent. */
  max?: number;
  /** Options a new model is given as picks. */
  start?: string[];
}

/** "shield" is the option named "Shield", as the items of the type screen are matched by name. */
const title = (id: string): string => id.charAt(0).toUpperCase() + id.slice(1);

export const itemGroup = (
  id: string,
  [minQuantity, maxQuantity]: [number, number],
  slots: TestSlot[] = [],
  extra: Partial<ModelGroup> = {}
): ModelGroup => ({
  id,
  name: title(id),
  category: 'follower',
  stats: itemStats(),
  minQuantity,
  maxQuantity,
  availableOptions: slots.flatMap((slot) =>
    slot.options.map((entry) => {
      const [optionId, max] = entry.split(':');
      return {
        id: optionId,
        name: title(optionId),
        description: title(optionId),
        groupId: slot.id,
        ...(max === undefined ? {} : { max: Number(max) }),
      };
    })
  ),
  equippedWargear: [],
  wargearGroups: slots.map((slot) => ({
    id: slot.id,
    name: title(slot.id),
    min: slot.fallback === undefined ? 0 : 1,
    max: slot.max ?? 1,
    defaultOptionIds: slot.fallback === undefined ? [] : [slot.fallback],
    ...(slot.start === undefined ? {} : { startOptionIds: slot.start }),
  })),
  ...extra,
});

export const itemUnit = (groups: ModelGroup[], extra: Partial<Unit> = {}): Unit => ({
  id: 'test-guard',
  name: 'Test Guard',
  faction: 'Test Guild',
  role: 'ELITES',
  basePoints: 10,
  stats: groups[0].stats,
  options: [],
  weapons: [],
  abilities: [],
  modelGroups: Object.fromEntries(groups.map((group) => [group.id, group])),
  ...extra,
});
