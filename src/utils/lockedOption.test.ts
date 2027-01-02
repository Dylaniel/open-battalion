import { describe, expect, it } from 'vitest';

import type { Army, ModelGroup, Unit, WargearOption } from '@/types/army';
import { parseAndValidateArmyJson, serializeArmy } from './armyIO';
import { buildRosterIndex, hydrateUnit, toStoredUnit } from './storedArmyHydration';
import { findRealUnit, HAS_REAL_DATA, loadRealFactionSync } from './testRealData';
import {
  applyTypeItemChange,
  applyTypeWargearChange,
  getUnitTypeView,
  getUnitTypeWarnings,
} from './unitTypeWargear';
import { createArmyUnit, normalizeModelGroupComposition } from './unitUtils';
import { getWargearView } from './wargearSelection';

/* Task 21.24: an option capped at 0 is kept for saved armies and offered to nobody else. */

const stats = {
  movement: 6,
  toughness: 4,
  save: '3+',
  wounds: 2,
  leadership: '6+',
  objectiveControl: 2,
};

const option = (id: string, name: string, max?: number): WargearOption => ({
  id,
  name,
  description: name,
  groupId: 'helpers',
  ...(max === undefined ? {} : { max }),
});

const group = (id: string, typeId: string, min: number, max: number): ModelGroup => ({
  id,
  name: id,
  category: 'follower',
  stats,
  minQuantity: min,
  maxQuantity: max,
  equippedWargear: ['test-gun'],
  wargearNames: { 'test-gun': 'Test gun' },
  wargearGroups: [{ id: 'helpers', name: 'Helpers', min: 0, max: 2, defaultOptionIds: [] }],
  availableOptions: [option('kept', 'Kept helper'), option('locked', 'Locked helper', 0)],
  typeId,
  typeName: typeId,
});

/** A squad of three to five and a single chief, each offered two helpers, one of them locked. */
const sheet: Unit = {
  id: 'test-squad',
  name: 'Test Squad',
  faction: 'Orks',
  role: 'TROOPS',
  basePoints: 50,
  stats,
  options: [],
  weapons: [],
  abilities: [],
  modelGroups: { squad: group('squad', 'squad', 3, 5), chief: group('chief', 'chief', 1, 1) },
  pointTiers: [{ points: 50, composition: { squad: 3, chief: 1 } }],
};

const saved = (): Unit => ({
  ...createArmyUnit(sheet),
  wargear: { squad: { locked: 1 }, chief: { locked: 1 } },
});

/** What the screen lists for a type: its items and its one-model groups' options. */
const rows = (unit: Unit, typeId: string) => {
  const view = getUnitTypeView(unit).find((t) => t.id === typeId);
  if (view === undefined) throw new Error('no type ' + typeId);
  return [...view.items, ...(view.groups ?? []).flatMap((g) => g.options)];
};

const row = (unit: Unit, typeId: string, name: string) =>
  rows(unit, typeId).find((r) => r.name === name);

describe('an option capped at 0 (task 21.24)', () => {
  it('is not offered on a new unit, by either view', () => {
    const unit = createArmyUnit(sheet);
    ['squad', 'chief'].forEach((typeId) => {
      expect(row(unit, typeId, 'Locked helper')).toBeUndefined();
      expect(row(unit, typeId, 'Kept helper')?.canAdd).toBe(true);
    });
    const composition = normalizeModelGroupComposition(unit, unit.composition);
    const offered = getWargearView(unit, composition, unit.wargear).flatMap((m) =>
      m.groups.flatMap((g) => g.options.map((o) => o.id))
    );
    expect(offered).toEqual(['kept', 'kept']);
  });

  it('cannot be picked', () => {
    const unit = createArmyUnit(sheet);
    expect(applyTypeItemChange(unit, 'squad', 'locked helper', 'add')).toBe(unit);
    expect(applyTypeWargearChange(unit, 'chief', 'locked', 'add')).toBe(unit);
    expect(applyTypeWargearChange(unit, 'chief', 'locked', 'select')).toBe(unit);
  });

  it('keeps a saved pick: shown, warned, not addable, removable', () => {
    const unit = saved();
    expect(getUnitTypeWarnings(unit)).toEqual([
      'squad: Locked helper 1, over its limit of 0',
      'chief: Locked helper 1, over its limit of 0',
    ]);
    ['squad', 'chief'].forEach((typeId) => {
      expect(row(unit, typeId, 'Locked helper')).toMatchObject({
        count: 1,
        canAdd: false,
        canRemove: true,
      });
    });
    const without = applyTypeWargearChange(
      applyTypeItemChange(unit, 'squad', 'locked helper', 'remove'),
      'chief',
      'locked',
      'remove'
    );
    expect(without.wargear).toBeUndefined();
    expect(getUnitTypeWarnings(without)).toEqual([]);
    expect(row(without, 'squad', 'Locked helper')).toBeUndefined();
  });

  it('comes back unchanged from storage and from export and import', () => {
    const unit = saved();
    const stored = { ...toStoredUnit(unit), roster: unit.faction };
    expect(hydrateUnit(stored, buildRosterIndex([sheet]), 'battleline').unit.wargear).toEqual(
      unit.wargear
    );
    const army: Army = {
      id: 'a',
      armyName: 'Test',
      edition: '10th',
      faction: 'Orks',
      detachment: 'Test',
      points: 0,
      characters: [],
      battleline: [unit],
      dedicatedTransports: [],
      otherDatasheets: [],
      alliedUnits: [],
    };
    const result = parseAndValidateArmyJson(serializeArmy(army));
    expect(result.ok && result.army.battleline[0].wargear).toEqual(unit.wargear);
  });
});

describe.runIf(HAS_REAL_DATA)("a T'au drone print does not give (task 21.24)", () => {
  const added = (): Unit =>
    createArmyUnit(findRealUnit(loadRealFactionSync('t-au-empire'), 'cadre-fireblade'));

  it('is not offered to a new unit, while a saved one stays and is warned', () => {
    const unit = added();
    const names = rows(unit, 'cadre-fireblade').map((r) => r.name);
    expect(names).toContain('Gun Drone');
    expect(names).not.toContain('Missile Drone');
    expect(names).not.toContain('Guardian Drone');
    const held: Unit = {
      ...unit,
      wargear: { 'cadre-fireblade': { 'drones-0-2-missile-drone': 1 } },
    };
    expect(getUnitTypeWarnings(held)).toEqual([
      'Cadre Fireblade: Missile Drone 1, over its limit of 0',
    ]);
    expect(row(held, 'cadre-fireblade', 'Missile Drone')).toMatchObject({
      count: 1,
      canAdd: false,
      canRemove: true,
    });
  });
});
