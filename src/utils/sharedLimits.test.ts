import { describe, expect, it } from 'vitest';

import type { Army, LimitCount, LimitTest, SharedLimit, Unit } from '@/types/army';
import { evaluateSharedLimits, findSharedBreaches, readsModelsOnly } from './sharedLimits';
import { loadArmiesFromStorage, saveArmiesToStorage } from './storedArmies';
import { FakeStorage } from './fakeStorage';
import { getHeaderReasons, getItemReason } from './typeReasons';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  applyTypeWargearChange,
  getUnitTypeView,
  getUnitTypeWarnings,
} from './unitTypeWargear';
import { createArmyUnit } from './unitUtils';
import { getUnitWarnings } from './unitWarnings';
import { changeWargear, effectiveWargear } from './wargearSelection';
import type { WargearCounts } from './wargearSelection';
import {
  CHAMP,
  duel,
  onModels,
  onOptions,
  SARGE,
  SPECIALS,
  squad,
  SUIT,
  suits,
  TROOPER,
  TUBE,
} from './testSharedUnit';

const at = (sheet: Unit, composition: Record<string, number>, wargear?: WargearCounts): Unit => ({
  ...createArmyUnit(sheet),
  composition,
  ...(wargear ? { wargear } : {}),
});

const squadAt = (
  sheet: Unit,
  troopers: number,
  wargear?: WargearCounts,
  tubes = 0,
  sarges = 1
): Unit => at(sheet, { [SARGE]: sarges, [TROOPER]: troopers, [TUBE]: tubes }, wargear);

const ctxOf = (unit: Unit) => {
  const composition = unit.composition!;
  return { composition, wargear: effectiveWargear(unit, composition, unit.wargear) };
};

const view = (unit: Unit, typeId: string) => getUnitTypeView(unit, typeId)[0];
const item = (unit: Unit, typeId: string, key: string) =>
  view(unit, typeId).items.find((i) => i.key === key)!;
const headerReason = (unit: Unit, typeId: string) =>
  getHeaderReasons(unit, getUnitTypeView(unit))[typeId] ?? {};

const specials = (max = 2) => onOptions('specials', 'Flamer / Melta', SPECIALS, { max });

describe('readsModelsOnly', () => {
  const models: LimitCount = { kind: 'models' };
  const picks: LimitCount = { kind: 'option', refs: [] };
  const test: LimitTest = { count: models, op: 'atLeast', value: 1 };
  const pickTest: LimitTest = { count: picks, op: 'atLeast', value: 1 };
  const limit = (extra: Partial<SharedLimit>): SharedLimit => ({
    id: 'l',
    name: 'L',
    count: [models],
    max: 1,
    ...extra,
  });

  it('is true when the count and every modifier read models', () => {
    expect(readsModelsOnly(limit({}))).toBe(true);
    const modifier = { field: 'max', op: 'add', value: 1 } as const;
    const when = { all: [test, { any: [test] }] };
    expect(
      readsModelsOnly(limit({ limitModifiers: [{ ...modifier, when, perCount: models }] }))
    ).toBe(true);
  });

  it('is false when the count, a repeat or a nested condition reads picks', () => {
    const modifier = { field: 'max', op: 'add', value: 1 } as const;
    expect(readsModelsOnly(limit({ count: [models, picks] }))).toBe(false);
    expect(readsModelsOnly(limit({ limitModifiers: [{ ...modifier, perCount: picks }] }))).toBe(
      false
    );
    const when = { all: [test, { any: [pickTest] }] };
    expect(readsModelsOnly(limit({ limitModifiers: [{ ...modifier, when }] }))).toBe(false);
  });
});

