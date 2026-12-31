import fs from 'node:fs';
import { runInNewContext } from 'node:vm';
import { beforeAll, describe, expect, it } from 'vitest';

import type {
  LimitModifier,
  LimitWhen,
  ModelGroup,
  Unit,
  WargearChoiceGroup,
  WargearOption,
} from '@/types/army';
import {
  changeWargear,
  defaultCopies,
  derivedDefaults,
  effectiveWargear,
  getWargearView,
  isFilledByDefaults,
  shiftStartPicks,
  startingWargear,
  stripRedundantDefaults,
} from './wargearSelection';
import type { WargearCounts, WargearSheet } from './wargearSelection';
import { buildRosterIndex, hydrateUnit, toStoredUnit } from './storedArmyHydration';
import { newShapeContext, sanitizeStoredUnit } from './storedArmyShape';
import { HAS_REAL_DATA, loadRealFactionSync, REAL_DATA_DIR } from './testRealData';
import { wargearFindings } from './testWargearFindings';

const STATS = {
  movement: 6,
  toughness: 4,
  save: '3+',
  wounds: 2,
  leadership: '6+',
  objectiveControl: 1,
};

const realUnit = (list: unknown, id: string): Unit => {
  const found = (list as Unit[]).find((u) => u.id === id);
  if (found === undefined) throw new Error(`no unit ${id}`);
  return found;
};

let sternguard: Unit;
let battleSisters: Unit;

beforeAll(() => {
  if (!HAS_REAL_DATA) return;
  sternguard = realUnit(loadRealFactionSync('space-marines'), 'sternguard-veteran-squad');
  battleSisters = realUnit(loadRealFactionSync('adepta-sororitas'), 'battle-sisters-squad');
});

/** Sternguard ids. */
const SERGEANT = 'sternguard-veteran-sergeant';
const SPECIAL = 'sternguard-veteran-w-special-weapon';
const BOLT_RIFLE = 'sternguard-veteran-w-bolt-rifle';
const COMBI = 'weapon-option-combi-weapon';
const SERGEANT_BOLT_RIFLE = 'weapon-option-sternguard-bolt-rifle';
const POWER_FIST = 'melee-option-power-fist';
const POWER_WEAPON = 'melee-option-power-weapon';

/** Battle Sisters ids. */
const HEAVY_SISTER = 'battle-sister-w-special-or-heavy-weapon';

const sternguardAt = (models: number, specials = 0): Record<string, number> => ({
  [SERGEANT]: 1,
  [BOLT_RIFLE]: models - 1 - specials,
  [SPECIAL]: specials,
  'sternguard-veteran-w-combi-weapon': 0,
});

const sistersWith = (heavy: number): Record<string, number> => ({
  'sister-superior': 1,
  'battle-sister': 9 - heavy,
  'battle-sister-w-simulacrum-imperialis': 0,
  [HEAVY_SISTER]: heavy,
  'battle-sister-w-special-weapon': 0,
});

/** A model group with one choice group of the given options, for the rules the real data can't show. */
const fixtureUnit = (
  group: Partial<WargearChoiceGroup>,
  options: Partial<WargearOption>[],
  modelGroup: Partial<ModelGroup> = {}
): Unit => {
  const full: WargearChoiceGroup = {
    id: 'g',
    name: 'Weapon',
    min: 1,
    max: 1,
    defaultOptionIds: [],
    ...group,
  };
  const mg: ModelGroup = {
    id: 'm',
    name: 'Model',
    category: 'follower',
    stats: STATS,
    minQuantity: 0,
    maxQuantity: 10,
    availableOptions: options.map((o) => ({
      id: 'x',
      description: 'x',
      groupId: full.id,
      ...o,
    })),
    equippedWargear: [],
    wargearGroups: [full],
    ...modelGroup,
  };
  return {
    id: 'fixture',
    name: 'Fixture',
    faction: 'Test',
    role: 'ELITES',
    basePoints: 10,
    stats: STATS,
    options: [],
    weapons: [],
    abilities: [],
    modelGroups: { m: mg },
  };
};

const opt = (id: string, extra: Partial<WargearOption> = {}): Partial<WargearOption> => ({
  id,
  description: id,
  name: id,
  ...extra,
});

describe('derived defaults', () => {
  it.runIf(HAS_REAL_DATA)('gives each model of the group one copy of its default', () => {
    expect(derivedDefaults(sternguard, sternguardAt(5), undefined)).toEqual({
      [SERGEANT]: { [SERGEANT_BOLT_RIFLE]: 1 },
    });
  });

  it('follows the model count', () => {
    const unit = fixtureUnit({ defaultOptionIds: ['a'] }, [opt('a'), opt('b')]);
    expect(derivedDefaults(unit, { m: 1 }, undefined)).toEqual({ m: { a: 1 } });
    expect(derivedDefaults(unit, { m: 4 }, undefined)).toEqual({ m: { a: 4 } });
    expect(derivedDefaults(unit, { m: 0 }, undefined)).toEqual({});
  });

  it('carries min copies of a single default when min is above 1', () => {
    const unit = fixtureUnit({ min: 2, max: 2, defaultOptionIds: ['a'] }, [opt('a'), opt('b')]);
    expect(derivedDefaults(unit, { m: 1 }, undefined)).toEqual({ m: { a: 2 } });
    expect(derivedDefaults(unit, { m: 3 }, undefined)).toEqual({ m: { a: 6 } });
  });

  it('carries one copy of each of several defaults', () => {
    const unit = fixtureUnit({ min: 2, max: 2, defaultOptionIds: ['a', 'b'] }, [
      opt('a'),
      opt('b'),
      opt('c'),
    ]);
    expect(derivedDefaults(unit, { m: 2 }, undefined)).toEqual({ m: { a: 2, b: 2 } });
  });

  it('does not carry more copies than the default option allows', () => {
    const group: Partial<WargearChoiceGroup> = { min: 2, max: 2, defaultOptionIds: ['a'] };
    const unit = fixtureUnit(group, [opt('a', { max: 1 }), opt('b')]);
    expect(
      defaultCopies({ id: 'g', name: 'g', min: 2, max: 2, defaultOptionIds: ['a'] }, [
        { id: 'a', description: 'a', max: 1 },
      ])
    ).toBe(1);
    expect(derivedDefaults(unit, { m: 1 }, undefined)).toEqual({ m: { a: 1 } });
    // The rest of the minimum is a choice the data does not name: it stays unpicked.
    expect(wargearFindings(unit, { m: 1 }, undefined)).toEqual([
      { kind: 'choose', groupId: 'm', choiceGroupId: 'g', missing: 1 },
    ]);
  });

  it.runIf(HAS_REAL_DATA)('has no default for a group without one', () => {
    expect(derivedDefaults(battleSisters, sistersWith(1), undefined)[HEAVY_SISTER]).toBeUndefined();
  });

  it('lets swapped-in picks displace the defaults, first default first', () => {
    const unit = fixtureUnit({ min: 2, max: 2, defaultOptionIds: ['a', 'b'] }, [
      opt('a'),
      opt('b'),
      opt('c'),
    ]);
    expect(effectiveWargear(unit, { m: 1 }, { m: { c: 1 } })).toEqual({ m: { b: 1, c: 1 } });
    expect(effectiveWargear(unit, { m: 1 }, { m: { c: 2 } })).toEqual({ m: { c: 2 } });
  });
});

