import { describe, expect, it } from 'vitest';

import type { ModelGroup, Unit, WargearChoiceGroup, WargearOption } from '@/types/army';
import { collectFindings, introducesUnpicked, introducesViolation } from './typeFindings';
import type { Finding } from './typeFindings';
import { normalizeStoredUnit } from './unitNormalize';
import { applyTypeCountChange, getUnitTypeWarnings } from './unitTypeWargear';
import { createArmyUnit } from './unitUtils';
import { getUnitWarnings } from './unitWarnings';

const over = (groupId: string, count: number, limit: number): Finding => ({
  kind: 'modelsOver',
  groupId,
  count,
  limit,
});
const under = (groupId: string, count: number, limit: number): Finding => ({
  kind: 'modelsUnder',
  groupId,
  count,
  limit,
});
const choose = (groupId: string, missing: number, choiceGroupId = 'weapon'): Finding => ({
  kind: 'choose',
  groupId,
  choiceGroupId,
  missing,
});
const groupOver = (groupId: string, total: number, limit: number): Finding => ({
  kind: 'groupOver',
  groupId,
  choiceGroupId: 'weapon',
  total,
  limit,
});
const optionOver = (groupId: string, optionId: string, count: number, limit: number): Finding => ({
  kind: 'optionOver',
  groupId,
  optionId,
  count,
  limit,
});
const unitOver = (optionId: string, count: number, limit: number): Finding => ({
  kind: 'unitOptionOver',
  optionId,
  count,
  limit,
});

describe('introducesViolation', () => {
  it('allows no change, an empty state and a state that got better', () => {
    expect(introducesViolation([], [])).toBe(false);
    expect(introducesViolation([over('a', 3, 2)], [over('a', 3, 2)])).toBe(false);
    expect(introducesViolation([over('a', 3, 2)], [])).toBe(false);
  });

  it('allows a violation that shrinks', () => {
    expect(introducesViolation([over('a', 5, 2)], [over('a', 3, 2)])).toBe(false);
    expect(introducesViolation([under('a', 1, 4)], [under('a', 3, 4)])).toBe(false);
  });

  it('refuses a violation that grows, over or under', () => {
    expect(introducesViolation([over('a', 3, 2)], [over('a', 4, 2)])).toBe(true);
    expect(introducesViolation([under('a', 3, 4)], [under('a', 2, 4)])).toBe(true);
    // The limit moving counts as well as the count: 3 over 2 became 3 over 1.
    expect(introducesViolation([over('a', 3, 2)], [over('a', 3, 1)])).toBe(true);
  });

  it('refuses a new violation of any kind', () => {
    expect(introducesViolation([], [over('a', 3, 2)])).toBe(true);
    expect(introducesViolation([], [under('a', 0, 1)])).toBe(true);
    expect(introducesViolation([], [groupOver('a', 2, 1)])).toBe(true);
    expect(introducesViolation([], [optionOver('a', 'x', 2, 1)])).toBe(true);
    expect(introducesViolation([], [unitOver('x', 2, 1)])).toBe(true);
    // Another group's violation is a new one even when this group's shrank.
    expect(introducesViolation([over('a', 5, 2)], [over('a', 3, 2), over('b', 2, 1)])).toBe(true);
  });

  it('keeps each key apart: two groups never net out', () => {
    expect(introducesViolation([over('a', 3, 2), over('b', 2, 1)], [over('a', 2, 2)])).toBe(false);
    expect(
      introducesViolation([over('a', 4, 2), over('b', 2, 1)], [over('a', 2, 2), over('b', 4, 1)])
    ).toBe(true);
    expect(introducesViolation([optionOver('a', 'x', 2, 1)], [optionOver('a', 'y', 2, 1)])).toBe(
      true
    );
  });

  it('does not count an unpicked choice as a limit violation', () => {
    expect(introducesViolation([], [choose('a', 2)])).toBe(false);
  });
});

describe('introducesUnpicked', () => {
  it('refuses a required choice newly unpicked, and one that grows (1 missing to 2)', () => {
    expect(introducesUnpicked([], [choose('a', 1)])).toBe(true);
    expect(introducesUnpicked([choose('a', 1)], [choose('a', 2)])).toBe(true);
    expect(introducesUnpicked([choose('a', 1)], [choose('a', 1), choose('b', 1)])).toBe(true);
    expect(introducesUnpicked([choose('a', 1)], [choose('a', 1, 'melee')])).toBe(true);
  });

  it('allows one that stays, shrinks or goes', () => {
    expect(introducesUnpicked([choose('a', 2)], [choose('a', 2)])).toBe(false);
    expect(introducesUnpicked([choose('a', 2)], [choose('a', 1)])).toBe(false);
    expect(introducesUnpicked([choose('a', 2)], [])).toBe(false);
    expect(introducesUnpicked([], [])).toBe(false);
  });

  it('ignores limit violations', () => {
    expect(introducesUnpicked([], [over('a', 3, 2), groupOver('a', 2, 1)])).toBe(false);
  });
});