describe('evaluateSharedLimits', () => {
  const only = (unit: Unit) => evaluateSharedLimits(unit, ctxOf(unit))[0];

  it('is empty for a unit with no shared limit', () => {
    expect(evaluateSharedLimits(squad(), ctxOf(squadAt(squad(), 4)))).toEqual([]);
    expect(evaluateSharedLimits(squad([]), ctxOf(squadAt(squad(), 4)))).toEqual([]);
  });

  it('sums one cap over several options and model groups', () => {
    const unit = squadAt(
      squad([specials()]),
      4,
      { [TROOPER]: { flamer: 1 }, [TUBE]: { melta: 1 } },
      1
    );
    expect(only(unit)).toEqual({
      id: 'specials',
      name: 'Flamer / Melta',
      count: 2,
      min: null,
      max: 2,
    });
  });

  it('counts the derived defaults', () => {
    const rifles = onOptions('rifles', 'Rifle', [`${TROOPER}:rifle`], { max: 9 });
    const unit = squadAt(squad([rifles]), 4, { [TROOPER]: { flamer: 1 } });
    expect(only(unit).count).toBe(3);
  });

  it('counts a ref listed twice twice', () => {
    const twice = onModels('twice', 'Tube', [TUBE, TUBE], { max: 9 });
    expect(only(squadAt(squad([twice]), 4, undefined, 2)).count).toBe(4);
  });

  it('steps a cap "for every N models"', () => {
    const limit = specials(1);
    limit.limitModifiers = [
      {
        field: 'max',
        op: 'set',
        value: 2,
        when: { count: { kind: 'models' }, op: 'atLeast', value: 10 },
      },
    ];
    expect(only(squadAt(squad([limit]), 8)).max).toBe(1);
    expect(only(squadAt(squad([limit]), 9)).max).toBe(2);
  });

  it('allows one per model on a multi-model type: 0 plus 1 per model', () => {
    const limit = specials(0);
    limit.limitModifiers = [
      { field: 'max', op: 'add', value: 1, perCount: { kind: 'models', modelGroupIds: [TROOPER] } },
    ];
    expect(only(squadAt(squad([limit]), 4)).max).toBe(4);
  });

  it('reports a shared minimum and an exclusion', () => {
    const duelAt = (wargear: WargearCounts, sheet: Unit) =>
      at(sheet, { [CHAMP]: 1, [TROOPER]: 4 }, wargear);
    const need = onModels('plain', 'Test Trooper / Tube', [TROOPER, TUBE], { min: 5 });
    const either = onOptions('either', 'Fist / Bomb', [`${CHAMP}:fist`, `${CHAMP}:bomb`], {
      max: 1,
    });
    const unit = duelAt(
      { [CHAMP]: { fist: 1, bomb: 1 } },
      duel([{ ...need, count: [{ kind: 'models', modelGroupIds: [TROOPER] }] }, either])
    );
    expect(findSharedBreaches(unit, ctxOf(unit))).toEqual([
      { kind: 'sharedUnder', limitId: 'plain', name: 'Test Trooper / Tube', count: 4, limit: 5 },
      { kind: 'sharedOver', limitId: 'either', name: 'Fist / Bomb', count: 2, limit: 1 },
    ]);
  });
});