describe.runIf(HAS_REAL_DATA)('effective wargear', () => {
  it('is the defaults plus the stored picks', () => {
    expect(
      effectiveWargear(sternguard, sternguardAt(5), { [SERGEANT]: { [POWER_FIST]: 1 } })
    ).toEqual({
      [SERGEANT]: { [SERGEANT_BOLT_RIFLE]: 1, [POWER_FIST]: 1 },
    });
  });

  it('drops a default that a pick replaced', () => {
    expect(effectiveWargear(sternguard, sternguardAt(5), { [SERGEANT]: { [COMBI]: 1 } })).toEqual({
      [SERGEANT]: { [COMBI]: 1 },
    });
  });

  it('counts nothing for a model group with no models, and restores its picks at 1 model', () => {
    const picks: WargearCounts = { [HEAVY_SISTER]: { 'weapon-meltagun': 1 } };
    expect(effectiveWargear(battleSisters, sistersWith(0), picks)[HEAVY_SISTER]).toBeUndefined();
    expect(effectiveWargear(battleSisters, sistersWith(1), picks)[HEAVY_SISTER]).toEqual({
      'weapon-meltagun': 1,
    });
    expect(getWargearView(battleSisters, sistersWith(0), picks).map((v) => v.id)).toEqual([
      'sister-superior',
    ]);
  });

  it('ignores ids the datasheet does not have and hostile counts', () => {
    const picks = {
      nope: { x: 1 },
      [SERGEANT]: { 'not-an-option': 3, [POWER_FIST]: -2, [POWER_WEAPON]: NaN },
    } as WargearCounts;
    expect(effectiveWargear(sternguard, sternguardAt(5), picks)).toEqual({
      [SERGEANT]: { [SERGEANT_BOLT_RIFLE]: 1 },
    });
  });
});

describe.runIf(HAS_REAL_DATA)('Sternguard Veteran Squad', () => {
  const view = (composition: Record<string, number>, picks?: WargearCounts) =>
    getWargearView(sternguard, composition, picks);

  it('shows the sergeant only, with the bolt rifle selected by default', () => {
    const sections = view(sternguardAt(5));
    expect(sections.map((s) => s.id)).toEqual([SERGEANT]);
    const weapon = sections[0].groups[0];
    expect(weapon.name).toBe('Weapon Option');
    expect(weapon.kind).toBe('select');
    expect(weapon.options.map((o) => [o.name, o.count])).toEqual([
      ['Combi-weapon', 0],
      ['Sternguard Bolt Rifle', 1],
    ]);
    // The carried bolt rifle is the group's default: not listed twice.
    expect(sections[0].defaultWargear).toEqual(['Sternguard Bolt Pistol', 'Close combat weapon']);
  });

  it('replaces the default when the combi-weapon is chosen, and back', () => {
    const picked = changeWargear(sternguard, sternguardAt(5), undefined, SERGEANT, COMBI, 'select');
    expect(picked).toEqual({ [SERGEANT]: { [COMBI]: 1 } });
    const back = changeWargear(
      sternguard,
      sternguardAt(5),
      picked,
      SERGEANT,
      SERGEANT_BOLT_RIFLE,
      'select'
    );
    expect(back).toBeUndefined();
  });

  it('makes the melee option unavailable once a combi-weapon is chosen', () => {
    const combi: WargearCounts = { [SERGEANT]: { [COMBI]: 1 } };
    const melee = view(sternguardAt(5), combi)[0].groups.find((g) => g.id === 'melee-option');
    expect(melee?.unavailable).toBe(true);
    expect(melee?.options.every((o) => !o.canAdd)).toBe(true);
    expect(changeWargear(sternguard, sternguardAt(5), combi, SERGEANT, POWER_FIST, 'select')).toBe(
      combi
    );
    // Before the combi-weapon, the melee option can be picked.
    const free = view(sternguardAt(5))[0].groups.find((g) => g.id === 'melee-option');
    expect(free?.unavailable).toBe(false);
    expect(free?.options.every((o) => o.canAdd)).toBe(true);
  });

  it('takes a held melee option off when a combi-weapon follows it, and warns for a saved one', () => {
    const melee: WargearCounts = { [SERGEANT]: { [POWER_FIST]: 1 } };
    const taken = changeWargear(sternguard, sternguardAt(5), melee, SERGEANT, COMBI, 'select');
    expect(taken).toEqual({ [SERGEANT]: { [COMBI]: 1 } });
    expect(wargearFindings(sternguard, sternguardAt(5), taken)).toEqual([]);
    // A saved army that holds both loads as it is, and is warned about.
    const both: WargearCounts = { [SERGEANT]: { [POWER_FIST]: 1, [COMBI]: 1 } };
    expect(wargearFindings(sternguard, sternguardAt(5), both)).toEqual([
      { kind: 'groupOver', groupId: SERGEANT, choiceGroupId: 'melee-option', total: 1, limit: 0 },
    ]);
    // The user can still take it back.
    const removed = changeWargear(
      sternguard,
      sternguardAt(5),
      both,
      SERGEANT,
      POWER_FIST,
      'remove'
    );
    expect(wargearFindings(sternguard, sternguardAt(5), removed)).toEqual([]);
  });

  it('lets a melee option be chosen and swapped, one at a time', () => {
    const fist = changeWargear(
      sternguard,
      sternguardAt(5),
      undefined,
      SERGEANT,
      POWER_FIST,
      'select'
    );
    const sword = changeWargear(
      sternguard,
      sternguardAt(5),
      fist,
      SERGEANT,
      POWER_WEAPON,
      'select'
    );
    expect(sword).toEqual({ [SERGEANT]: { [POWER_WEAPON]: 1 } });
    expect(
      changeWargear(sternguard, sternguardAt(5), sword, SERGEANT, POWER_WEAPON, 'remove')
    ).toBeUndefined();
  });

  it('cannot remove a derived default, only swap it', () => {
    const bolt = view(sternguardAt(5))[0].groups[0].options.find(
      (o) => o.id === SERGEANT_BOLT_RIFLE
    );
    expect(bolt?.canRemove).toBe(false);
    expect(
      changeWargear(sternguard, sternguardAt(5), undefined, SERGEANT, SERGEANT_BOLT_RIFLE, 'remove')
    ).toBeUndefined();
  });

  it('asks for a weapon on a special-weapon veteran, with counters for two of them at 10 models', () => {
    const at10 = sternguardAt(10, 2);
    const special = view(at10).find((s) => s.id === SPECIAL);
    expect(special?.models).toBe(2);
    expect(special?.groups[0].kind).toBe('counter');
    expect(special?.groups[0].limit).toBe(2);
    expect(wargearFindings(sternguard, at10, undefined)).toEqual([
      { kind: 'choose', groupId: SPECIAL, choiceGroupId: 'weapon-option', missing: 2 },
    ]);
    let picks: WargearCounts | undefined;
    picks = changeWargear(sternguard, at10, picks, SPECIAL, 'weapon-option-pyrecannon', 'add');
    picks = changeWargear(
      sternguard,
      at10,
      picks,
      SPECIAL,
      'weapon-option-sternguard-heavy-bolter',
      'add'
    );
    expect(picks).toEqual({
      [SPECIAL]: { 'weapon-option-pyrecannon': 1, 'weapon-option-sternguard-heavy-bolter': 1 },
    });
    expect(wargearFindings(sternguard, at10, picks)).toEqual([]);
    // Both slots are taken: a third pick is refused.
    expect(changeWargear(sternguard, at10, picks, SPECIAL, 'weapon-option-pyrecannon', 'add')).toBe(
      picks
    );
  });

  it('keeps the picks of two special weapon veterans when the squad drops to 9 models', () => {
    const picks: WargearCounts = {
      [SPECIAL]: { 'weapon-option-pyrecannon': 1, 'weapon-option-sternguard-heavy-bolter': 1 },
    };
    expect(wargearFindings(sternguard, sternguardAt(10, 2), picks)).toEqual([]);
    // Nine models: the model group's maximum is back to 1 (a `modelsOver` finding), the picks stay.
    expect(effectiveWargear(sternguard, sternguardAt(9, 2), picks)[SPECIAL]).toEqual(
      picks[SPECIAL]
    );
  });
});

