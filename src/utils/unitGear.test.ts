import { describe, expect, it } from 'vitest';
import type { ModelGroup, Unit } from '@/types/army';
import { resolveUnit } from './resolveUnit';
import { changeTypeCount } from './typeWargear';
import {
  buildUnitGearView,
  changeUnitWargear,
  collectUnitGearFindings,
  effectiveUnitWargear,
  formatUnitGearWarning,
  stripRedundantUnitDefaults,
} from './unitGear';
import { applyUnitGearChange, getUnitGearView, getUnitTypeWarnings } from './unitTypeWargear';
import { createArmyUnit } from './unitUtils';

/** The unit-level gear findings of a unit in `composition`, in the screen's words. */
const gearWarnings = (
  unit: Parameters<typeof formatUnitGearWarning>[0] & Pick<Unit, 'unitWargear'>,
  composition: Record<string, number>
): string[] =>
  collectUnitGearFindings(unit, composition, {}, unit.unitWargear).map((f) =>
    formatUnitGearWarning(unit, f)
  );

const STATS = {
  movement: 6,
  toughness: 4,
  save: '4+',
  wounds: 1,
  leadership: '7+',
  objectiveControl: 1,
};

const makeGroup = (id: string, min: number, max: number): ModelGroup => ({
  id,
  name: id,
  category: 'follower',
  stats: STATS,
  minQuantity: min,
  maxQuantity: max,
  typeId: 'trooper',
  typeName: 'Trooper',
  availableOptions: [],
  equippedWargear: ['rifle'],
  wargearNames: { rifle: 'Rifle' },
});

const makeUnit = (overrides: Partial<Unit> = {}): Unit => ({
  id: 'test-squad',
  name: 'Test Squad',
  faction: 'Test',
  role: 'TROOPS',
  basePoints: 50,
  stats: STATS,
  options: [],
  weapons: [],
  abilities: [],
  modelGroups: { trooper: makeGroup('trooper', 5, 20) },
  pointTiers: [
    { composition: { trooper: 5 }, points: 50 },
    { composition: { trooper: 10 }, points: 100 },
    { composition: { trooper: 20 }, points: 200 },
  ],
  ...overrides,
});