describe('a click never creates or worsens a shared over', () => {
  const sheet = squad([specials()]);

  it('refuses an item "+" at the limit and allows it below', () => {
    const below = squadAt(sheet, 4, { [TROOPER]: { flamer: 1 } });
    expect(item(below, 'trooper', 'melta').canAdd).toBe(true);
    const full = applyTypeItemChange(below, 'trooper', 'melta', 'add');
    expect(full.wargear).toEqual({ [TROOPER]: { flamer: 1, melta: 1 } });
    expect(applyTypeItemChange(full, 'trooper', 'flamer', 'add')).toBe(full);
    const row = item(full, 'trooper', 'flamer');
    expect(getItemReason(row, 'add')).toBe('At its limit');
    // "-" always works towards the limit.
    expect(applyTypeItemChange(full, 'trooper', 'melta', 'remove').wargear).toEqual({
      [TROOPER]: { flamer: 1 },
    });
  });

  it('refuses an item "-" that puts a default back over a limit', () => {
    const rifles = onOptions('rifles', 'Rifle', [`${TROOPER}:rifle`], { max: 3 });
    const unit = squadAt(squad([rifles]), 4, { [TROOPER]: { flamer: 1 } });
    expect(applyTypeItemChange(unit, 'trooper', 'flamer', 'remove')).toBe(unit);
    const loose = squadAt(squad([{ ...rifles, max: 4 }]), 4, { [TROOPER]: { flamer: 1 } });
    expect(applyTypeItemChange(loose, 'trooper', 'flamer', 'remove')).not.toBe(loose);
  });

  it('refuses a move between loadouts at the limit', () => {
    const tube = onModels('tubes', 'Tube', [TUBE], { max: 1 });
    const unit = squadAt(squad([tube]), 4);
    const one = applyTypeItemChange(unit, 'trooper', 'tube', 'add');
    expect(one.composition).toMatchObject({ [TROOPER]: 3, [TUBE]: 1 });
    expect(applyTypeItemChange(one, 'trooper', 'tube', 'add')).toBe(one);
  });

  it('refuses a trade of defaults past the limit', () => {
    const cannons = onOptions('cannons', 'Cannon', [`${SUIT}:cannon`], { max: 4 });
    const unit = at(suits([cannons]), { [SUIT]: 3 });
    const four = applyTypeItemChange(unit, 'suit', 'cannon', 'add');
    expect(four).not.toBe(unit);
    expect(applyTypeItemChange(four, 'suit', 'cannon', 'add')).toBe(four);
  });

  it('gives a new model the other weapon where its default is one too many', () => {
    const cannons = onOptions('cannons', 'Cannon', [`${SUIT}:cannon`], { max: 3 });
    const unit = at(suits([cannons]), { [SUIT]: 3 });
    const four = applyTypeCountChange(unit, 'suit', 1);
    expect(four.composition).toEqual({ [SUIT]: 4 });
    expect(evaluateSharedLimits(four, ctxOf(four))[0].count).toBe(3);
  });

  it('refuses a header "+" that no weapon can make legal, and names the limit', () => {
    const unit = at(
      suits([
        onOptions('cannons', 'Cannon', [`${SUIT}:cannon`], { max: 3 }),
        onOptions('pods', 'Pod', [`${SUIT}:pod`], { max: 3 }),
      ]),
      { [SUIT]: 3 }
    );
    expect(applyTypeCountChange(unit, 'suit', 1)).toBe(unit);
    expect(headerReason(unit, 'suit').increase).toBe('Would put Cannon over its limit of 3');
  });

  it('judges one-model picks: radio, checkbox and replacing clicks', () => {
    const fist = onOptions(
      'fists',
      'Fist / Bomb / Flamer',
      [`${CHAMP}:fist`, `${CHAMP}:bomb`, `${TROOPER}:flamer`],
      {
        max: 1,
      }
    );
    const composition = { [CHAMP]: 1, [TROOPER]: 4 };
    const held = at(duel([fist]), composition, { [TROOPER]: { flamer: 1 } });
    expect(applyTypeWargearChange(held, 'champ', 'fist', 'select')).toBe(held);
    expect(applyTypeWargearChange(held, 'champ', 'bomb', 'add')).toBe(held);
    const fistOption = view(held, 'champ')
      .groups!.find((g) => g.id === 'blade')!
      .options.find((o) => o.id === 'fist')!;
    expect(fistOption.canAdd).toBe(false);
    const free = at(duel([fist]), composition);
    expect(applyTypeWargearChange(free, 'champ', 'fist', 'select').wargear).toEqual({
      [CHAMP]: { fist: 1 },
    });
    expect(applyTypeWargearChange(free, 'champ', 'bomb', 'add').wargear).toEqual({
      [CHAMP]: { bomb: 1 },
    });
  });

  it('allows a swap inside one shared set at its limit', () => {
    const either = onOptions('blades', 'Knife / Fist', [`${CHAMP}:knife`, `${CHAMP}:fist`], {
      max: 1,
    });
    const unit = at(duel([either]), { [CHAMP]: 1, [TROOPER]: 4 });
    const swapped = applyTypeWargearChange(unit, 'champ', 'fist', 'select');
    expect(swapped.wargear).toEqual({ [CHAMP]: { fist: 1 } });
    expect(applyTypeWargearChange(swapped, 'champ', 'knife', 'select').wargear).toBeUndefined();
  });

  it('refuses in changeWargear itself, and lets a caller judge later', () => {
    const unit = squadAt(sheet, 4, { [TROOPER]: { flamer: 1, melta: 1 } });
    const args = [unit, unit.composition!, unit.wargear, TROOPER, 'flamer', 'add'] as const;
    expect(changeWargear(...args)).toBe(unit.wargear);
    expect(changeWargear(...args, false)).toEqual({ [TROOPER]: { flamer: 2, melta: 1 } });
  });

  it('refuses a header "+" at a maximum of models', () => {
    const cap = onModels('plain', 'Test Trooper', [TROOPER, TUBE], { max: 5 });
    const below = squadAt(squad([cap]), 4);
    const five = applyTypeCountChange(below, 'trooper', 1);
    expect(five.composition![TROOPER]).toBe(5);
    expect(applyTypeCountChange(five, 'trooper', 1)).toBe(five);
    expect(headerReason(five, 'trooper').increase).toBe(
      'Would put Test Trooper over its limit of 5'
    );
  });

  it('takes a limited model on a "-" that lowers a cap below what is held', () => {
    const limit = specials(1);
    limit.limitModifiers = [
      {
        field: 'max',
        op: 'set',
        value: 2,
        when: { count: { kind: 'models' }, op: 'atLeast', value: 10 },
      },
    ];
    const two = squadAt(squad([limit]), 9, { [TROOPER]: { flamer: 2 } });
    const down = applyTypeCountChange(two, 'trooper', -1);
    expect(down.composition![TROOPER]).toBe(8);
    expect(down.wargear).toEqual({ [TROOPER]: { flamer: 1 } });
    expect(headerReason(two, 'trooper').decrease).toBeUndefined();
    const one = squadAt(squad([limit]), 9, { [TROOPER]: { flamer: 1 } });
    expect(applyTypeCountChange(one, 'trooper', -1).composition![TROOPER]).toBe(8);
  });
});