describe('collectFindings on a fixture', () => {
  const STATS = {
    movement: 6,
    toughness: 4,
    save: '3+',
    wounds: 2,
    leadership: '6+',
    objectiveControl: 1,
  };
  const options: WargearOption[] = ['a', 'b'].map((id) => ({
    id,
    description: id,
    name: id.toUpperCase(),
    groupId: 'weapon',
  }));
  const group: WargearChoiceGroup = {
    id: 'weapon',
    name: 'Weapon',
    min: 1,
    max: 1,
    defaultOptionIds: [],
  };
  const trooper: ModelGroup = {
    id: 'trooper',
    name: 'Trooper',
    category: 'follower',
    stats: STATS,
    minQuantity: 1,
    maxQuantity: 3,
    availableOptions: options,
    equippedWargear: [],
    wargearGroups: [group],
    typeId: 'trooper',
    typeName: 'Trooper',
  };
  const unit: Unit = {
    id: 'fixture',
    name: 'Fixture',
    faction: 'Test',
    role: 'TROOPS',
    basePoints: 10,
    stats: STATS,
    options: [],
    weapons: [],
    abilities: [],
    modelGroups: { trooper },
  };

  it('reports every kind and nothing for a legal state', () => {
    expect(collectFindings(unit, { trooper: 2 }, { trooper: { a: 1, b: 1 } })).toEqual([]);
    // One pick per model is within the group's cap of 1 per model; only the count is over.
    expect(collectFindings(unit, { trooper: 5 }, { trooper: { a: 5 } })).toEqual([
      over('trooper', 5, 3),
    ]);
    expect(collectFindings(unit, { trooper: 2 }, { trooper: { a: 3 } })).toEqual([
      groupOver('trooper', 3, 2),
    ]);
    expect(collectFindings(unit, { trooper: 0 }, undefined)).toEqual([under('trooper', 0, 1)]);
    expect(collectFindings(unit, { trooper: 2 }, undefined)).toEqual([choose('trooper', 2)]);
  });

  it('the boundary of each judge on real findings: one more pick is a worse group', () => {
    const before = collectFindings(unit, { trooper: 3 }, { trooper: { a: 4 } });
    const same = collectFindings(unit, { trooper: 3 }, { trooper: { a: 4 } });
    const worse = collectFindings(unit, { trooper: 3 }, { trooper: { a: 5 } });
    const better = collectFindings(unit, { trooper: 3 }, { trooper: { a: 3 } });
    expect(introducesViolation(before, same)).toBe(false);
    expect(introducesViolation(before, worse)).toBe(true);
    expect(introducesViolation(before, better)).toBe(false);
    const unpicked = collectFindings(unit, { trooper: 3 }, { trooper: { a: 1 } });
    const more = collectFindings(unit, { trooper: 3 }, undefined);
    expect(introducesUnpicked(unpicked, more)).toBe(true);
    expect(introducesUnpicked(more, unpicked)).toBe(false);
  });
});

