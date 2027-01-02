import { beforeAll, describe, expect, it } from 'vitest';

import type { Unit } from '@/types/army';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  applyTypeWargearChange,
  describeRemovedPicks,
  getUnitGearView,
  getUnitTypeView,
  getUnitTypeWarnings,
} from './unitTypeWargear';
import { calculateUnitPoints, createArmyUnit, normalizeModelGroupComposition } from './unitUtils';
import { changeWargear, getWargearView, normalizeWargearCounts } from './wargearSelection';
import { CHIEF, paidUnit, WALKER } from './testPaidUnit';
import { HAS_REAL_DATA, loadRealFactionSync } from './testRealData';

const find = (id: string): Unit =>
  loadRealFactionSync('space-marines').find((u) => u.id === id) as Unit;

// Real units from factions-v3, with an explicit timeout so a loaded suite cannot trip the default.
describe.runIf(HAS_REAL_DATA)('the type wrappers over an army unit', { timeout: 30_000 }, () => {
  let sternguard: Unit;
  const VET = 'sternguard-veteran';
  beforeAll(() => {
    sternguard = find('sternguard-veteran-squad');
  });

  it('return the same object when nothing changes, and a new one otherwise', () => {
    const unit = createArmyUnit(sternguard);
    expect(applyTypeItemChange(unit, VET, 'combi weapon', 'remove')).toBe(unit);
    expect(applyTypeCountChange(unit, VET, -1)).toBe(unit);
    const changed = applyTypeItemChange(unit, VET, 'combi weapon', 'add');
    expect(changed).not.toBe(unit);
    expect(unit.composition).toEqual(createArmyUnit(sternguard).composition);
    expect(unit.wargear).toBeUndefined();
  });

  it('leave `wargear` off when nothing is stored, also after the last pick goes', () => {
    const unit = createArmyUnit(sternguard);
    const picked = applyTypeItemChange(unit, VET, 'pyrecannon', 'add');
    expect(picked.wargear).toEqual({
      'sternguard-veteran-w-special-weapon': { 'weapon-option-pyrecannon': 1 },
    });
    const back = applyTypeItemChange(picked, VET, 'pyrecannon', 'remove');
    expect('wargear' in back).toBe(false);
    const moved = applyTypeItemChange(unit, VET, 'combi weapon', 'add');
    expect('wargear' in moved).toBe(false);
  });

  it('price: an item click keeps it, a header click reprices from the tiers', () => {
    const unit = createArmyUnit(sternguard);
    expect(unit.totalPoints).toBe(100);
    const item = applyTypeItemChange(unit, VET, 'combi weapon', 'add');
    expect(item.totalPoints).toBe(100);
    const header = applyTypeCountChange(item, VET, 1);
    expect(header.totalPoints).toBe(200);
    expect(header.totalPoints).toBe(calculateUnitPoints(header, header.selectedOptions));
  });

  it('leave a missingDatasheet stand-in and a unit without model groups as they are', () => {
    const stub: Unit = { ...createArmyUnit(sternguard), missingDatasheet: true };
    expect(getUnitTypeView(stub)).toEqual([]);
    expect(getUnitTypeWarnings(stub)).toEqual([]);
    expect(applyTypeItemChange(stub, VET, 'combi weapon', 'add')).toBe(stub);
    expect(applyTypeCountChange(stub, VET, 1)).toBe(stub);
    expect(applyTypeWargearChange(stub, 'sternguard-veteran-sergeant', 'x', 'select')).toBe(stub);
    const legacy: Unit = { ...sternguard, modelGroups: undefined };
    expect(getUnitTypeView(legacy)).toEqual([]);
    expect(applyTypeItemChange(legacy, VET, 'combi weapon', 'add')).toBe(legacy);
    expect(applyTypeCountChange(legacy, VET, 1)).toBe(legacy);
  });

  it('read the unit’s own normalised composition: a bare unit shows its minimum', () => {
    const bare: Unit = { ...sternguard, composition: undefined, wargear: undefined };
    expect(getUnitTypeView(bare).find((t) => t.id === VET)?.models).toBe(4);
    const next = applyTypeCountChange(bare, VET, 1);
    expect(next.composition?.['sternguard-veteran-w-bolt-rifle']).toBe(5);
  });

  it('never write into the shared datasheet', () => {
    const frozen = JSON.parse(JSON.stringify(sternguard)) as Unit;
    const deepFreeze = (value: unknown): void => {
      if (typeof value !== 'object' || value === null) return;
      Object.values(value).forEach(deepFreeze);
      Object.freeze(value);
    };
    deepFreeze(frozen);
    const unit = createArmyUnit(frozen);
    expect(() => {
      let current = applyTypeItemChange(unit, VET, 'pyrecannon', 'add');
      current = applyTypeCountChange(current, VET, 1);
      applyTypeWargearChange(
        current,
        'sternguard-veteran-sergeant',
        'melee-option-power-fist',
        'select'
      );
      getUnitTypeView(current);
      getUnitTypeWarnings(current);
    }).not.toThrow();
  });
});