describe('missing is a warning, never a refusal', () => {
  const tubeAtEleven = onModels('tubes', 'Test Trooper w/ Tube', [TUBE], {
    limitModifiers: [
      {
        field: 'min',
        op: 'set',
        value: 1,
        when: { count: { kind: 'models' }, op: 'atLeast', value: 11 },
      },
    ],
    min: 0,
  });
  const sheet = squad([tubeAtEleven]);

  it('goes up past 10 models, is warned, can add what is missing, and comes back down', () => {
    let unit = squadAt(sheet, 4);
    for (let i = 0; i < 6; i += 1) unit = applyTypeCountChange(unit, 'trooper', 1);
    expect(unit.composition).toEqual({ [SARGE]: 1, [TROOPER]: 10, [TUBE]: 0 });
    expect(getUnitTypeWarnings(unit)).toEqual([
      'Test Sergeant: 1 models, below its minimum of 2',
      'Test Trooper w/ Tube: 0 in the unit, below its minimum of 1',
    ]);
    unit = applyTypeCountChange(unit, 'sarge', 1);
    unit = applyTypeItemChange(unit, 'trooper', 'tube', 'add');
    expect(unit.composition).toEqual({ [SARGE]: 2, [TROOPER]: 9, [TUBE]: 1 });
    expect(getUnitTypeWarnings(unit)).toEqual([]);
    for (let i = 0; i < 20; i += 1) unit = applyTypeCountChange(unit, 'trooper', 1);
    expect(Object.values(unit.composition!).reduce((a, b) => a + b)).toBe(20);
    // Down again: troopers first, then the tube and the second sergeant.
    for (let i = 0; i < 20; i += 1) unit = applyTypeCountChange(unit, 'trooper', -1);
    unit = applyTypeCountChange(unit, 'sarge', -1);
    unit = applyTypeItemChange(unit, 'trooper', 'tube', 'remove');
    for (let i = 0; i < 20; i += 1) unit = applyTypeCountChange(unit, 'trooper', -1);
    expect(unit.composition).toEqual({ [SARGE]: 1, [TROOPER]: 4, [TUBE]: 0 });
    expect(getUnitTypeWarnings(unit)).toEqual([]);
  });

  it('refuses a "-" that would take a shared minimum further under, and says so', () => {
    const need = onModels('plain', 'Test Trooper', [TROOPER], { min: 5 });
    const unit = squadAt(squad([need]), 5);
    expect(applyTypeCountChange(unit, 'trooper', -1)).toBe(unit);
    expect(headerReason(unit, 'trooper').decrease).toBe(
      'Would take Test Trooper below its minimum of 5'
    );
  });
});

