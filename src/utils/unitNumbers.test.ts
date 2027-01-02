import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Army, Unit } from '../types/army';
import { getBattleModeRules } from './battleModeRules';
import { shownAbilities } from './chapterRule';
import { getStatlines } from './resolveUnit';
import { hydrateArmies, toStoredArmy } from './storedArmyHydration';
import { HAS_REAL_DATA, loadRealFactionSync, REAL_DATA_DIR } from './testRealData';
import { transportCapacityOf, unitNumberLabels, withoutNumberedAbilities } from './unitNumbers';
import { createArmyUnit } from './unitUtils';
import { changeWargear } from './wargearSelection';

/* Invented units and numbers. */

const stats = {
  movement: 6,
  toughness: 4,
  save: '3+',
  wounds: 2,
  leadership: '7+',
  objectiveControl: 1,
};
const wagon = (more: Partial<Unit> = {}): Unit => ({
  id: 'wagon',
  name: 'Test Wagon',
  faction: 'Orks',
  role: 'ELITES',
  basePoints: 100,
  stats,
  options: [],
  weapons: [],
  abilities: ['Transport', 'Orders', 'Transport bay', 'Loud'],
  modelGroups: {
    wagon: {
      id: 'wagon',
      name: 'Wagon',
      category: 'follower',
      stats,
      minQuantity: 1,
      maxQuantity: 1,
      equippedWargear: [],
      availableOptions: [{ id: 'big-gun', description: 'Big gun' }],
    },
  },
  pointTiers: [{ composition: { wagon: 1 }, points: 100 }],
  ...more,
});
const variant = { modelGroupId: 'wagon', optionId: 'big-gun', capacity: 1 };
const army = (unit: Unit): Army => ({
  id: 'a',
  armyName: 'Test',
  edition: '10th',
  faction: 'Orks',
  detachment: '',
  points: 2000,
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [unit],
  alliedUnits: [],
});

describe('transportCapacityOf', () => {
  const unit = wagon({ transportCapacity: 9, transportCapacityWith: variant });

  it('gives the number of the current picks', () => {
    expect(transportCapacityOf(unit)).toBe(9);
    expect(transportCapacityOf({ ...unit, wargear: { wagon: { 'big-gun': 1 } } })).toBe(1);
    expect(transportCapacityOf({ ...unit, wargear: { wagon: { 'big-gun': 0, other: 1 } } })).toBe(
      9
    );
    expect(transportCapacityOf({ ...unit, wargear: { other: { 'big-gun': 1 } } })).toBe(9);
  });

  it('is undefined for a unit that is no transport', () => {
    expect(transportCapacityOf(wagon())).toBeUndefined();
  });
});

describe('unitNumberLabels', () => {
  it('writes the singular and plural, and the Orders', () => {
    const picked = { wargear: { wagon: { 'big-gun': 1 } } };
    expect(unitNumberLabels(wagon({ transportCapacity: 9 }))).toEqual([
      'Transport capacity: 9 spaces',
    ]);
    expect(
      unitNumberLabels(wagon({ transportCapacity: 9, transportCapacityWith: variant, ...picked }))
    ).toEqual(['Transport capacity: 1 space']);
    expect(unitNumberLabels(wagon({ orders: 2 }))).toEqual(['Orders: 2']);
    expect(unitNumberLabels(wagon({ transportCapacity: 9, orders: 1 }))).toEqual([
      'Transport capacity: 9 spaces',
      'Orders: 1',
    ]);
  });

  it('writes a capacity of whole units in units, one or several', () => {
    const whole = { transportCountsUnits: true };
    expect(unitNumberLabels(wagon({ transportCapacity: 1, ...whole }))).toEqual([
      'Transport capacity: 1 unit',
    ]);
    expect(unitNumberLabels(wagon({ transportCapacity: 2, ...whole }))).toEqual([
      'Transport capacity: 2 units',
    ]);
    expect(unitNumberLabels(wagon({ transportCapacity: 1 }))).toEqual([
      'Transport capacity: 1 space',
    ]);
    expect(unitNumberLabels(wagon({ transportCapacity: 2 }))).toEqual([
      'Transport capacity: 2 spaces',
    ]);
  });

  it('is empty for a unit with neither', () => {
    expect(unitNumberLabels(wagon())).toEqual([]);
  });
});