/** One click on one model group's choice (`applyTypeWargearChange`). */
describe.runIf(HAS_REAL_DATA)('applyTypeWargearChange', { timeout: 30_000 }, () => {
  const SERGEANT = 'sternguard-veteran-sergeant';
  const HEAVY = 'battle-sister-w-special-or-heavy-weapon';
  let sternguard: Unit;
  let sisters: Unit;
  beforeAll(() => {
    sternguard = find('sternguard-veteran-squad');
    sisters = loadRealFactionSync('adepta-sororitas').find(
      (u) => u.id === 'battle-sisters-squad'
    ) as Unit;
  });

  it('stores a pick on a new unit object and leaves the original alone', () => {
    const unit = createArmyUnit(sternguard);
    const picked = applyTypeWargearChange(unit, SERGEANT, 'weapon-option-combi-weapon', 'select');
    expect(picked).not.toBe(unit);
    expect(picked.wargear).toEqual({ [SERGEANT]: { 'weapon-option-combi-weapon': 1 } });
    expect(unit.wargear).toBeUndefined();
    expect(picked.totalPoints).toBe(unit.totalPoints);
  });

  it('leaves `wargear` off the unit when the last pick is removed', () => {
    const unit = createArmyUnit(sternguard);
    const picked = applyTypeWargearChange(unit, SERGEANT, 'weapon-option-combi-weapon', 'select');
    const back = applyTypeWargearChange(picked, SERGEANT, 'weapon-option-combi-weapon', 'remove');
    expect('wargear' in back).toBe(false);
  });

  it('returns the same unit when the change is not possible', () => {
    const unit = createArmyUnit(sternguard);
    expect(applyTypeWargearChange(unit, SERGEANT, 'nope', 'add')).toBe(unit);
    expect(applyTypeWargearChange(unit, 'no-group', 'x', 'add')).toBe(unit);
    expect(applyTypeWargearChange(unit, SERGEANT, 'weapon-option-combi-weapon', 'remove')).toBe(
      unit
    );
    const stub: Unit = { ...unit, missingDatasheet: true };
    expect(applyTypeWargearChange(stub, SERGEANT, 'weapon-option-combi-weapon', 'select')).toBe(
      stub
    );
  });

  // The sisters' heavy weapon is on a loadout of a type with several, where the screen clicks by
  // item: this is the engine's click on the group (`changeWargear`).
  it('works from the unit’s own composition: a Battle Sisters unit seeded at its minimum has no heavy sister', () => {
    const select = (of: Unit) =>
      changeWargear(
        of,
        normalizeModelGroupComposition(of, of.composition),
        of.wargear,
        HEAVY,
        'weapon-meltagun',
        'select'
      );
    const unit = createArmyUnit(sisters);
    expect(select(unit)).toBe(unit.wargear);
    const withOne: Unit = {
      ...unit,
      composition: { ...unit.composition, 'battle-sister': 8, [HEAVY]: 1 },
    };
    expect(select(withOne)).toEqual({ [HEAVY]: { 'weapon-meltagun': 1 } });
  });
});

