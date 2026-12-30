/** A small invented unit that uses every definition of the unit schema (tests only). */
import type { Unit } from '../../src/types/army';

const stats = () => ({
  movement: 6,
  toughness: 4,
  save: '3+',
  wounds: 2,
  leadership: 6,
  objectiveControl: 1,
});

export const fixtureUnit = (): Unit => ({
  id: 'test-squad',
  name: 'Test Squad',
  faction: 'Test Faction',
  role: 'TROOPS',
  basePoints: 100,
  stats: { ...stats(), invulnerableSave: '5+', invulnerableSaveCondition: 'invented' },
  options: [{ id: 'banner', name: 'Banner', points: 5 }],
  weapons: [
    {
      id: 'test-gun',
      name: 'Test gun',
      type: 'Assault',
      range: 24,
      attacks: 'D6+1',
      ballisticSkill: 3,
      strength: 4,
      armourPenetration: -1,
      damage: 1,
      abilities: [],
    },
  ],
  abilities: [{ name: 'Test rule', description: 'Invented text.' }],
  crucible: true,
  wargearPoints: { 'test gun': 5 },
  modelGroups: {
    trooper: {
      id: 'trooper',
      name: 'Trooper',
      category: 'follower',
      stats: stats(),
      minQuantity: 5,
      maxQuantity: 10,
      equippedWargear: ['test-gun'],
      wargearNames: { 'test-gun': 'Test gun' },
      equippedCounts: { 'test-gun': 2 },
      availableOptions: [
        {
          id: 'gun-big-gun',
          name: 'Big gun',
          description: 'Take a big gun',
          groupId: 'gun',
          armyMax: 1,
          effect: {
            abilities: [{ name: 'Picked rule', description: 'Invented text.' }],
            removeAbilities: ['Test rule'],
            set: { save: '2+', invulnerableSave: '5+' },
            add: { wounds: 1 },
            weaponIds: ['test-gun'],
            keywords: { add: ['Invented'], remove: ['Made up'] },
          },
          limitModifiers: [
            {
              field: 'unitMax',
              op: 'set',
              value: 2,
              when: { any: [{ count: { kind: 'models' }, op: 'atLeast', value: 10 }] },
            },
          ],
        },
      ],
      wargearGroups: [
        {
          id: 'gun',
          name: 'Gun',
          min: 0,
          max: 1,
          defaultOptionIds: [],
          startOptionIds: ['gun-big-gun'],
        },
      ],
      weaponStep: { groupIds: ['gun'], free: 2, points: 5 },
      itemEffects: [
        {
          name: 'Test rule',
          set: {
            movement: 7,
            save: '2+',
            wounds: 3,
            leadership: '5+',
            invulnerableSave: '4+',
          },
          add: { toughness: 1, wounds: 1, objectiveControl: 1, leadership: -1 },
          optionIds: ['gun-big-gun'],
          against: 'ranged',
          when: 'leading',
        },
      ],
    },
  },
  itemEffects: [
    { name: 'Test rule', add: { objectiveControl: 1 }, wholeUnit: true, inStatline: true },
  ],
  pointTiers: [{ composition: { trooper: 5 }, points: 100 }],
  transportCapacity: 7,
  transportCountsUnits: true,
  transportCapacityWith: { modelGroupId: 'trooper', optionId: 'gun-big-gun', capacity: 3 },
  orders: 2,
  extraProfiles: [
    {
      name: 'Test Pilot',
      stats: stats(),
      weapons: [
        {
          id: 'test-pistol',
          name: 'Test pistol',
          type: 'Pistol',
          range: 12,
          attacks: 1,
          ballisticSkill: 3,
          strength: 3,
          armourPenetration: 0,
          damage: 1,
          abilities: [],
        },
      ],
    },
  ],
});

/** A small invented unit as the public prose-free data has it: rules are names, never text (tests only). */
export const fixturePublicUnit = (): Unit => {
  const unit = fixtureUnit();
  const publicStats = { ...unit.stats };
  delete publicStats.invulnerableSaveCondition;
  const group = unit.modelGroups!.trooper;
  return {
    ...unit,
    stats: publicStats,
    abilities: ['Test rule', { name: 'Timed rule', phase: ['Shooting'] }],
    detachmentBonuses: [{ validationKeys: ['Test Detachment'], name: 'Test bonus', phase: [] }],
    modelGroups: {
      trooper: {
        ...group,
        availableOptions: group.availableOptions.map((option) => ({
          ...option,
          description: `Gun: ${option.name}`,
          effect: {
            ...option.effect,
            abilities: [{ name: 'Picked rule' }, { name: 'Timed pick', phase: ['Fight'] }],
          },
        })),
      },
    },
  };
};