describe('unitGear engine (task 21.22)', () => {
  it('switches between select and counter dynamically when effective cap > 1 (Harness / Icon pattern)', () => {
    const sheet = makeUnit({
      unitWargearGroups: [
        {
          id: 'harness',
          name: 'Harness',
          min: 0,
          max: 1,
          defaultOptionIds: [],
          limitModifiers: [
            {
              field: 'max',
              op: 'add',
              value: 1,
              when: { count: { kind: 'models' }, op: 'equalTo', value: 10 },
            },
          ],
        },
      ],
      unitWargearOptions: [
        { id: 'harness', description: 'Wargear: Harness', name: 'Harness', groupId: 'harness' },
      ],
    });
    const at5 = createArmyUnit(sheet);
    expect(getUnitGearView(at5)[0]).toMatchObject({ kind: 'select', limit: 1, unavailable: false });

    const at10 = { ...at5, composition: { trooper: 10 } };
    expect(getUnitGearView(at10)[0]).toMatchObject({ kind: 'counter', limit: 2, total: 0 });

    const added1 = applyUnitGearChange(at10, 'harness', 'add');
    const added2 = applyUnitGearChange(added1, 'harness', 'add');
    expect(added2.unitWargear).toEqual({ harness: 2 });
    // Refused at cap 2
    expect(applyUnitGearChange(added2, 'harness', 'add')).toBe(added2);
  });

  it('marks groups unavailable when effective cap is 0 (Ratlings pattern) and keeps them visible', () => {
    const sheet = makeUnit({
      unitWargearGroups: [
        {
          id: 'gear',
          name: 'Demolition Gear',
          min: 0,
          max: 1,
          defaultOptionIds: [],
          limitModifiers: [
            {
              field: 'max',
              op: 'set',
              value: 0,
              when: { count: { kind: 'models' }, op: 'lessThan', value: 10 },
            },
          ],
        },
      ],
      unitWargearOptions: [
        {
          id: 'gear',
          description: 'Wargear: Demolition Gear',
          name: 'Demolition Gear',
          groupId: 'gear',
        },
      ],
    });
    const at5 = createArmyUnit(sheet);
    expect(getUnitGearView(at5)).toHaveLength(1);
    expect(getUnitGearView(at5)[0]).toMatchObject({
      id: 'gear',
      kind: 'select',
      limit: 0,
      unavailable: true,
    });
    expect(getUnitGearView(at5)[0].options[0]).toMatchObject({ canAdd: false, canRemove: false });
    expect(applyUnitGearChange(at5, 'gear', 'select')).toBe(at5);

    const at10 = { ...at5, composition: { trooper: 10 } };
    expect(getUnitGearView(at10)[0].unavailable).toBe(false);
    const picked = applyUnitGearChange(at10, 'gear', 'select');
    expect(picked.unitWargear).toEqual({ gear: 1 });
    const removed = applyUnitGearChange(picked, 'gear', 'remove');
    expect(removed.unitWargear).toBeUndefined();
  });

  it('handles keyword choice swaps and emits Choose an allegiance warning once', () => {
    const sheet = makeUnit({
      unitWargearGroups: [
        {
          id: 'allegiance',
          name: 'Allegiance',
          min: 1,
          max: 1,
          defaultOptionIds: [],
          choiceKind: 'keyword',
        },
      ],
      unitWargearOptions: [
        {
          id: 'allegiance-alpha',
          description: 'Allegiance: Alpha',
          name: 'Alpha',
          groupId: 'allegiance',
          exclusiveWith: ['allegiance-beta'],
        },
        {
          id: 'allegiance-beta',
          description: 'Allegiance: Beta',
          name: 'Beta',
          groupId: 'allegiance',
          exclusiveWith: ['allegiance-alpha'],
        },
      ],
    });
    const unit = createArmyUnit(sheet);
    expect(gearWarnings(unit, unit.composition!)).toEqual(['Choose an allegiance']);
    expect(getUnitTypeWarnings(unit)).toEqual(['Choose an allegiance']);

    const alpha = applyUnitGearChange(unit, 'allegiance-alpha', 'select');
    expect(alpha.unitWargear).toEqual({ 'allegiance-alpha': 1 });
    expect(getUnitTypeWarnings(alpha)).toEqual([]);

    const beta = applyUnitGearChange(alpha, 'allegiance-beta', 'select');
    expect(beta.unitWargear).toEqual({ 'allegiance-beta': 1 });
    expect(getUnitGearView(beta)[0]).toMatchObject({
      choiceKind: 'keyword',
      kind: 'select',
      total: 1,
    });
  });

  it('takes a unit-level pick off when a smaller squad no longer allows it', () => {
    const sheet = makeUnit({
      unitWargearGroups: [
        {
          id: 'helper',
          name: 'Helper',
          min: 0,
          max: 2,
          defaultOptionIds: [],
          limitModifiers: [
            {
              field: 'max',
              op: 'add',
              value: -1,
              when: { count: { kind: 'models' }, op: 'lessThan', value: 10 },
            },
          ],
        },
      ],
      unitWargearOptions: [
        { id: 'helper', description: 'Wargear: Helper', name: 'Helper', groupId: 'helper' },
      ],
    });
    const at10 = {
      ...createArmyUnit(sheet),
      composition: { trooper: 10 },
      unitWargear: { helper: 2 },
    };
    const shrunk = changeTypeCount(
      at10,
      { composition: at10.composition!, wargear: at10.wargear },
      'trooper',
      -1
    );
    // The smaller squad allows one helper, so one comes off with the model (task 21.93).
    expect(shrunk.composition).toEqual({ trooper: 9 });
    expect(shrunk.unitWargear).toEqual({ helper: 1 });

    // Lowering helper to 1 allows shrinking 10 -> 9
    const lowered = applyUnitGearChange(at10, 'helper', 'remove');
    expect(lowered.unitWargear).toEqual({ helper: 1 });
    const shrunkOk = changeTypeCount(
      lowered,
      { composition: lowered.composition!, wargear: lowered.wargear },
      'trooper',
      -1
    );
    expect(shrunkOk.composition).toEqual({ trooper: 9 });

    // Over-limit state loaded from storage warns and allows further shrink
    const overLoaded = {
      ...createArmyUnit(sheet),
      composition: { trooper: 9 },
      unitWargear: { helper: 2 },
    };
    expect(getUnitTypeWarnings(overLoaded)).toEqual([
      'Unit: Helper has 2 chosen, over its limit of 1',
    ]);
    const shrunkOver = changeTypeCount(
      overLoaded,
      { composition: overLoaded.composition!, wargear: overLoaded.wargear },
      'trooper',
      -1
    );
    expect(shrunkOver.composition).toEqual({ trooper: 8 });
  });

  it('recalculates totalPoints and refuses on missingDatasheet and resolved units', () => {
    const sheet = makeUnit({
      unitWargearGroups: [{ id: 'charm', name: 'Charm', min: 0, max: 2, defaultOptionIds: [] }],
      unitWargearOptions: [
        { id: 'charm', description: 'Wargear: Charm', name: 'Charm', groupId: 'charm' },
      ],
      wargearPoints: { charm: 15 },
    });
    const unit = createArmyUnit(sheet);
    const updated = applyUnitGearChange(unit, 'charm', 'add');
    expect(updated.totalPoints).toBe(65);
    expect(applyUnitGearChange(updated, 'charm', 'remove').totalPoints).toBe(50);

    const stub: Unit = { ...unit, missingDatasheet: true };
    expect(getUnitGearView(stub)).toEqual([]);
    expect(applyUnitGearChange(stub, 'charm', 'add')).toBe(stub);

    const resolved = resolveUnit({ ...unit, crucible: true });
    expect(applyUnitGearChange(resolved, 'charm', 'add')).toBe(resolved);
  });

  it('handles effectiveUnitWargear, stripRedundantUnitDefaults, and optionOver warnings', () => {
    const sheet = makeUnit({
      unitWargearGroups: [
        { id: 'stance', name: 'Stance', min: 1, max: 1, defaultOptionIds: ['stance-a'] },
        { id: 'extra', name: 'Extra', min: 0, max: 2, defaultOptionIds: [] },
      ],
      unitWargearOptions: [
        { id: 'stance-a', description: 'Stance: A', name: 'A', groupId: 'stance' },
        { id: 'stance-b', description: 'Stance: B', name: 'B', groupId: 'stance' },
        { id: 'extra-1', description: 'Extra: One', name: 'One', groupId: 'extra', max: 1 },
      ],
    });
    expect(effectiveUnitWargear(sheet, undefined)).toEqual({ 'stance-a': 1 });
    expect(stripRedundantUnitDefaults(sheet, { 'stance-a': 1 })).toBeUndefined();
    expect(stripRedundantUnitDefaults(sheet, { 'stance-b': 1 })).toEqual({ 'stance-b': 1 });
    expect(changeUnitWargear(sheet, { trooper: 5 }, undefined, 'missing', 'add')).toBeUndefined();
    expect(
      buildUnitGearView({ ...sheet, unitWargear: { 'extra-1': 2 } }, { trooper: 5 })[1].total
    ).toBe(2);
    expect(gearWarnings({ ...sheet, unitWargear: { 'extra-1': 2 } }, { trooper: 5 })).toEqual([
      'Unit: One 2, over its limit of 1',
    ]);
  });
});
