import { describe, expect, it } from 'vitest';

import type { ModelGroup, Unit } from '@/types/army';
import { findRealUnit, HAS_REAL_DATA, loadRealFactionSync } from './testRealData';
import { applyTypeCountChange, getUnitTypeView, getUnitTypeWarnings } from './unitTypeWargear';
import { createArmyUnit } from './unitUtils';

/* Task 21.24: a required model whose type is several loadout groups, missing from a saved army. */

const group = (id: string, typeId: string, typeName: string, max: number): ModelGroup => ({
  id,
  name: typeName,
  category: 'follower',
  stats: {
    movement: 6,
    toughness: 4,
    save: '3+',
    wounds: 1,
    leadership: '6+',
    objectiveControl: 1,
  },
  minQuantity: 0,
  maxQuantity: max,
  equippedWargear: [],
  availableOptions: [],
  typeId,
  typeName,
});

/** 4 or 9 troopers and exactly one boss, who has two loadouts. */
const sheet: Unit = {
  id: 'test-mob',
  name: 'Test Mob',
  faction: 'Orks',
  role: 'TROOPS',
  basePoints: 50,
  stats: group('x', 'x', 'x', 0).stats,
  options: [],
  weapons: [],
  abilities: [],
  modelGroups: {
    trooper: group('trooper', 'trooper', 'Trooper', 10),
    'boss-axe': group('boss-axe', 'boss', 'Boss', 1),
    'boss-saw': group('boss-saw', 'boss', 'Boss', 1),
  },
  pointTiers: [
    { points: 50, composition: { trooper: 4, 'boss-axe': 1 } },
    { points: 100, composition: { trooper: 9, 'boss-axe': 1 } },
  ],
};

const typeOf = (unit: Unit, typeId: string) => {
  const found = getUnitTypeView(unit).find((t) => t.id === typeId);
  if (found === undefined) throw new Error('no type ' + typeId);
  return found;
};

const withoutBoss = (troopers: number): Unit => ({
  ...createArmyUnit(sheet),
  composition: { trooper: troopers, 'boss-axe': 0, 'boss-saw': 0 },
});

describe('a required model missing from a saved army (task 21.24)', () => {
  it('is no matter on a new unit, which has it and no counter for it', () => {
    const unit = createArmyUnit(sheet);
    expect(getUnitTypeWarnings(unit)).toEqual([]);
    expect(typeOf(unit, 'boss')).toMatchObject({
      models: 1,
      showsCounter: false,
      canDecrease: false,
    });
  });

  it('is warned about, and added with the counter before a trooper is taken off', () => {
    const saved = withoutBoss(5);
    expect(getUnitTypeWarnings(saved)).toEqual(['Unit: 0 Boss models, below its minimum of 1']);
    expect(typeOf(saved, 'boss')).toMatchObject({ showsCounter: true, canIncrease: true });
    const added = applyTypeCountChange(saved, 'boss', 1);
    expect(getUnitTypeWarnings(added)).toEqual([]);
    expect(typeOf(added, 'boss')).toMatchObject({ models: 1, showsCounter: false });
    const done = applyTypeCountChange(added, 'trooper', -1);
    expect(done.composition).toMatchObject({ trooper: 4, 'boss-axe': 1 });
  });

  it('at the largest size is added once a trooper has made room', () => {
    const saved = withoutBoss(10);
    expect(typeOf(saved, 'boss')).toMatchObject({ showsCounter: true, canIncrease: false });
    const room = applyTypeCountChange(saved, 'trooper', -1);
    expect(applyTypeCountChange(room, 'boss', 1).composition).toMatchObject({
      trooper: 9,
      'boss-axe': 1,
    });
  });
});

describe.runIf(HAS_REAL_DATA)('a Deathwatch squad saved without its Sergeant (task 21.24)', () => {
  it('is warned and can be given one', () => {
    const fresh = createArmyUnit(
      findRealUnit(loadRealFactionSync('deathwatch'), 'deathwatch-veterans')
    );
    const saved: Unit = {
      ...fresh,
      composition: {
        ...fresh.composition,
        'veteran-w-boltgun-and-power-weapon': 5,
        'sgt-w-boltgun-and-power-weapon': 0,
      },
    };
    expect(getUnitTypeWarnings(saved)).toEqual(['Unit: 0 Sgt models, below its minimum of 1']);
    const done = applyTypeCountChange(applyTypeCountChange(saved, 'sgt', 1), 'veteran', -1);
    expect(done.composition?.['sgt-w-boltgun-and-power-weapon']).toBe(1);
    expect(done.composition?.['veteran-w-boltgun-and-power-weapon']).toBe(4);
    expect(getUnitTypeWarnings(done)).toEqual([]);
  });
});