describe.runIf(HAS_REAL_DATA)('Battle Sisters Squad', () => {
  const sections = (heavy: number, picks?: WargearCounts) =>
    getWargearView(battleSisters, sistersWith(heavy), picks);
  const chosen = (name: string) => `weapon-${name}`;

  it('shows six unpicked weapons for one special or heavy weapon sister, and a warning', () => {
    const view = sections(1).find((s) => s.id === HEAVY_SISTER);
    const weapon = view?.groups[0];
    expect(weapon?.kind).toBe('select');
    expect(weapon?.options).toHaveLength(6);
    expect(weapon?.options.every((o) => o.count === 0 && o.canAdd)).toBe(true);
    expect(wargearFindings(battleSisters, sistersWith(1), undefined)).toEqual([
      { kind: 'choose', groupId: HEAVY_SISTER, choiceGroupId: 'weapon', missing: 1 },
    ]);
  });

  it('clears the warning once a weapon is picked, and replaces it when another is picked', () => {
    const melta = changeWargear(
      battleSisters,
      sistersWith(1),
      undefined,
      HEAVY_SISTER,
      chosen('meltagun'),
      'select'
    );
    expect(melta).toEqual({ [HEAVY_SISTER]: { [chosen('meltagun')]: 1 } });
    expect(wargearFindings(battleSisters, sistersWith(1), melta)).toEqual([]);
    const heavy = changeWargear(
      battleSisters,
      sistersWith(1),
      melta,
      HEAVY_SISTER,
      chosen('heavy-bolter'),
      'select'
    );
    expect(heavy).toEqual({ [HEAVY_SISTER]: { [chosen('heavy-bolter')]: 1 } });
    const none = changeWargear(
      battleSisters,
      sistersWith(1),
      heavy,
      HEAVY_SISTER,
      chosen('heavy-bolter'),
      'remove'
    );
    expect(none).toBeUndefined();
    expect(wargearFindings(battleSisters, sistersWith(1), none)).toHaveLength(1);
  });

  it('warns for nothing when no such sister is in the unit', () => {
    expect(wargearFindings(battleSisters, sistersWith(0), undefined)).toEqual([]);
  });

  it('shows counters when there are two, and refuses a third pick', () => {
    const two = sections(2).find((s) => s.id === HEAVY_SISTER)?.groups[0];
    expect(two?.kind).toBe('counter');
    expect(two?.limit).toBe(2);
    expect(wargearFindings(battleSisters, sistersWith(2), undefined)).toEqual([
      { kind: 'choose', groupId: HEAVY_SISTER, choiceGroupId: 'weapon', missing: 2 },
    ]);
    let picks: WargearCounts | undefined;
    picks = changeWargear(
      battleSisters,
      sistersWith(2),
      picks,
      HEAVY_SISTER,
      chosen('meltagun'),
      'add'
    );
    picks = changeWargear(
      battleSisters,
      sistersWith(2),
      picks,
      HEAVY_SISTER,
      chosen('meltagun'),
      'add'
    );
    expect(picks).toEqual({ [HEAVY_SISTER]: { [chosen('meltagun')]: 2 } });
    expect(
      changeWargear(
        battleSisters,
        sistersWith(2),
        picks,
        HEAVY_SISTER,
        chosen('multi-melta'),
        'add'
      )
    ).toBe(picks);
  });

  it('keeps a pick that no longer fits when the count drops, and warns', () => {
    const picks: WargearCounts = { [HEAVY_SISTER]: { [chosen('meltagun')]: 2 } };
    expect(wargearFindings(battleSisters, sistersWith(1), picks)).toEqual([
      { kind: 'groupOver', groupId: HEAVY_SISTER, choiceGroupId: 'weapon', total: 2, limit: 1 },
    ]);
  });
});

describe('counters and limits', () => {
  it('limits a pick-N group to max times the models', () => {
    const unit = fixtureUnit({ min: 0, max: 2 }, [opt('a'), opt('b')]);
    let picks: WargearCounts | undefined;
    picks = changeWargear(unit, { m: 1 }, picks, 'm', 'a', 'add');
    picks = changeWargear(unit, { m: 1 }, picks, 'm', 'b', 'add');
    expect(picks).toEqual({ m: { a: 1, b: 1 } });
    expect(changeWargear(unit, { m: 1 }, picks, 'm', 'a', 'add')).toBe(picks);
    // Three models allow six.
    expect(changeWargear(unit, { m: 3 }, picks, 'm', 'a', 'add')).toEqual({ m: { a: 2, b: 1 } });
  });

  it('limits an option to its own max per model, inside a roomier group', () => {
    const unit = fixtureUnit({ min: 0, max: 3 }, [opt('a', { max: 1 }), opt('b')]);
    const one = changeWargear(unit, { m: 1 }, undefined, 'm', 'a', 'add');
    expect(changeWargear(unit, { m: 1 }, one, 'm', 'a', 'add')).toBe(one);
    expect(changeWargear(unit, { m: 2 }, one, 'm', 'a', 'add')).toEqual({ m: { a: 2 } });
  });

  it('limits an option across the whole unit with unitMax', () => {
    const base = fixtureUnit({ min: 0, max: 1 }, [opt('a', { unitMax: 1 })]);
    const second: ModelGroup = {
      ...(base.modelGroups as Record<string, ModelGroup>).m,
      id: 'n',
      name: 'Other',
    };
    const unit: Unit = { ...base, modelGroups: { ...base.modelGroups, n: second } };
    const composition = { m: 1, n: 1 };
    const first = changeWargear(unit, composition, undefined, 'm', 'a', 'add');
    expect(first).toEqual({ m: { a: 1 } });
    expect(changeWargear(unit, composition, first, 'n', 'a', 'add')).toBe(first);
    const over: WargearCounts = { m: { a: 1 }, n: { a: 1 } };
    expect(wargearFindings(unit, composition, over)).toEqual([
      { kind: 'unitOptionOver', optionId: 'a', count: 2, limit: 1 },
    ]);
  });

  it('adds up unitMax over every model group, not only the first two', () => {
    const base = fixtureUnit({ min: 0, max: 1 }, [opt('a', { unitMax: 1 })]);
    const first = (base.modelGroups as Record<string, ModelGroup>).m;
    const unit: Unit = {
      ...base,
      modelGroups: {
        m: first,
        n: { ...first, id: 'n', name: 'Second' },
        o: { ...first, id: 'o', name: 'Third' },
      },
    };
    const composition = { m: 1, n: 1, o: 1 };
    const one: WargearCounts = { m: { a: 1 } };
    expect(changeWargear(unit, composition, one, 'o', 'a', 'add')).toBe(one);
    expect(wargearFindings(unit, composition, { m: { a: 1 }, o: { a: 1 } })).toEqual([
      { kind: 'unitOptionOver', optionId: 'a', count: 2, limit: 1 },
    ]);
  });

  it('counts the models of the whole unit for perModels, not those of the model group', () => {
    const base = fixtureUnit({ min: 0, max: 1, perModels: 5 }, [opt('a')]);
    const first = (base.modelGroups as Record<string, ModelGroup>).m;
    const bare: ModelGroup = {
      ...first,
      id: 'n',
      name: 'Other',
      availableOptions: [],
      wargearGroups: [],
    };
    const unit: Unit = { ...base, modelGroups: { m: first, n: bare } };
    // Ten models in the unit make two blocks of 5, though only 3 of them are in this group.
    const composition = { m: 3, n: 7 };
    const one = changeWargear(unit, composition, undefined, 'm', 'a', 'add');
    const two = changeWargear(unit, composition, one, 'm', 'a', 'add');
    expect(two).toEqual({ m: { a: 2 } });
    expect(changeWargear(unit, composition, two, 'm', 'a', 'add')).toBe(two);
    expect(wargearFindings(unit, composition, two)).toEqual([]);
  });

  it('allows nothing of a bundle child whose parent option is not picked', () => {
    const unit = fixtureUnit({}, [], {
      wargearGroups: [
        { id: 'outer', name: 'Loadout', min: 0, max: 1, defaultOptionIds: [] },
        {
          id: 'inner',
          name: 'Inner',
          min: 0,
          max: 1,
          defaultOptionIds: [],
          parentOptionId: 'p',
        },
      ],
      availableOptions: [
        { id: 'p', description: 'p', name: 'p', groupId: 'outer' },
        { id: 'c', description: 'c', name: 'c', groupId: 'inner', max: 1 },
      ],
    });
    const findings = wargearFindings(unit, { m: 1 }, { m: { c: 1 } });
    expect(findings).toHaveLength(2);
    expect(findings).toEqual(
      expect.arrayContaining([
        { kind: 'groupOver', groupId: 'm', choiceGroupId: 'inner', total: 1, limit: 0 },
        { kind: 'optionOver', groupId: 'm', optionId: 'c', count: 1, limit: 0 },
      ])
    );
  });

  it('reads perModels as max per block of that many models in the unit', () => {
    const unit = fixtureUnit({ min: 0, max: 1, perModels: 5 }, [opt('a')]);
    expect(changeWargear(unit, { m: 4 }, undefined, 'm', 'a', 'add')).toBeUndefined();
    const picks = changeWargear(unit, { m: 5 }, undefined, 'm', 'a', 'add');
    expect(picks).toEqual({ m: { a: 1 } });
    expect(changeWargear(unit, { m: 9 }, picks, 'm', 'a', 'add')).toBe(picks);
    expect(changeWargear(unit, { m: 10 }, picks, 'm', 'a', 'add')).toEqual({ m: { a: 2 } });
    expect(wargearFindings(unit, { m: 4 }, picks)).toEqual([
      { kind: 'groupOver', groupId: 'm', choiceGroupId: 'g', total: 1, limit: 0 },
    ]);
  });

  it('enables a group whose base max is 0 only while its modifier holds', () => {
    const unit = fixtureUnit(
      {
        min: 0,
        max: 0,
        limitModifiers: [
          {
            field: 'max',
            op: 'set',
            value: 1,
            when: { count: { kind: 'models' }, op: 'atLeast', value: 3 },
          },
        ],
      },
      [opt('a')]
    );
    expect(getWargearView(unit, { m: 2 }, undefined)).toEqual([]);
    const at3 = getWargearView(unit, { m: 3 }, undefined);
    expect(at3[0].groups[0].limit).toBe(3); // 1 per model, three models
    expect(at3[0].groups[0].options[0].canAdd).toBe(true);
  });

  it('hides an option whose own max is 0, unless it is carried', () => {
    const unit = fixtureUnit({ min: 0, max: 2 }, [opt('a'), opt('b', { max: 0 })]);
    expect(getWargearView(unit, { m: 1 }, undefined)[0].groups[0].options.map((o) => o.id)).toEqual(
      ['a']
    );
    expect(
      getWargearView(unit, { m: 1 }, { m: { b: 1 } })[0].groups[0].options.map((o) => o.id)
    ).toEqual(['a', 'b']);
  });

  it('refuses an unknown id, an empty model group and a remove with nothing stored', () => {
    const unit = fixtureUnit({ min: 0, max: 2 }, [opt('a')]);
    expect(changeWargear(unit, { m: 1 }, undefined, 'm', 'zzz', 'add')).toBeUndefined();
    expect(changeWargear(unit, { m: 1 }, undefined, 'nope', 'a', 'add')).toBeUndefined();
    expect(changeWargear(unit, { m: 0 }, undefined, 'm', 'a', 'add')).toBeUndefined();
    expect(changeWargear(unit, { m: 1 }, undefined, 'm', 'a', 'remove')).toBeUndefined();
    expect(changeWargear(unit, { m: 1 }, undefined, '__proto__', 'a', 'add')).toBeUndefined();
  });

  it('keeps counters apart: removing lowers only the stored copies', () => {
    const unit = fixtureUnit({ min: 0, max: 3 }, [opt('a')]);
    const two: WargearCounts = { m: { a: 2 } };
    expect(changeWargear(unit, { m: 1 }, two, 'm', 'a', 'remove')).toEqual({ m: { a: 1 } });
  });

  it('a counter group with defaults swaps: adding another option displaces a default', () => {
    const unit = fixtureUnit({ min: 2, max: 2, defaultOptionIds: ['a'] }, [opt('a'), opt('b')]);
    let picks: WargearCounts | undefined;
    picks = changeWargear(unit, { m: 1 }, picks, 'm', 'b', 'add');
    expect(effectiveWargear(unit, { m: 1 }, picks)).toEqual({ m: { a: 1, b: 1 } });
    picks = changeWargear(unit, { m: 1 }, picks, 'm', 'b', 'add');
    expect(effectiveWargear(unit, { m: 1 }, picks)).toEqual({ m: { b: 2 } });
    expect(changeWargear(unit, { m: 1 }, picks, 'm', 'b', 'add')).toBe(picks);
    // Adding another copy of the default is not a swap: the group is full.
    expect(changeWargear(unit, { m: 1 }, undefined, 'm', 'a', 'add')).toBeUndefined();
  });
});