describe.runIf(HAS_REAL_DATA)('the per-group view of an army unit', { timeout: 30_000 }, () => {
  const viewOf = (unit: Unit) =>
    getWargearView(unit, normalizeModelGroupComposition(unit, unit.composition), unit.wargear);

  it('is empty for a stand-in, a unit without model groups, and a unit with nothing to choose', () => {
    const sternguard = find('sternguard-veteran-squad');
    expect(getUnitTypeView({ ...createArmyUnit(sternguard), missingDatasheet: true })).toEqual([]);
    expect(viewOf({ ...sternguard, modelGroups: undefined })).toEqual([]);
    const plain = loadRealFactionSync('space-marines').find(
      (u) =>
        u.modelGroups !== undefined &&
        Object.values(u.modelGroups).every(
          (g) => (g.wargearGroups ?? []).length === 0 && g.availableOptions.length === 0
        )
    ) as Unit;
    expect(viewOf(createArmyUnit(plain))).toEqual([]);
  });

  it('shows the Sternguard sergeant first, from the unit’s own composition', () => {
    const view = viewOf(createArmyUnit(find('sternguard-veteran-squad')));
    expect(view.map((v) => v.id)).toEqual(['sternguard-veteran-sergeant']);
  });
});

describe('applyTypeWargearChange with paid items (made-up unit)', () => {
  it('reprices when a paid option is taken and dropped', () => {
    const unit = createArmyUnit(paidUnit());
    const taken = applyTypeWargearChange(unit, CHIEF, 'star-blade', 'select');
    expect(taken.totalPoints).toBe((unit.totalPoints as number) + 15);
    const dropped = applyTypeWargearChange(taken, CHIEF, 'star-blade', 'remove');
    expect(dropped.totalPoints).toBe(unit.totalPoints);
  });

  it('reprices a paid default swapped away and back', () => {
    // The walkers are a type of several loadouts: the engine's click on the group, then the price.
    const click = (of: Unit, action: 'add' | 'remove'): Unit => {
      const composition = normalizeModelGroupComposition(of, of.composition);
      const wargear = changeWargear(of, composition, of.wargear, WALKER, 'flat-gun', action);
      const next: Unit = { ...of, wargear };
      next.totalPoints = calculateUnitPoints(next, next.selectedOptions);
      return next;
    };
    const unit = createArmyUnit(paidUnit());
    const swapped = click(unit, 'add');
    expect(swapped.totalPoints).toBe((unit.totalPoints as number) - 5);
    const back = click(swapped, 'remove');
    expect(back.totalPoints).toBe(unit.totalPoints);
  });

  it('charges each of several picks in one choice group', () => {
    let unit = createArmyUnit(paidUnit());
    ['bone-charm', 'bone-charm', 'salt-charm'].forEach((id) => {
      unit = applyTypeWargearChange(unit, CHIEF, id, 'add');
    });
    expect(unit.totalPoints).toBe(123 + 2 * 1 + 3);
  });
});

describe('malformed unit.wargear guards (task 27.30)', () => {
  const malformedInputs: unknown[] = [
    null,
    'bad',
    ['bad'],
    123,
    { [CHIEF]: null },
    { [CHIEF]: 'bad' },
    { [CHIEF]: { 'star-blade': null } },
    JSON.parse('{"__proto__":{"x":1}}'),
    { constructor: { x: 1 }, prototype: { x: 1 } },
  ];

  it('normalizes malformed wargear to undefined without throwing', () => {
    for (const bad of malformedInputs) {
      expect(normalizeWargearCounts(bad)).toBeUndefined();
    }
  });

  it('handles malformed unit.wargear safely across view, warnings, and click entry points', () => {
    for (const bad of malformedInputs) {
      const unit: Unit = { ...createArmyUnit(paidUnit()), wargear: bad as Unit['wargear'] };
      expect(() => getUnitTypeView(unit)).not.toThrow();
      expect(() => getUnitTypeWarnings(unit)).not.toThrow();
      expect(() => getUnitGearView(unit)).not.toThrow();
      expect(() =>
        getWargearView(unit, normalizeModelGroupComposition(unit, unit.composition), unit.wargear)
      ).not.toThrow();
      expect(() =>
        changeWargear(
          unit,
          normalizeModelGroupComposition(unit, unit.composition),
          unit.wargear,
          CHIEF,
          'star-blade',
          'select'
        )
      ).not.toThrow();

      const updated = applyTypeWargearChange(unit, CHIEF, 'star-blade', 'select');
      expect(updated.wargear).toEqual({ [CHIEF]: { 'star-blade': 1 } });

      // Removing the pick leaves `wargear` absent rather than keeping the malformed value.
      const cleared = applyTypeWargearChange(updated, CHIEF, 'star-blade', 'remove');
      expect('wargear' in cleared).toBe(false);
    }
  });
});

