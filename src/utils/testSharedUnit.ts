/**
 * Made-up units for the shared limits (task 21.11), for tests. No data carries `sharedLimits` yet.
 *
 * - `squad`: 5 to 20 models. A Test Sergeant (a second one is required from 11 models); Test Troopers with a rifle, flamer or melta; and
 *   Troopers w/ Tube, the same with a tube.
 * - `duel`: a one-model Test Champion (a knife or a fist, and an optional bomb) with 4 to 9
 *   Troopers.
 * - `suits`: 3 to 6 Test Suits with a cannon and a pod, each tradable for the other.
 */

import type { ModelGroup, SharedLimit, Unit, WargearChoiceGroup } from '../types/army';

export const SARGE = 'sarge';
export const CHAMP = 'champ';
export const TROOPER = 'trooper';
export const TUBE = 'trooper-w-tube';
export const SUIT = 'suit';

const stats = {
  movement: 6,
  toughness: 4,
  save: '3+',
  wounds: 2,
  leadership: '6+',
  objectiveControl: 2,
};

const option = (id: string, name: string, groupId: string) => ({
  id,
  name,
  groupId,
  description: name,
});

const group = (
  id: string,
  name: string,
  typeId: string,
  extra: Partial<ModelGroup>
): ModelGroup => ({
  id,
  name,
  typeId,
  typeName: typeId === 'trooper' ? 'Test Trooper' : name,
  category: 'follower',
  stats,
  minQuantity: 0,
  maxQuantity: 18,
  equippedWargear: [],
  availableOptions: [],
  ...extra,
});

const choice = (id: string, min: number, max: number, defaults: string[]): WargearChoiceGroup => ({
  id,
  name: id,
  min,
  max,
  defaultOptionIds: defaults,
});

const rifleArm: Partial<ModelGroup> = {
  availableOptions: [
    option('rifle', 'Rifle', 'gun'),
    option('flamer', 'Flamer', 'gun'),
    option('melta', 'Melta', 'gun'),
  ],
  wargearGroups: [{ ...choice('gun', 1, 1, ['rifle']), replaces: ['rifle'] }],
};

const atEleven = { count: { kind: 'models' }, op: 'atLeast', value: 11 } as const;

const sheet = (id: string, modelGroups: ModelGroup[], extra: Partial<Unit>): Unit => ({
  id,
  name: id,
  faction: 'Space Marines',
  role: 'TROOPS',
  basePoints: 50,
  stats,
  options: [],
  weapons: [],
  abilities: [],
  modelGroups: Object.fromEntries(modelGroups.map((g) => [g.id, g])),
  ...extra,
});

export const squad = (sharedLimits?: SharedLimit[]): Unit =>
  sheet(
    'test-squad',
    [
      group(SARGE, 'Test Sergeant', 'sarge', {
        category: 'leader',
        minQuantity: 1,
        maxQuantity: 1,
        limitModifiers: [
          { field: 'max', op: 'set', value: 2, when: atEleven },
          { field: 'min', op: 'set', value: 2, when: atEleven },
        ],
        equippedWargear: ['knife'],
        wargearNames: { knife: 'Knife' },
      }),
      group(TROOPER, 'Test Trooper', 'trooper', {
        ...rifleArm,
        equippedWargear: ['rifle'],
        wargearNames: { rifle: 'Rifle' },
      }),
      group(TUBE, 'Test Trooper w/ Tube', 'trooper', {
        ...rifleArm,
        maxQuantity: 6,
        equippedWargear: ['rifle', 'tube'],
        wargearNames: { rifle: 'Rifle', tube: 'Tube' },
      }),
    ],
    {
      pointTiers: [
        { composition: { [SARGE]: 1, [TROOPER]: 4 }, points: 50 },
        { composition: { [SARGE]: 1, [TROOPER]: 9 }, points: 100 },
        { composition: { [SARGE]: 2, [TROOPER]: 18 }, points: 200 },
      ],
      ...(sharedLimits === undefined ? {} : { sharedLimits }),
    }
  );

export const duel = (sharedLimits?: SharedLimit[]): Unit =>
  sheet(
    'test-duel',
    [
      group(CHAMP, 'Test Champion', 'champ', {
        category: 'leader',
        minQuantity: 1,
        maxQuantity: 1,
        equippedWargear: ['knife'],
        wargearNames: { knife: 'Knife' },
        availableOptions: [
          option('knife', 'Knife', 'blade'),
          option('fist', 'Fist', 'blade'),
          option('bomb', 'Bomb', 'extra'),
        ],
        wargearGroups: [
          { ...choice('blade', 1, 1, ['knife']), replaces: ['knife'] },
          choice('extra', 0, 1, []),
        ],
      }),
      group(TROOPER, 'Test Trooper', 'trooper', {
        ...rifleArm,
        maxQuantity: 9,
        equippedWargear: ['rifle'],
        wargearNames: { rifle: 'Rifle' },
      }),
    ],
    {
      pointTiers: [
        { composition: { [CHAMP]: 1, [TROOPER]: 4 }, points: 50 },
        { composition: { [CHAMP]: 1, [TROOPER]: 9 }, points: 100 },
      ],
      ...(sharedLimits === undefined ? {} : { sharedLimits }),
    }
  );

export const suits = (sharedLimits?: SharedLimit[]): Unit =>
  sheet(
    'test-suits',
    [
      group(SUIT, 'Test Suit', 'suit', {
        minQuantity: 3,
        maxQuantity: 6,
        equippedWargear: ['cannon', 'pod'],
        wargearNames: { cannon: 'Cannon', pod: 'Pod' },
        availableOptions: [option('cannon', 'Cannon', 'arms'), option('pod', 'Pod', 'arms')],
        wargearGroups: [
          { ...choice('arms', 2, 2, ['cannon', 'pod']), replaces: ['cannon', 'pod'] },
        ],
      }),
    ],
    {
      pointTiers: [
        { composition: { [SUIT]: 3 }, points: 90 },
        { composition: { [SUIT]: 6 }, points: 180 },
      ],
      ...(sharedLimits === undefined ? {} : { sharedLimits }),
    }
  );

/** A shared limit over option copies, given as `group:option` strings (twice: counted twice). */
export const onOptions = (
  id: string,
  name: string,
  refs: string[],
  limits: Pick<SharedLimit, 'min' | 'max' | 'limitModifiers'>
): SharedLimit => ({
  id,
  name,
  count: [
    {
      kind: 'option',
      refs: refs.map((ref) => {
        const [modelGroupId, optionId] = ref.split(':');
        return { modelGroupId, optionId };
      }),
    },
  ],
  ...limits,
});

/** A shared limit over models (a group listed twice counts twice). */
export const onModels = (
  id: string,
  name: string,
  modelGroupIds: string[],
  limits: Pick<SharedLimit, 'min' | 'max' | 'limitModifiers'>
): SharedLimit => ({
  id,
  name,
  count: modelGroupIds.map((modelGroupId) => ({
    kind: 'models',
    modelGroupIds: [modelGroupId],
  })),
  ...limits,
});

export const SPECIALS = [
  `${TROOPER}:flamer`,
  `${TROOPER}:melta`,
  `${TUBE}:flamer`,
  `${TUBE}:melta`,
];