describe('tiers and the size ceiling (task 21.00)', () => {
  const STATS = {
    movement: 6,
    toughness: 4,
    save: '3+',
    wounds: 2,
    leadership: '6+',
    objectiveControl: 1,
  };
  const group = (
    id: string,
    typeId: string,
    maxQuantity: number,
    limitModifiers?: ModelGroup['limitModifiers']
  ): ModelGroup => ({
    id,
    name: id,
    category: 'follower',
    stats: STATS,
    minQuantity: 0,
    maxQuantity,
    availableOptions: [],
    equippedWargear: [],
    typeId,
    typeName: typeId,
    ...(limitModifiers ? { limitModifiers } : {}),
  });
  /** Made-up: two loadouts of one type share a limit of 4; up to 9 others. */
  const sheet: Unit = {
    id: 'shared',
    name: 'Shared',
    faction: 'Test',
    role: 'TROOPS',
    basePoints: 10,
    stats: STATS,
    options: [],
    weapons: [],
    abilities: [],
    modelGroups: {
      plain: group('plain', 'guard', 4, [
        {
          field: 'max',
          op: 'add',
          value: -1,
          perCount: { kind: 'models', modelGroupIds: ['heavy'] },
        },
      ]),
      heavy: group('heavy', 'guard', 4),
      other: group('other', 'other', 9),
    },
    // A tier with four of `plain`: it must not excuse four of them beside a heavy.
    pointTiers: [
      { composition: { plain: 4, heavy: 0, other: 1 }, points: 10 },
      { composition: { plain: 4, heavy: 0, other: 6 }, points: 20 },
    ],
  };
  const at = (composition: Record<string, number>): Unit => ({
    ...createArmyUnit(sheet),
    composition,
  });
  const guards = (unit: Unit): number => unit.composition!.plain + unit.composition!.heavy;

  it('finds a count over its limit although a tier holds that many', () => {
    const unit = at({ plain: 4, heavy: 1, other: 0 });
    expect(collectFindings(unit, unit.composition!, undefined)).toEqual([over('plain', 4, 3)]);
    expect(getUnitWarnings(unit)).toEqual(['plain: 4 models, over its limit of 3']);
  });

  it('refuses a header click past a limit two loadouts share', () => {
    let unit = at({ plain: 4, heavy: 0, other: 1 });
    unit = applyTypeCountChange(unit, 'guard', 1);
    expect(guards(unit)).toBe(4);
    expect(getUnitTypeWarnings(unit)).toEqual([]);
  });

  it('warns about a unit above its largest size, keeps it at load and lets it shrink only', () => {
    const stored = at({ plain: 4, heavy: 0, other: 8 });
    expect(collectFindings(stored, stored.composition!, undefined)).toEqual([
      { kind: 'totalOver', count: 12, limit: 10 },
    ]);
    const loaded = normalizeStoredUnit(stored);
    expect(loaded.composition).toEqual(stored.composition);
    expect(getUnitTypeWarnings(loaded)).toEqual(['Unit: 12 models, over its limit of 10']);
    expect(applyTypeCountChange(loaded, 'other', 1).composition).toEqual(stored.composition);
    expect(applyTypeCountChange(loaded, 'other', -1).composition!.other).toBe(7);
  });

  it('judges a total further over the ceiling as worse, and one nearer as no worse', () => {
    const totalOver = (count: number): Finding => ({ kind: 'totalOver', count, limit: 10 });
    expect(introducesViolation([totalOver(12)], [totalOver(13)])).toBe(true);
    expect(introducesViolation([totalOver(12)], [totalOver(11)])).toBe(false);
  });

  it('uses carrierCount for child groups (parentOptionId) in choose, groupOver, and optionOver', () => {
    const sheet: Unit = {
      id: 'bundle-findings',
      name: 'Bundle Findings',
      faction: 'Test',
      role: 'TROOPS',
      basePoints: 50,
      stats: STATS,
      options: [],
      weapons: [],
      abilities: [],
      modelGroups: {
        m: {
          id: 'm',
          name: 'Trooper',
          category: 'follower',
          stats: STATS,
          minQuantity: 1,
          maxQuantity: 5,
          equippedWargear: ['b1'],
          wargearGroups: [
            { id: 'outer', name: 'Outer', min: 1, max: 1, defaultOptionIds: ['b1'] },
            { id: 'sub', name: 'Sub', min: 1, max: 1, defaultOptionIds: [], parentOptionId: 'b2' },
          ],
          availableOptions: [
            { id: 'b1', name: 'B1', groupId: 'outer', description: 'B1' },
            { id: 'b2', name: 'B2', groupId: 'outer', description: 'B2' },
            { id: 'c1', name: 'C1', groupId: 'sub', description: 'C1', max: 1 },
          ],
          typeId: 'm',
          typeName: 'Trooper',
        },
      },
      pointTiers: [{ composition: { m: 2 }, points: 50 }],
    };
    // Inactive child group (carriers = 0) produces no choose warning even at 2 models.
    expect(collectFindings(sheet, { m: 2 }, undefined)).toEqual([]);
    // Picking 1 b2 -> carriers = 1 -> requires 1 pick in sub.
    expect(collectFindings(sheet, { m: 2 }, { m: { b2: 1 } })).toEqual([
      { kind: 'choose', groupId: 'm', choiceGroupId: 'sub', missing: 1 },
    ]);
    // 2 copies of c1 with only 1 b2 -> groupOver and optionOver at limit 1 (not 2 models).
    expect(collectFindings(sheet, { m: 2 }, { m: { b2: 1, c1: 2 } })).toEqual([
      { kind: 'groupOver', groupId: 'm', choiceGroupId: 'sub', total: 2, limit: 1 },
      { kind: 'optionOver', groupId: 'm', optionId: 'c1', count: 2, limit: 1 },
    ]);
  });
});
