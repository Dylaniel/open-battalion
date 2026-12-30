/**
 * Made-up units for the two make-up rules (task 21.97), for tests.
 *
 * - `swapUnit`: a Test Chief and 9 Test Troopers, up to 2 of them with a special weapon, or a Test
 *   Chief, 7 Test Troopers and a one-model Test Gun Team (`modelSwap`), for one price.
 * - `byTypeUnit`: a Test Chief, 4 to 9 Test Veterans (two loadouts) and 0 to 10 Test Recruits,
 *   priced by the count of each (`pointsByType`).
 * - `isSwapClick`: what a header click on a unit with a `modelSwap` has to do, for the sweeps over
 *   every real unit.
 */

import type { LimitModifier, ModelGroup, SharedLimit, Unit } from '../types/army';

const stats = {
  movement: 6,
  toughness: 4,
  save: '3+',
  wounds: 1,
  leadership: '7+',
  objectiveControl: 1,
};

const group = (
  id: string,
  name: string,
  typeId: string,
  typeName: string,
  bounds: [number, number],
  extra: Partial<ModelGroup> = {}
): ModelGroup => ({
  id,
  name,
  typeId,
  typeName,
  category: 'follower',
  stats,
  minQuantity: bounds[0],
  maxQuantity: bounds[1],
  equippedWargear: [],
  availableOptions: [],
  ...extra,
});

const equipped = (...names: string[]): Partial<ModelGroup> => ({
  equippedWargear: names.map((name) => name.toLowerCase()),
  wargearNames: Object.fromEntries(names.map((name) => [name.toLowerCase(), name])),
});

const sheet = (id: string, groups: ModelGroup[], extra: Partial<Unit>): Unit => ({
  id,
  name: id,
  faction: 'Space Marines',
  role: 'TROOPS',
  basePoints: 100,
  stats,
  options: [],
  weapons: [],
  abilities: [],
  modelGroups: Object.fromEntries(groups.map((g) => [g.id, g])),
  ...extra,
});

/** The most and fewest Troopers of any loadout: 9, or 7 beside the Gun Team. */
const withTeam: LimitModifier['when'] = {
  count: { kind: 'models', modelGroupIds: ['gun-team'] },
  op: 'atLeast',
  value: 1,
};

const swapLimits: SharedLimit[] = [
  {
    id: 'specials',
    name: 'Special weapons',
    count: [{ kind: 'models', modelGroupIds: ['trooper-w-melta', 'trooper-w-flamer'] }],
    max: 2,
  },
  {
    id: 'troopers',
    name: 'Troopers',
    count: [{ kind: 'models', modelGroupIds: ['trooper', 'trooper-w-melta', 'trooper-w-flamer'] }],
    min: 9,
    max: 9,
    limitModifiers: [
      { field: 'min', op: 'set', value: 7, when: withTeam },
      { field: 'max', op: 'set', value: 7, when: withTeam },
    ],
  },
];

const swapTier = (trooper: number, team: number) => ({
  points: 100,
  composition: {
    trooper,
    'gun-team': team,
    'trooper-w-melta': 0,
    'trooper-w-flamer': 0,
    chief: 1,
  },
});

export const swapUnit = (): Unit =>
  sheet(
    'swap-unit',
    [
      group('trooper', 'Test Trooper', 'trooper', 'Test Trooper', [5, 9], {
        ...equipped('Lasgun'),
        limitModifiers: [{ field: 'max', op: 'set', value: 7, when: withTeam }],
      }),
      group('gun-team', 'Test Gun Team', 'gun-team', 'Test Gun Team', [0, 1], {
        ...equipped('Knife'),
        availableOptions: [
          { id: 'flamer', name: 'Heavy flamer', description: 'Heavy flamer', groupId: 'gun' },
          { id: 'mortar', name: 'Mortar', description: 'Mortar', groupId: 'gun' },
        ],
        wargearGroups: [{ id: 'gun', name: 'gun', min: 1, max: 1, defaultOptionIds: ['flamer'] }],
      }),
      group(
        'trooper-w-melta',
        'Test Trooper w/ Melta',
        'trooper',
        'Test Trooper',
        [0, 2],
        equipped('Melta')
      ),
      group(
        'trooper-w-flamer',
        'Test Trooper w/ Flamer',
        'trooper',
        'Test Trooper',
        [0, 2],
        equipped('Flamer')
      ),
      group('chief', 'Test Chief', 'chief', 'Test Chief', [1, 1], equipped('Pistol')),
    ],
    {
      pointTiers: [swapTier(9, 0), swapTier(7, 1)],
      sharedLimits: swapLimits,
      modelSwap: { out: { trooper: 2 }, in: { 'gun-team': 1 } },
    }
  );

const byTypeTier = (veterans: number, recruits: number, points: number) => ({
  points,
  composition: { chief: 1, veteran: veterans, 'veteran-w-axe': 0, recruit: recruits },
});

/** Prices are made up: 100 and 150 up to 4 Veterans, 180 and 300 up to 9. */
export const byTypeUnit = (): Unit =>
  sheet(
    'by-type-unit',
    [
      group('chief', 'Test Chief', 'chief', 'Test Chief', [1, 1]),
      group('veteran', 'Test Veteran', 'veteran', 'Test Veteran', [0, 9], equipped('Rifle')),
      group(
        'veteran-w-axe',
        'Test Veteran w/ Axe',
        'veteran',
        'Test Veteran',
        [0, 9],
        equipped('Axe')
      ),
      group('recruit', 'Test Recruit', 'recruit', 'Test Recruit', [0, 10], equipped('Carbine')),
    ],
    {
      pointsByType: true,
      pointTiers: [
        byTypeTier(4, 0, 100),
        byTypeTier(4, 5, 150),
        byTypeTier(9, 0, 180),
        byTypeTier(9, 10, 300),
      ],
    }
  );

/**
 * Whether a header click of `delta` on `typeId` changed `before` into `after` by exactly the
 * unit's swap, the way round that the click asks for.
 */
export const isSwapClick = (before: Unit, after: Unit, typeId: string, delta: number): boolean => {
  const swap = before.modelSwap;
  if (swap === undefined) return false;
  const groups = Object.values(before.modelGroups ?? {});
  const isOn = (side: Record<string, number>): boolean =>
    groups.some((g) => (g.typeId ?? g.id) === typeId && side[g.id] !== undefined);
  const sign = (delta < 0 ? isOn(swap.out) : isOn(swap.in)) ? 1 : -1;
  return groups.every(
    ({ id }) =>
      (after.composition?.[id] ?? 0) - (before.composition?.[id] ?? 0) ===
      sign * ((swap.in[id] ?? 0) - (swap.out[id] ?? 0))
  );
};