describe('view', () => {
  it.runIf(HAS_REAL_DATA)(
    'renders nothing for a model group with no choice groups and no options',
    () => {
      expect(getWargearView(sternguard, sternguardAt(5), undefined).map((s) => s.id)).toEqual([
        SERGEANT,
      ]);
    }
  );

  it('renders nothing for a unit with no model groups', () => {
    expect(getWargearView({ modelGroups: undefined }, {}, undefined)).toEqual([]);
  });
});

describe('a group its defaults fill', () => {
  /** Two arms, each starting with a different one of three weapons. */
  const arms = (group: Partial<WargearChoiceGroup> = {}): Unit =>
    fixtureUnit({ min: 2, max: 2, defaultOptionIds: ['a', 'b'], ...group }, [
      opt('a'),
      opt('b'),
      opt('c'),
    ]);
  const one = { m: 1 };
  const click = (
    unit: Unit,
    picks: WargearCounts | undefined,
    id: string,
    action: 'add' | 'remove' = 'add',
    models = one
  ) => changeWargear(unit, models, picks, 'm', id, action);

  it('is one the group holds exactly, with no rule that can raise its max', () => {
    const unit = arms();
    const mg = unit.modelGroups?.m as ModelGroup;
    const [group] = mg.wargearGroups as WargearChoiceGroup[];
    expect(isFilledByDefaults(group, mg.availableOptions)).toBe(true);
    expect(isFilledByDefaults({ ...group, max: 4 }, mg.availableOptions)).toBe(false);
    expect(isFilledByDefaults({ ...group, defaultOptionIds: [] }, mg.availableOptions)).toBe(false);
    const filledUnder = (op: 'set' | 'add', value: number): boolean =>
      isFilledByDefaults(
        { ...group, limitModifiers: [{ field: 'max', op, value }] },
        mg.availableOptions
      );
    expect([filledUnder('set', 3), filledUnder('add', 1)]).toEqual([false, false]);
    // A rule that only lowers the max leaves the group full of its defaults.
    expect([filledUnder('set', 1), filledUnder('set', 2), filledUnder('add', -1)]).toEqual([
      true,
      true,
      true,
    ]);
  });

  it('carries one copy of each default for each model', () => {
    expect(effectiveWargear(arms(), one, undefined)).toEqual({ m: { a: 1, b: 1 } });
    expect(effectiveWargear(arms(), { m: 3 }, undefined)).toEqual({ m: { a: 3, b: 3 } });
  });

  it('carries two copies of an option listed twice, not min copies of each listing', () => {
    const unit = arms({ defaultOptionIds: ['a', 'a'] });
    expect(effectiveWargear(unit, one, undefined)).toEqual({ m: { a: 2 } });
    expect(effectiveWargear(unit, { m: 2 }, undefined)).toEqual({ m: { a: 4 } });
    expect(wargearFindings(unit, one, undefined)).toEqual([]);
  });

  it('swaps a default for another option, first default first', () => {
    const picks = click(arms(), undefined, 'c');
    expect(effectiveWargear(arms(), one, picks)).toEqual({ m: { b: 1, c: 1 } });
    expect(click(arms(), picks, 'c', 'remove')).toBeUndefined();
  });

  it('trades one default for another copy of the other, either way round, and back', () => {
    const unit = arms();
    const moreB = click(unit, undefined, 'b');
    expect(effectiveWargear(unit, one, moreB)).toEqual({ m: { b: 2 } });
    // A stored pick takes its own derived copy first, so two copies are stored as two.
    expect(moreB).toEqual({ m: { b: 2 } });
    const moreA = click(unit, undefined, 'a');
    expect(effectiveWargear(unit, one, moreA)).toEqual({ m: { a: 2 } });
    // Back to one of each, from two of one.
    const back = click(unit, moreA, 'b');
    expect(effectiveWargear(unit, one, back)).toEqual({ m: { a: 1, b: 1 } });
    expect(effectiveWargear(unit, one, click(unit, moreB, 'b', 'remove'))).toEqual({
      m: { a: 1, b: 1 },
    });
  });

  it('refuses a click that would change nothing carried', () => {
    const unit = arms();
    const moreB = click(unit, undefined, 'b');
    expect(click(unit, moreB, 'b')).toBe(moreB);
  });

  it('counts a stored pick of a default as one of the copies, never as an extra one', () => {
    // A unit saved when the option was not a default yet, and picked by hand.
    const unit = arms();
    expect(effectiveWargear(unit, one, { m: { a: 1 } })).toEqual({ m: { a: 1, b: 1 } });
    expect(effectiveWargear(unit, one, { m: { a: 1, b: 1 } })).toEqual({ m: { a: 1, b: 1 } });
    expect(effectiveWargear(unit, one, { m: { a: 1, c: 1 } })).toEqual({ m: { a: 1, c: 1 } });
    // Stored picks past what the group holds are not counted.
    expect(effectiveWargear(unit, one, { m: { b: 5 } })).toEqual({ m: { b: 2 } });
  });

  it('keeps every split of the copies over several models reachable', () => {
    const unit = arms();
    const two = { m: 2 };
    let picks = click(unit, undefined, 'b', 'add', two);
    expect(effectiveWargear(unit, two, picks)).toEqual({ m: { a: 1, b: 3 } });
    picks = click(unit, picks, 'b', 'add', two);
    expect(effectiveWargear(unit, two, picks)).toEqual({ m: { b: 4 } });
    picks = click(unit, picks, 'c', 'add', two);
    expect(effectiveWargear(unit, two, picks)).toEqual({ m: { b: 3, c: 1 } });
  });

  it('keeps a trade through save and reload', () => {
    const unit = arms();
    const picks = click(unit, undefined, 'b');
    const stored = toStoredUnit({ ...unit, composition: one, wargear: picks } as Unit);
    const read = sanitizeStoredUnit(JSON.parse(JSON.stringify(stored)), newShapeContext());
    const loaded = hydrateUnit(
      { ...(read as NonNullable<typeof read>), roster: unit.faction },
      buildRosterIndex([unit]),
      'characters'
    ).unit;
    expect(loaded.wargear).toEqual(picks);
    expect(effectiveWargear(loaded, one, loaded.wargear)).toEqual({ m: { b: 2 } });
  });

  it('leaves a group with room beyond its default alone: a stored pick is an extra copy', () => {
    const unit = fixtureUnit({ min: 1, max: 4, defaultOptionIds: ['a'] }, [opt('a'), opt('b')]);
    expect(effectiveWargear(unit, one, { m: { a: 1 } })).toEqual({ m: { a: 2 } });
  });
});