describe('the ability lines of a shown number', () => {
  const texted: Unit['abilities'] = [{ name: 'Transport', description: 'x' }, 'Loud'];

  it('are left out, only those whose number is shown', () => {
    expect(
      withoutNumberedAbilities(wagon().abilities, { transportCapacity: 9, orders: 2 })
    ).toEqual(['Transport bay', 'Loud']);
    expect(withoutNumberedAbilities(wagon().abilities, { orders: 2 })).toEqual([
      'Transport',
      'Transport bay',
      'Loud',
    ]);
    expect(withoutNumberedAbilities(texted, { transportCapacity: 9 })).toEqual(['Loud']);
    expect(withoutNumberedAbilities(texted, {})).toEqual(texted);
  });

  it('are left out in every army and edition', () => {
    const unit = wagon({ transportCapacity: 9, orders: 2 });
    for (const edition of ['10th', '11th'] as const) {
      for (const faction of ['Orks', 'Space Marines']) {
        expect(shownAbilities(unit, { faction, edition })).toEqual(['Transport bay', 'Loud']);
      }
    }
  });

  it('are left out of Battle Mode, which gets no card for the numbers', () => {
    const rules = getBattleModeRules(army(wagon({ transportCapacity: 9, orders: 2 })), 'All');
    expect(rules.forPhase.map((rule) => rule.ruleName)).toEqual(['Transport bay', 'Loud']);
  });
});

describe('an extra statline', () => {
  const extraProfiles: Unit['extraProfiles'] = [
    {
      name: 'Test Pilot',
      stats: { ...stats, invulnerableSave: '4+' },
      weapons: [
        {
          id: 'knife',
          name: 'Knife',
          range: 'Melee',
          attacks: 1,
          strength: 3,
          armourPenetration: 0,
          damage: 1,
          abilities: [],
        },
      ],
    },
  ];

  it('counts for nothing: no model, points, weapon or statline of the unit', () => {
    const plain = createArmyUnit(wagon());
    const extra = createArmyUnit(wagon({ extraProfiles }));
    expect(extra.totalPoints).toBe(plain.totalPoints);
    expect(extra.composition).toEqual(plain.composition);
    expect(extra.wargear).toEqual(plain.wargear);
    expect(extra.weapons).toEqual([]);
    expect(getStatlines(extra, {})).toEqual(getStatlines(plain, {}));
  });
});

describe('an army saved before the numbers', () => {
  it('loads with them from the datasheet, and stores none of them', async () => {
    const pilot = { name: 'Test Pilot', stats };
    const saved = toStoredArmy(army(createArmyUnit(wagon())));
    const sheet = wagon({
      transportCapacity: 9,
      transportCountsUnits: true,
      transportCapacityWith: variant,
      orders: 2,
      extraProfiles: [pilot],
    });

    const { armies } = await hydrateArmies([saved], async () => [sheet]);
    const [unit] = armies[0].otherDatasheets;

    expect(unitNumberLabels(unit)).toEqual(['Transport capacity: 9 units', 'Orders: 2']);
    expect(unit.extraProfiles).toEqual([pilot]);
    expect(toStoredArmy(armies[0])).toEqual(saved);
    expect(JSON.stringify(saved)).not.toMatch(
      /transportCapacity|transportCountsUnits|orders|extraProfiles/
    );
  });
});

describe.skipIf(!HAS_REAL_DATA)('capacities that depend on a pick, over the public data', () => {
  const units = (): Unit[] =>
    fs
      .readdirSync(REAL_DATA_DIR)
      .flatMap((file) => loadRealFactionSync(file.replace(/\.json$/, '')))
      .filter((unit) => unit.transportCapacityWith !== undefined);

  it('show the datasheet number for a new unit and the other once the pick is made', () => {
    const found = units();
    expect(found.length).toBeGreaterThan(0);
    for (const sheet of found) {
      const unit = createArmyUnit(sheet);
      const { modelGroupId, optionId, capacity } = sheet.transportCapacityWith!;
      expect(transportCapacityOf(unit), sheet.id).toBe(sheet.transportCapacity);
      const wargear = changeWargear(
        unit,
        unit.composition!,
        unit.wargear,
        modelGroupId,
        optionId,
        'add'
      );
      expect(transportCapacityOf({ ...unit, wargear }), sheet.id).toBe(capacity);
    }
  });
});