describe('describeRemovedPicks counts and deduplication (Note 7)', () => {
  it('combines overlapping weapon across withModel and takenOff with a total count', () => {
    expect(
      describeRemovedPicks(['Meltagun'], ['Meltagun'], {
        withModel: { meltagun: 1 },
        takenOff: { meltagun: 1 },
      })
    ).toBe('Removed: Meltagun (2).');
    expect(describeRemovedPicks(['Meltagun', 'Flamer'], ['Meltagun'])).toBe(
      'Removed: Meltagun (2), Flamer.'
    );
  });

  it('includes counts when multiple copies are removed within one sentence', () => {
    expect(
      describeRemovedPicks(['Meltagun'], [], {
        withModel: {},
        takenOff: { meltagun: 2 },
      })
    ).toBe('Removed, no longer possible: Meltagun (2).');
  });

  it('keeps separate sentences when no weapon overlaps', () => {
    expect(describeRemovedPicks(['Flamer'], ['Melta'])).toBe(
      'Removed with the model: Melta. Removed, no longer possible: Flamer.'
    );
  });

  it('Finding 3: does not double-count duplicate names when counts owns the key', () => {
    expect(
      describeRemovedPicks(['Meltagun', 'Meltagun'], [], {
        takenOff: { meltagun: 2 },
        withModel: {},
      })
    ).toBe('Removed, no longer possible: Meltagun (2).');
  });

  it('Finding 3: skips items whose owned count is invalid (0, negative, NaN, Infinity, or non-integer)', () => {
    for (const badCount of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1.5, 0.5]) {
      expect(
        describeRemovedPicks(['Meltagun'], [], {
          takenOff: { meltagun: badCount },
          withModel: {},
        })
      ).toBeNull();
    }
  });

  it('Finding 3: ignores prototype keys when reading counts', () => {
    expect(
      describeRemovedPicks(['toString', 'toString'], [], {
        takenOff: {},
        withModel: {},
      })
    ).toBe('Removed, no longer possible: toString (2).');
    expect(
      describeRemovedPicks(['constructor'], [], {
        takenOff: {},
        withModel: {},
      })
    ).toBe('Removed, no longer possible: constructor.');
  });
});

describe.runIf(HAS_REAL_DATA)('Broadside shared-cap group metadata (Note 6)', () => {
  it('reports shared cap usage from Secondary Weapons on Support Systems (0-2)', () => {
    const raw = (loadRealFactionSync('t-au-empire') as Unit[]).find(
      (u) => u.id === 'broadside-battlesuits'
    ) as Unit;
    let unit = createArmyUnit(raw);
    unit = applyTypeWargearChange(
      unit,
      'broadside-shasvre',
      'support-systems-0-2-weapon-support-system',
      'add'
    );
    unit = applyTypeWargearChange(
      unit,
      'broadside-shasvre',
      'secondary-weapons-twin-plasma-rifle',
      'select'
    );
    const vre = getUnitTypeView(unit).find((v) => v.id === 'broadside-shasvre')!;
    const support = vre.groups!.find((g) => g.id === 'support-systems-0-2')!;
    expect(support.sharedLimit).toEqual({
      name: "Broadside Shas'vre support & secondary",
      count: 2,
      max: 2,
      otherCount: 1,
      otherGroups: ['Secondary Weapons'],
    });
  });
});