describe('no click leaves a dead end', () => {
  const atTen = { count: { kind: 'models' }, op: 'atLeast', value: 10 } as const;
  /** A Trooper w/ Tube is allowed from 10 models only. */
  const lateTube = (limit: SharedLimit): Unit => {
    const sheet = squad([limit]);
    const groups = sheet.modelGroups!;
    const tube = {
      ...groups[TUBE],
      maxQuantity: 0,
      limitModifiers: [{ field: 'max' as const, op: 'set' as const, value: 6, when: atTen }],
    };
    return { ...sheet, modelGroups: { ...groups, [TUBE]: tube } };
  };
  const need = onModels('need', 'Tube', [TUBE], {});

  it('takes the required loadout model itself off, and lets the squad grow again', () => {
    const sheet = lateTube({
      ...need,
      limitModifiers: [{ field: 'min', op: 'set', value: 1, when: atTen }],
    });
    let unit = createArmyUnit(sheet);
    for (let i = 0; i < 5; i += 1) unit = applyTypeCountChange(unit, 'trooper', 1);
    expect(unit.composition).toEqual({ [SARGE]: 1, [TROOPER]: 8, [TUBE]: 1 });
    expect(item(unit, 'trooper', 'tube').canRemove).toBe(false);
    expect(headerReason(unit, 'trooper').decrease).toBeUndefined();
    unit = applyTypeCountChange(unit, 'trooper', -1);
    expect(unit.composition).toEqual({ [SARGE]: 1, [TROOPER]: 8, [TUBE]: 0 });
    for (let i = 0; i < 4; i += 1) unit = applyTypeCountChange(unit, 'trooper', -1);
    expect(unit.composition).toEqual({ [SARGE]: 1, [TROOPER]: 4, [TUBE]: 0 });
    for (let i = 0; i < 5; i += 1) unit = applyTypeCountChange(unit, 'trooper', 1);
    expect(unit.composition).toEqual({ [SARGE]: 1, [TROOPER]: 8, [TUBE]: 1 });
  });

  it('takes picks off with the model where a minimum falls with the size', () => {
    const flamers = onOptions('flamers', 'Flamer', [`${TROOPER}:flamer`], {});
    const sheet = squad([
      { ...flamers, limitModifiers: [{ field: 'min', op: 'set', value: 9, when: atTen }] },
    ]);
    const unit = squadAt(sheet, 9, { [TROOPER]: { flamer: 9 } });
    const down = applyTypeCountChange(unit, 'trooper', -1);
    expect(down.composition).toEqual({ [SARGE]: 1, [TROOPER]: 8, [TUBE]: 0 });
    expect(down.wargear).toEqual({ [TROOPER]: { flamer: 8 } });
  });

  it('does not ask to take off a swap that cannot come off', () => {
    // A limit that contradicts itself: a tube is required at a size that allows none.
    const unit = squadAt(lateTube({ ...need, min: 1 }), 8, undefined, 1);
    expect(item(unit, 'trooper', 'tube').canRemove).toBe(false);
    expect(applyTypeCountChange(unit, 'trooper', -1)).toBe(unit);
    expect(headerReason(unit, 'trooper').decrease).toBe(
      "Can't remove more with the current choices"
    );
  });
});

describe('a saved unit outside a shared limit', () => {
  const reload = async (sheet: Unit, unit: Unit): Promise<Unit> => {
    const storage = new FakeStorage();
    const army = {
      id: 'a',
      edition: '10th',
      armyName: 'Test',
      faction: 'Space Marines',
      detachment: '',
      points: 2000,
      characters: [],
      battleline: [{ ...unit, roster: 'Space Marines' }],
      dedicatedTransports: [],
      otherDatasheets: [],
      alliedUnits: [],
    } as unknown as Army;
    expect(saveArmiesToStorage(storage, [army])).toBeNull();
    const outcome = await loadArmiesFromStorage(storage, async () => [sheet]);
    expect(outcome.notice).toBeNull();
    return outcome.armies[0].battleline[0];
  };

  it('loads whole when over, warns once by name, and can be clicked down only', async () => {
    const sheet = squad([specials()]);
    const saved = squadAt(
      sheet,
      4,
      { [TROOPER]: { flamer: 2, melta: 1 }, [TUBE]: { melta: 1 } },
      1
    );
    let unit = await reload(sheet, saved);
    expect(unit.composition).toEqual(saved.composition);
    expect(unit.wargear).toEqual(saved.wargear);
    const line = 'Flamer / Melta: 4 in the unit, over its limit of 2 per unit';
    expect(getUnitTypeWarnings(unit)).toEqual([line]);
    expect(getUnitWarnings(unit)).toEqual([line]);
    expect(applyTypeItemChange(unit, 'trooper', 'flamer', 'add')).toBe(unit);
    unit = applyTypeItemChange(unit, 'trooper', 'flamer', 'remove');
    unit = applyTypeItemChange(unit, 'trooper', 'melta', 'remove');
    expect(getUnitTypeWarnings(unit)).toEqual([]);
  });

  it('loads whole when under and can be brought up', async () => {
    const need = onModels('tubes', 'Test Trooper w/ Tube', [TUBE], { min: 2 });
    const sheet = squad([need]);
    let unit = await reload(sheet, squadAt(sheet, 4));
    expect(getUnitTypeWarnings(unit)).toEqual([
      'Test Trooper w/ Tube: 0 in the unit, below its minimum of 2',
    ]);
    unit = applyTypeItemChange(unit, 'trooper', 'tube', 'add');
    unit = applyTypeItemChange(unit, 'trooper', 'tube', 'add');
    expect(getUnitTypeWarnings(unit)).toEqual([]);
  });
});