describe('bundle choices (parentOptionId, task 21.23)', () => {
  const bOpt = (id: string, groupId: string): WargearOption => ({
    id,
    description: id,
    name: id,
    groupId,
  });
  const bundleUnit = (): WargearSheet => ({
    modelGroups: {
      m: {
        id: 'm',
        name: 'Trooper',
        category: 'leader',
        stats: STATS,
        minQuantity: 1,
        maxQuantity: 1,
        equippedWargear: ['b1'],
        wargearGroups: [
          { id: 'outer', name: 'Loadout', min: 1, max: 1, defaultOptionIds: ['b1'] },
          {
            id: 'inner-def',
            name: 'Melee',
            min: 1,
            max: 1,
            defaultOptionIds: ['m1'],
            parentOptionId: 'b1',
          },
          {
            id: 'inner-alt',
            name: 'Sidearm',
            min: 1,
            max: 1,
            defaultOptionIds: [],
            parentOptionId: 'b2',
          },
        ],
        availableOptions: [
          bOpt('b1', 'outer'),
          bOpt('b2', 'outer'),
          bOpt('m1', 'inner-def'),
          bOpt('m2', 'inner-def'),
          bOpt('s1', 'inner-alt'),
          bOpt('s2', 'inner-alt'),
        ],
      },
    },
  });

  it('derives defaults only when the parent option is active and hides inactive child groups in getWargearView', () => {
    const unit = bundleUnit();
    expect(derivedDefaults(unit, { m: 1 }, undefined)).toEqual({ m: { b1: 1, m1: 1 } });
    expect(wargearFindings(unit, { m: 1 }, undefined)).toEqual([]);

    const view0 = getWargearView(unit, { m: 1 }, undefined);
    expect(view0[0].groups.map((g) => g.id)).toEqual(['outer', 'inner-def']);
    expect(view0[0].groups.every((g) => g.kind === 'select')).toBe(true);

    // Switching to b2 drops inner-def default (m1) and exposes inner-alt (unpicked -> choose warning).
    const picks = changeWargear(unit, { m: 1 }, undefined, 'm', 'b2', 'select');
    expect(derivedDefaults(unit, { m: 1 }, picks)).toEqual({});
    expect(effectiveWargear(unit, { m: 1 }, picks)).toEqual({ m: { b2: 1 } });
    expect(wargearFindings(unit, { m: 1 }, picks)).toEqual([
      { kind: 'choose', groupId: 'm', choiceGroupId: 'inner-alt', missing: 1 },
    ]);
    const view1 = getWargearView(unit, { m: 1 }, picks);
    expect(view1[0].groups.map((g) => g.id)).toEqual(['outer', 'inner-alt']);
    expect(view1[0].groups[1].parentOptionId).toBe('b2');
  });

  it('cascade-trims child picks on parent switch, parent remove, and lowered count, while preserving unrelated over-limit picks', () => {
    const unit = bundleUnit();
    // Pick b1's m2, then switch outer to b2 -> m2 is trimmed to 0.
    const withM2 = changeWargear(unit, { m: 1 }, undefined, 'm', 'm2', 'select');
    expect(withM2).toEqual({ m: { m2: 1 } });
    const switched = changeWargear(unit, { m: 1 }, withM2, 'm', 'b2', 'select');
    expect(switched).toEqual({ m: { b2: 1 } });

    // Pick s1 under b2, then switch back to default b1 -> s1 is trimmed to 0.
    const withS1 = changeWargear(unit, { m: 1 }, switched, 'm', 's1', 'select');
    expect(withS1).toEqual({ m: { b2: 1, s1: 1 } });
    const back = changeWargear(unit, { m: 1 }, withS1, 'm', 'b1', 'select');
    expect(back).toBeUndefined();

    // Unrelated over-limit loaded pick in inactive child group warns, stays visible, and can be removed;
    // clicking something else that doesn't lower that child's cap preserves it.
    const broken = { m: { m2: 2, s1: 1 } }; // b1 is active (cap 1, m2=2 over limit), b2 is inactive (cap 0, s1=1 over limit)
    expect(wargearFindings(unit, { m: 1 }, broken)).toEqual(
      expect.arrayContaining([
        { kind: 'groupOver', groupId: 'm', choiceGroupId: 'inner-def', total: 2, limit: 1 },
        { kind: 'groupOver', groupId: 'm', choiceGroupId: 'inner-alt', total: 1, limit: 0 },
      ])
    );
    const viewBroken = getWargearView(unit, { m: 1 }, broken);
    expect(viewBroken[0].groups.map((g) => g.id)).toEqual(['outer', 'inner-def', 'inner-alt']);
    // Removing one m2 (cap stays 1) must NOT touch orphan s1 in inactive inner-alt (cap stayed 0).
    const afterRemoveM2 = changeWargear(unit, { m: 1 }, broken, 'm', 'm2', 'remove');
    expect(afterRemoveM2).toEqual({ m: { m2: 1, s1: 1 } });
    // Removing s1 cleans up the orphan.
    const afterRemoveS1 = changeWargear(unit, { m: 1 }, afterRemoveM2, 'm', 's1', 'remove');
    expect(afterRemoveS1).toEqual({ m: { m2: 1 } });
  });

  it('handles 2..2 counter parent with 1..1 select child (Wulfen Dreadnought shape) and trims on parent remove', () => {
    const walker: WargearSheet = {
      modelGroups: {
        w: {
          id: 'w',
          name: 'Brawler',
          category: 'leader',
          stats: STATS,
          minQuantity: 1,
          maxQuantity: 1,
          equippedWargear: [],
          wargearGroups: [
            { id: 'arms', name: 'Arms', min: 2, max: 2, defaultOptionIds: [] },
            {
              id: 'gun',
              name: 'Side Gun',
              min: 1,
              max: 1,
              defaultOptionIds: [],
              parentOptionId: 'shield',
            },
          ],
          availableOptions: [
            bOpt('shield', 'arms'),
            bOpt('claw', 'arms'),
            bOpt('flamer', 'gun'),
            bOpt('bolter', 'gun'),
          ],
        },
      },
    };
    let picks = changeWargear(walker, { w: 1 }, undefined, 'w', 'shield', 'add');
    const view1 = getWargearView(walker, { w: 1 }, picks);
    expect(view1[0].groups.find((g) => g.id === 'arms')?.kind).toBe('counter');
    expect(view1[0].groups.find((g) => g.id === 'gun')?.kind).toBe('select');
    picks = changeWargear(walker, { w: 1 }, picks, 'w', 'flamer', 'select');
    expect(picks).toEqual({ w: { shield: 1, flamer: 1 } });
    expect(wargearFindings(walker, { w: 1 }, picks)).toEqual([
      { kind: 'choose', groupId: 'w', choiceGroupId: 'arms', missing: 1 },
    ]);
    // Removing shield trims flamer to 0 via action === 'remove' cascade trim.
    const removed = changeWargear(walker, { w: 1 }, picks, 'w', 'shield', 'remove');
    expect(removed).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Derived defaults yield, and a click clears what it closes (task 21.24)
// ---------------------------------------------------------------------------

/** A made-up one-model group: the groups, and each option by the group it belongs to. */
const character = (
  groups: WargearChoiceGroup[],
  options: Record<string, Partial<WargearOption>[]>,
  extra: Partial<ModelGroup> = {}
): Unit =>
  fixtureUnit({}, [], {
    maxQuantity: 1,
    wargearGroups: groups,
    availableOptions: Object.entries(options).flatMap(([groupId, list]) =>
      list.map((o) => ({ id: 'x', description: o.id ?? 'x', name: o.id, groupId, ...o }))
    ),
    ...extra,
  });

const pickOne = (
  id: string,
  defaultId: string,
  extra: Partial<WargearChoiceGroup> = {}
): WargearChoiceGroup => ({
  id,
  name: id,
  min: 1,
  max: 1,
  defaultOptionIds: [defaultId],
  ...extra,
});

const held = (optionId: string): LimitWhen => ({
  count: { kind: 'option', refs: [{ modelGroupId: 'm', optionId }] },
  op: 'atLeast',
  value: 1,
});

/** "No pick and none needed while `optionId` is held", as BSData writes a two-handed weapon. */
const closedBy = (optionId: string): LimitModifier[] => [
  { field: 'min', op: 'set', value: 0, when: held(optionId) },
  { field: 'max', op: 'set', value: 0, when: held(optionId) },
];

/** Claws are a melee pick that closes the pistol slot. */
const clawsLord = (): Unit =>
  character(
    [pickOne('melee', 'sword'), pickOne('pistol', 'pistol', { limitModifiers: closedBy('claws') })],
    {
      melee: [{ id: 'sword' }, { id: 'claws' }],
      pistol: [{ id: 'pistol' }, { id: 'plasma' }],
    }
  );

const ONE = { m: 1 };

describe('derived defaults yield to a lowered cap (task 21.24)', () => {
  const click = (
    unit: Unit,
    picks: WargearCounts | undefined,
    id: string,
    action: 'add' | 'remove' | 'select'
  ): WargearCounts | undefined => changeWargear(unit, ONE, picks, 'm', id, action);

  it('takes the default out of the closed slot, and brings it back when the pick goes', () => {
    const unit = clawsLord();
    const claws = click(unit, undefined, 'claws', 'select');
    expect(claws).toEqual({ m: { claws: 1 } });
    expect(effectiveWargear(unit, ONE, claws)).toEqual({ m: { claws: 1 } });
    expect(derivedDefaults(unit, ONE, claws)).toEqual({});
    expect(wargearFindings(unit, ONE, claws)).toEqual([]);
    expect(click(unit, claws, 'claws', 'remove')).toBeUndefined();
    expect(effectiveWargear(unit, ONE, undefined)).toEqual({ m: { sword: 1, pistol: 1 } });
  });

  it('takes a stored pick out of the closed slot, which does not come back, and keeps it closed', () => {
    const unit = clawsLord();
    const plasma = click(unit, undefined, 'plasma', 'select');
    const claws = click(unit, plasma, 'claws', 'select');
    expect(claws).toEqual({ m: { claws: 1 } });
    expect(click(unit, claws, 'plasma', 'select')).toBe(claws);
    expect(click(unit, claws, 'claws', 'remove')).toBeUndefined();
  });

  it('trims from the last default backwards, leaving the picks alone', () => {
    const unit = character(
      [
        pickOne('arms', 'a', {
          min: 2,
          max: 2,
          defaultOptionIds: ['a', 'b'],
          limitModifiers: [{ field: 'max', op: 'set', value: 1, when: held('x') }],
        }),
        pickOne('gear', 'none'),
      ],
      { arms: [{ id: 'a' }, { id: 'b' }], gear: [{ id: 'none' }, { id: 'x' }] }
    );
    expect(effectiveWargear(unit, ONE, { m: { x: 1 } })).toEqual({ m: { a: 1, x: 1 } });
    expect(effectiveWargear(unit, ONE, undefined)).toEqual({ m: { a: 1, b: 1, none: 1 } });
  });

  it('leaves the options of a bundle that yielded away without their defaults', () => {
    const unit = character(
      [
        pickOne('gear', 'none'),
        pickOne('kit', 'pack', { limitModifiers: closedBy('x') }),
        pickOne('inside', 'knife', { parentOptionId: 'pack' }),
      ],
      {
        gear: [{ id: 'none' }, { id: 'x' }],
        kit: [{ id: 'pack' }],
        inside: [{ id: 'knife' }],
      }
    );
    expect(effectiveWargear(unit, ONE, undefined).m).toEqual({ none: 1, pack: 1, knife: 1 });
    expect(effectiveWargear(unit, ONE, { m: { x: 1 } })).toEqual({ m: { x: 1 } });
  });

  /** `clawsLord` saved with its default pistol stored as a pick, as before it was a default. */
  it('counts a saved default pick once where a rule can only lower the cap', () => {
    const unit = clawsLord();
    expect(effectiveWargear(unit, ONE, { m: { pistol: 1 } }).m).toEqual({ sword: 1, pistol: 1 });
    expect(wargearFindings(unit, ONE, { m: { pistol: 1 } })).toEqual([]);
    expect(click(unit, { m: { pistol: 1 } }, 'claws', 'select')).toEqual({ m: { claws: 1 } });
  });

  it('shows and lets go a saved default pick in a slot the cap has closed', () => {
    const unit = clawsLord();
    const saved = { m: { claws: 1, pistol: 1 } };
    expect(effectiveWargear(unit, ONE, saved).m).toEqual({ claws: 1, pistol: 1 });
    expect(wargearFindings(unit, ONE, saved)).toEqual([
      { kind: 'groupOver', groupId: 'm', choiceGroupId: 'pistol', total: 1, limit: 0 },
    ]);
    expect(click(unit, saved, 'pistol', 'remove')).toEqual({ m: { claws: 1 } });
    expect(click(unit, saved, 'pistol', 'add')).toBe(saved);
  });

  it('counts a saved default pick beside another pick once, with the cap whole or lowered', () => {
    const unit = character(
      [
        pickOne('arms', 'a', {
          min: 1,
          max: 2,
          defaultOptionIds: ['a', 'b'],
          limitModifiers: [{ field: 'max', op: 'set', value: 1, when: held('x') }],
        }),
        pickOne('gear', 'none'),
      ],
      { arms: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], gear: [{ id: 'none' }, { id: 'x' }] }
    );
    const whole = { m: { c: 1, b: 1 } };
    expect(effectiveWargear(unit, ONE, whole).m).toEqual({ b: 1, c: 1, none: 1 });
    expect(wargearFindings(unit, ONE, whole)).toEqual([]);
    const lowered = { m: { c: 1, b: 1, x: 1 } };
    expect(effectiveWargear(unit, ONE, lowered).m).toEqual({ b: 1, c: 1, x: 1 });
    expect(wargearFindings(unit, ONE, lowered)).toEqual([
      { kind: 'groupOver', groupId: 'm', choiceGroupId: 'arms', total: 2, limit: 1 },
    ]);
    expect(click(unit, lowered, 'b', 'remove')).toEqual({ m: { c: 1, x: 1 } });
  });

  /** Two copies of a gun by default; claws take one place and allow only one more. */
  const walker = (): Unit => {
    const one: LimitModifier = { field: 'max', op: 'set', value: 1, when: held('claws') };
    return character(
      [
        pickOne('arms', 'gun', {
          min: 2,
          max: 2,
          limitModifiers: [{ field: 'min', op: 'set', value: 1, when: held('claws') }, one],
        }),
      ],
      {
        arms: [
          { id: 'gun', max: 2, limitModifiers: [one] },
          { id: 'beam' },
          { id: 'laser' },
          { id: 'claws', max: 1 },
        ],
      }
    );
  };

  it('clears the other picks of the same group the click closed (two guns, then claws)', () => {
    const unit = walker();
    const beam = click(unit, undefined, 'beam', 'add');
    const both = click(unit, beam, 'laser', 'add');
    expect(effectiveWargear(unit, ONE, both)).toEqual({ m: { beam: 1, laser: 1 } });
    const claws = click(unit, both, 'claws', 'add');
    expect(claws).toEqual({ m: { claws: 1 } });
    expect(effectiveWargear(unit, ONE, claws)).toEqual({ m: { claws: 1 } });
    expect(wargearFindings(unit, ONE, claws)).toEqual([]);
    // From the start, the two default guns go too.
    expect(effectiveWargear(unit, ONE, click(unit, undefined, 'claws', 'add'))).toEqual({
      m: { claws: 1 },
    });
  });

  /** A force weapon allowed only while the gifts are taken (an option cap). */
  const inquisitor = (): Unit =>
    character([pickOne('melee', 'blade'), pickOne('gear', 'wards')], {
      melee: [
        { id: 'blade' },
        {
          id: 'force',
          max: 0,
          limitModifiers: [{ field: 'max', op: 'set', value: 1, when: held('gifts') }],
        },
      ],
      gear: [{ id: 'wards' }, { id: 'gifts' }],
    });

  it('clears a pick over an option cap the click lowered, by a swap or a remove', () => {
    const unit = inquisitor();
    const gifts = click(unit, undefined, 'gifts', 'select');
    const force = click(unit, gifts, 'force', 'select');
    expect(force).toEqual({ m: { gifts: 1, force: 1 } });
    expect(click(unit, force, 'wards', 'select')).toBeUndefined();
    // Unticking the gifts is a remove, and clears the same way.
    const unticked = click(unit, force, 'gifts', 'remove');
    expect(unticked).toBeUndefined();
    expect(wargearFindings(unit, ONE, unticked)).toEqual([]);
  });

  it('takes on a remove only the excess it made, and leaves the one that was there', () => {
    const unit = character(
      [
        {
          id: 'arms',
          name: 'arms',
          min: 0,
          max: 2,
          defaultOptionIds: [],
          limitModifiers: [{ field: 'max', op: 'add', value: 1, when: held('x') }],
        },
        pickOne('gear', 'none'),
      ],
      { arms: [{ id: 'a' }, { id: 'b' }], gear: [{ id: 'none' }, { id: 'x' }] }
    );
    // A saved unit one over its raised limit of 3; unticking x lowers the limit to 2.
    const after = click(unit, { m: { x: 1, a: 3, b: 1 } }, 'x', 'remove');
    expect(after).toEqual({ m: { a: 3 } });
    expect(wargearFindings(unit, ONE, after)).toEqual([
      { kind: 'groupOver', groupId: 'm', choiceGroupId: 'arms', total: 3, limit: 2 },
    ]);
  });

  it('keeps an excess that was there before the click, and takes only the one it made', () => {
    const unit = character(
      [
        {
          id: 'arms',
          name: 'arms',
          min: 0,
          max: 3,
          defaultOptionIds: [],
          limitModifiers: [{ field: 'max', op: 'add', value: -1, when: held('x') }],
        },
        pickOne('gear', 'none'),
      ],
      { arms: [{ id: 'a' }, { id: 'b' }], gear: [{ id: 'none' }, { id: 'x' }] }
    );
    // A saved unit one over its limit of 3; the click lowers the limit to 2.
    const after = click(unit, { m: { a: 3, b: 1 } }, 'x', 'select');
    expect(after).toEqual({ m: { a: 3, x: 1 } });
  });

  it('leaves a [Crucible] character to dropImpossiblePicks', () => {
    const unit: Unit = { ...clawsLord(), crucible: true };
    const plasma = click(unit, undefined, 'plasma', 'select');
    expect(click(unit, plasma, 'claws', 'select')).toEqual({ m: { plasma: 1, claws: 1 } });
  });
});

/** Every `option` / `group` count a condition reads. */
const refsOf = (
  when: LimitWhen | undefined
): { modelGroupId: string; optionId?: string; groupId?: string }[] => {
  if (when === undefined) return [];
  if ('all' in when) return when.all.flatMap(refsOf);
  if ('any' in when) return when.any.flatMap(refsOf);
  return when.count.kind === 'models' ? [] : when.count.refs;
};

describe.runIf(HAS_REAL_DATA)('two passes are enough for the yield (task 21.24)', () => {
  it('no rule that caps a defaulted group reads a default that can itself be capped', () => {
    const broken: string[] = [];
    let capped = 0;
    fs.readdirSync(REAL_DATA_DIR)
      .filter((file) => file.endsWith('.json'))
      .forEach((file) => {
        loadRealFactionSync(file.replace(/\.json$/, '')).forEach((unit) => {
          const groups = Object.values(unit.modelGroups ?? {});
          const capsOf = (g: WargearChoiceGroup): LimitModifier[] =>
            (g.limitModifiers ?? []).filter((m) => m.field === 'max');
          /** `modelGroupId|optionId` of every default a lowered cap could trim. */
          const trimmable = new Set<string>();
          /** `modelGroupId|groupId` of the choice groups holding one. */
          const trimmableGroups = new Set<string>();
          groups.forEach((mg) => {
            const choices = mg.wargearGroups ?? [];
            let grew = true;
            while (grew) {
              grew = false;
              choices.forEach((g) => {
                const under =
                  g.parentOptionId !== undefined && trimmable.has(`${mg.id}|${g.parentOptionId}`);
                if (capsOf(g).length === 0 && !under) return;
                g.defaultOptionIds.forEach((id) => {
                  if (trimmable.has(`${mg.id}|${id}`)) return;
                  trimmable.add(`${mg.id}|${id}`);
                  trimmableGroups.add(`${mg.id}|${g.id}`);
                  grew = true;
                });
              });
            }
          });
          groups.forEach((mg) => {
            (mg.wargearGroups ?? []).forEach((g) => {
              if (g.defaultOptionIds.length === 0 || capsOf(g).length === 0) return;
              capped += 1;
              capsOf(g).forEach((m) => {
                const counts =
                  m.perCount === undefined || m.perCount.kind === 'models' ? [] : m.perCount.refs;
                [...refsOf(m.when), ...counts].forEach((ref) => {
                  const read =
                    'optionId' in ref
                      ? trimmable.has(`${ref.modelGroupId}|${ref.optionId}`)
                      : trimmableGroups.has(`${ref.modelGroupId}|${ref.groupId}`);
                  if (read) broken.push(`${file} ${unit.id} ${mg.id} ${g.id}`);
                });
              });
            });
          });
        });
      });
    expect(capped).toBeGreaterThan(20);
    expect(broken).toEqual([]);
  }, 60_000);
});

// ---------------------------------------------------------------------------
// Starting picks and copies of fixed gear (task 21.24)
// ---------------------------------------------------------------------------

describe('starting picks (task 21.24)', () => {
  const unit = fixtureUnit({ min: 0, max: 1, startOptionIds: ['a'] }, [opt('a'), opt('b')]);

  it('gives each model of the group one copy, as stored picks', () => {
    expect(startingWargear(unit, { m: 3 })).toEqual({ m: { a: 3 } });
    expect(startingWargear(unit, { m: 0 })).toBeUndefined();
    expect(startingWargear(fixtureUnit({ min: 0 }, [opt('a')]), { m: 3 })).toBeUndefined();
    const stale = fixtureUnit({ min: 0, startOptionIds: ['gone'] }, [opt('a')]);
    expect(startingWargear(stale, { m: 3 })).toBeUndefined();
  });

  it('is taken off like any pick', () => {
    const picks = startingWargear(unit, { m: 1 });
    expect(changeWargear(unit, { m: 1 }, picks, 'm', 'a', 'remove')).toBeUndefined();
  });

  it('follows a model added, and a model removed only when more are stored than are left', () => {
    const group = unit.modelGroups!.m;
    expect(shiftStartPicks(group, 3, { m: { a: 2 } }, 1)).toEqual({ m: { a: 3 } });
    expect(shiftStartPicks(group, 2, { m: { a: 3 } }, -1)).toEqual({ m: { a: 2 } });
    expect(shiftStartPicks(group, 2, { m: { a: 1 } }, -1)).toEqual({ m: { a: 1 } });
    expect(shiftStartPicks(group, 0, undefined, -1)).toBeUndefined();
  });
});

describe('copies of fixed gear (task 21.24)', () => {
  it('names an equipped item with its count', () => {
    const unit = fixtureUnit({ min: 0 }, [opt('a')], {
      equippedWargear: ['twin', 'single'],
      wargearNames: { twin: 'Twin thing', single: 'Single thing' },
      equippedCounts: { twin: 2 },
    });
    expect(getWargearView(unit, { m: 1 }, undefined)[0].defaultWargear).toEqual([
      '2x Twin thing',
      'Single thing',
    ]);
  });
});

describe('huge stored counts from imported files (task 21.93)', () => {
  it('trimToLoweredCaps batches removals when a cap drops from null to 0', () => {
    const unit: Unit = {
      id: 'huge-trim',
      name: 'Huge Trim',
      faction: 'Test',
      role: 'HQ',
      basePoints: 10,
      stats: STATS,
      options: [],
      weapons: [],
      abilities: [],
      modelGroups: {
        m: {
          id: 'm',
          name: 'Leader',
          category: 'leader',
          stats: STATS,
          minQuantity: 1,
          maxQuantity: 1,
          equippedWargear: [],
          wargearGroups: [
            { id: 'main', name: 'Main', min: 1, max: 1, defaultOptionIds: ['a'] },
            { id: 'extra', name: 'Extra', min: 0, max: 1, defaultOptionIds: [] },
          ],
          availableOptions: [
            { id: 'a', name: 'A', description: 'A', groupId: 'main' },
            { id: 'b', name: 'B', description: 'B', groupId: 'main' },
            {
              id: 'x',
              name: 'X',
              description: 'X',
              groupId: 'extra',
              limitModifiers: [
                {
                  field: 'max',
                  op: 'set',
                  value: 0,
                  when: {
                    count: { kind: 'option', refs: [{ modelGroupId: 'm', optionId: 'a' }] },
                    op: 'equalTo',
                    value: 0,
                  },
                },
              ],
            },
          ],
        },
      },
    };
    const huge = 1_000_000_000;
    const picks = { m: { a: huge, x: huge } };
    const next = changeWargear(unit, { m: 1 }, picks, 'm', 'b', 'select');
    expect(next).toEqual({ m: { b: 1 } });
  });

  it('stripRedundantDefaults finishes quickly on a filled child group with huge parent counts', () => {
    const unit: Unit = {
      id: 'huge-lean',
      name: 'Huge Lean',
      faction: 'Test',
      role: 'HQ',
      basePoints: 10,
      stats: STATS,
      options: [],
      weapons: [],
      abilities: [],
      modelGroups: {
        m: {
          id: 'm',
          name: 'Walker',
          category: 'leader',
          stats: STATS,
          minQuantity: 1,
          maxQuantity: 1,
          equippedWargear: [],
          wargearGroups: [
            { id: 'outer', name: 'Outer', min: 1, max: 1, defaultOptionIds: ['p1'] },
            {
              id: 'inner',
              name: 'Inner',
              min: 2,
              max: 2,
              defaultOptionIds: ['d1', 'd2'],
              parentOptionId: 'p2',
            },
          ],
          availableOptions: [
            { id: 'p1', name: 'P1', description: 'P1', groupId: 'outer' },
            { id: 'p2', name: 'P2', description: 'P2', groupId: 'outer' },
            { id: 'd1', name: 'D1', description: 'D1', groupId: 'inner' },
            { id: 'd2', name: 'D2', description: 'D2', groupId: 'inner' },
          ],
        },
      },
    };
    const huge = 1_000_000_000;
    const next = stripRedundantDefaults(
      unit,
      { m: 1 },
      { m: { p1: huge, p2: huge, d1: huge, d2: huge } }
    );
    expect(next).toEqual({ m: { p2: huge } });
  });
});

describe('a lowered cap over a huge stored count (task 21.93)', () => {
  /** Runs `run`, failing after two seconds: a test timeout cannot stop a loop that never yields. */
  const inTime = <T>(run: () => T): T => runInNewContext('run()', { run }, { timeout: 2000 }) as T;
  /** `held` default weapons fill a slot of each model; the great weapon leaves `cap` of them. */
  const closing = (held: string[], cap: number): Unit =>
    fixtureUnit({}, [], {
      wargearGroups: [
        {
          id: 'g',
          name: 'Weapon',
          min: held.length,
          max: held.length,
          defaultOptionIds: held,
          limitModifiers: [
            {
              field: 'max',
              op: 'set',
              value: cap,
              when: {
                count: { kind: 'option', refs: [{ modelGroupId: 'm', optionId: 'great' }] },
                op: 'atLeast',
                value: 1,
              },
            },
          ],
        },
        { id: 'h', name: 'Great weapon', min: 0, max: 1, defaultOptionIds: [] },
      ],
      availableOptions: [
        ...held.map((id) => ({ id, description: id, groupId: 'g' })),
        { id: 'great', description: 'great', groupId: 'h' },
      ],
    });
  const huge = 1_000_000_000;

  it.each(['add', 'select'] as const)('takes a stored default off on "%s"', (action) => {
    const unit = closing(['a'], 0);
    const picks = { m: { a: huge } };
    const next = inTime(() => changeWargear(unit, { m: 1 }, picks, 'm', 'great', action));
    expect(next).toEqual({ m: { great: 1 } });
  });

  it.each([
    { cap: 0, left: { great: 1 } },
    { cap: 1, left: { a: 1, great: 1 } },
  ])('takes two stored defaults down to a cap of $cap', ({ cap, left }) => {
    const unit = closing(['a', 'b'], cap);
    const picks = { m: { a: huge, b: huge } };
    const next = inTime(() => changeWargear(unit, { m: 1 }, picks, 'm', 'great', 'select'));
    expect(next).toEqual({ m: left });
    expect(effectiveWargear(unit, { m: 1 }, next).m).toEqual(left);
  });
});
