import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Army, ModelGroup, Unit, UnitStats } from '../types/army';
import { getBattleModeRules } from './battleModeRules';
import { shownAbilities } from './chapterRule';
import {
  formatInvulnerableSave,
  invulnerableSaveLines,
  invulnerableSaveRuleNames,
  pickerSaveLines,
} from './invulnerableSave';
import { describePickChanges, resolveUnit } from './resolveUnit';
import { hydrateArmies, toStoredArmy } from './storedArmyHydration';
import { heroWith, HERO } from './testCrucibleUnit';
import { HAS_REAL_DATA, loadRealFactionSync, REAL_DATA_DIR } from './testRealData';
import { createArmyUnit } from './unitUtils';

/* Invented units and numbers. */

const plain: UnitStats = {
  movement: 6,
  toughness: 4,
  save: '3+',
  wounds: 2,
  leadership: '7+',
  objectiveControl: 1,
};
const saved: UnitStats = { ...plain, invulnerableSave: '5+' };
const ranged: UnitStats = { ...saved, invulnerableSaveAgainst: 'ranged' };
const better: UnitStats = {
  ...saved,
  invulnerableSaveBetter: '4+',
  invulnerableSaveBetterAgainst: 'melee',
};
const item: UnitStats = { ...plain, invulnerableSave: '2+', invulnerableSaveSee: 'Glow Field' };

const group = (name: string, stats: UnitStats): ModelGroup => ({
  id: name.toLowerCase().replace(/ /g, '-'),
  name,
  category: 'follower',
  stats,
  minQuantity: 1,
  maxQuantity: 1,
  equippedWargear: [],
  availableOptions: [],
});

const unitOf = (groups: ModelGroup[], more: Partial<Unit> = {}): Unit => ({
  id: 'squad',
  name: 'Test Squad',
  faction: 'Orks',
  role: 'ELITES',
  basePoints: 100,
  stats: groups[0]?.stats ?? plain,
  options: [],
  weapons: [],
  abilities: ['Invulnerable Save', 'Invunerable Save (5+)', 'Glow Field', 'Loud'],
  modelGroups: Object.fromEntries(groups.map((g) => [g.id, g])),
  pointTiers: [{ composition: Object.fromEntries(groups.map((g) => [g.id, 1])), points: 100 }],
  ...more,
});

const army = (unit: Unit, edition: Army['edition'] = '10th'): Army => ({
  id: 'a',
  armyName: 'Test',
  edition,
  faction: 'Orks',
  detachment: '',
  points: 2000,
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [unit],
  alliedUnits: [],
});

describe('the value and its lines', () => {
  it.each([
    [plain, '—', []],
    [saved, '5+', []],
    [ranged, '5+*', ['INV: against ranged attacks only']],
    [better, '5+*', ['INV: 4+ against melee attacks']],
    [item, '2+*', ['INV: see Glow Field']],
    [{ ...saved, invulnerableSaveCondition: 'as printed' }, '5+', ['INV: as printed']],
    [{ ...plain, invulnerableSave: '-', invulnerableSaveCondition: 'x' }, '—', []],
  ] as [UnitStats, string, string[]][])('%j', (stats, value, lines) => {
    expect(formatInvulnerableSave(stats)).toBe(value);
    expect(invulnerableSaveLines(stats)).toEqual(lines);
  });
});

describe('the picker', () => {
  it('names the types that have each save where they differ', () => {
    const unit = unitOf([group('Boss', saved), group('Grunt', plain), group('Hound', ranged)]);
    expect(pickerSaveLines(unit)).toEqual([
      'INV 5+: Boss',
      'INV 5+*: Hound (against ranged attacks only)',
    ]);
  });

  it('names an extra statline where no other statline has a save', () => {
    const rider = [{ name: 'Rider', stats: ranged }];
    const ridden = unitOf([group('Walker', plain)], { extraProfiles: rider });
    const flat = unitOf([], { modelGroups: undefined, extraProfiles: rider });
    for (const unit of [ridden, flat]) {
      expect(pickerSaveLines(unit)).toEqual(['INV 5+*: Rider (against ranged attacks only)']);
    }
    const walking = unitOf([group('Walker', saved)], {
      extraProfiles: [{ name: 'Rider', stats: plain }],
    });
    expect(pickerSaveLines(walking)).toEqual([]);
  });

  it('says nothing where every type has the same save, or none', () => {
    expect(pickerSaveLines(unitOf([group('Boss', saved), group('Grunt', { ...saved })]))).toEqual(
      []
    );
    expect(pickerSaveLines(unitOf([group('Boss', plain), group('Grunt', plain)]))).toEqual([]);
  });
});

describe('the rules Battle Mode lists', () => {
  it('gives one name for a save every model has, with its condition', () => {
    const unit = unitOf([group('Boss', ranged), group('Grunt', { ...ranged })]);
    expect(invulnerableSaveRuleNames(unit)).toEqual([
      'Invulnerable Save 5+ (against ranged attacks only)',
    ]);
  });

  it('names the models where a model or an extra statline differs', () => {
    const some = unitOf([group('Boss', saved), group('Grunt', plain)]);
    expect(invulnerableSaveRuleNames(some)).toEqual(['Invulnerable Save 5+ (Boss)']);
    const ridden = unitOf([group('Walker', ranged)], {
      extraProfiles: [{ name: 'Rider', stats: plain }],
    });
    expect(invulnerableSaveRuleNames(ridden)).toEqual([
      'Invulnerable Save 5+ (against ranged attacks only; Walker)',
    ]);
    const shared = unitOf([group('Walker', saved)], {
      extraProfiles: [{ name: 'Rider', stats: saved }],
    });
    expect(invulnerableSaveRuleNames(shared)).toEqual(['Invulnerable Save 5+']);
  });

  it('reads a unit without model groups, and gives a unit without a save nothing', () => {
    expect(invulnerableSaveRuleNames(unitOf([], { stats: saved }))).toEqual([
      'Invulnerable Save 5+',
    ]);
    expect(invulnerableSaveRuleNames(unitOf([group('Boss', plain)]))).toEqual([]);
  });

  it('lists the card in every phase in place of the datasheet line', () => {
    const unit = unitOf([group('Boss', saved)]);
    for (const phase of ['Shooting', 'Fight'] as const) {
      const rules = getBattleModeRules(army(unit), phase);
      expect(rules.noPhase.map((rule) => rule.ruleName)).toEqual([
        'Invulnerable Save 5+',
        'Glow Field',
        'Loud',
      ]);
      expect(rules.noPhase[0]).toEqual({
        unitId: 'squad',
        unitName: 'Test Squad',
        ruleName: 'Invulnerable Save 5+',
        source: 'Ability',
        phases: [],
      });
    }
  });

  it('adds no card to an 11th edition army', () => {
    const rules = getBattleModeRules(army(unitOf([group('Boss', saved)]), '11th'), 'All');
    expect(rules.forPhase.map((rule) => rule.ruleName)).not.toContain('Invulnerable Save 5+');
    expect(rules.forPhase).toHaveLength(4);
  });
});

describe('the datasheet save line', () => {
  const tenth = { faction: 'Orks', edition: '10th' } as const;
  const all = ['Invulnerable Save', 'Invunerable Save (5+)', 'Glow Field', 'Loud'];

  it('is left out where a statline shows the number, the item stays', () => {
    const some = unitOf([group('Boss', saved), group('Grunt', plain)]);
    expect(shownAbilities(some, tenth)).toEqual(['Glow Field', 'Loud']);
    const extraOnly = unitOf([group('Boss', plain)], {
      extraProfiles: [{ name: 'Rider', stats: saved }],
    });
    expect(shownAbilities(extraOnly, tenth)).toEqual(['Glow Field', 'Loud']);
  });

  it('stays where no statline has a save, and in an 11th edition army', () => {
    expect(shownAbilities(unitOf([group('Boss', plain)]), tenth)).toEqual(all);
    const eleventh = { faction: 'Orks', edition: '11th' } as const;
    expect(shownAbilities(unitOf([group('Boss', saved)]), eleventh)).toEqual(all);
  });
});

describe('a [Crucible] pick', () => {
  it('brings its save without the conditions of the old one', () => {
    const unit = heroWith('sky');
    const old: UnitStats = { ...better, invulnerableSaveSee: 'Glow Field' };
    unit.stats = { ...unit.stats, ...old };
    unit.modelGroups![HERO].stats = { ...unit.modelGroups![HERO].stats, ...old };
    const drawn = resolveUnit(unit).modelGroups![HERO].stats;
    expect(formatInvulnerableSave(drawn)).toBe('5+');
    expect(invulnerableSaveLines(drawn)).toEqual([]);
    expect(describePickChanges(unit).characteristics).toContain('invulnerableSave');
    expect(describePickChanges(unit).characteristics).not.toContain('invulnerableSaveBetter');
  });

  it('is listed in Battle Mode while the pick is held', () => {
    const names = (unit: Unit): string[] =>
      getBattleModeRules(army(unit), 'All').forPhase.map((rule) => rule.ruleName);
    expect(names(heroWith('sky'))).toContain('Invulnerable Save 5+');
    expect(names(heroWith())).not.toContain('Invulnerable Save 5+');
  });
});

describe('an army saved before the numbers', () => {
  it('loads with them from the datasheet, and stores none of them', async () => {
    const stored = toStoredArmy(army(createArmyUnit(unitOf([group('Boss', plain)]))));
    const sheet = unitOf([group('Boss', better)]);

    const { armies } = await hydrateArmies([stored], async () => [sheet]);
    const [unit] = armies[0].otherDatasheets;

    expect(invulnerableSaveRuleNames(unit)).toEqual([
      'Invulnerable Save 5+ (4+ against melee attacks)',
    ]);
    expect(toStoredArmy(armies[0])).toEqual(stored);
    expect(JSON.stringify(stored)).not.toMatch(/invulnerable/i);
  });
});

describe.skipIf(!HAS_REAL_DATA)('the saves of the public data', () => {
  const units = (): Unit[] =>
    fs
      .readdirSync(REAL_DATA_DIR)
      .flatMap((file) => loadRealFactionSync(file.replace(/\.json$/, '')));
  const statlines = (unit: Unit): UnitStats[] => [
    ...Object.values(unit.modelGroups ?? {}).map((g) => g.stats),
    ...(unit.extraProfiles ?? []).map((profile) => profile.stats),
  ];
  const abilityNames = (unit: Unit): string[] =>
    unit.abilities.map((a) => (typeof a === 'string' ? a : a.name));

  it('has a save on a statline of every unit with a save line', () => {
    const lost = units().filter(
      (unit) =>
        abilityNames(unit).some((name) => /^invul?nerable save\b/i.test(name)) &&
        statlines(unit).every((stats) => stats.invulnerableSave === undefined)
    );
    expect(lost.map((unit) => unit.faction + ' / ' + unit.name)).toEqual([]);
  });

  it('holds real rolls, whole pairs and items the unit has', () => {
    const roll = /^[2-6]\+$/;
    for (const unit of units()) {
      for (const stats of [unit.stats, ...statlines(unit)]) {
        const at = unit.faction + ' / ' + unit.name;
        const fields = Object.keys(stats).filter((key) => key.startsWith('invulnerableSave'));
        if (fields.length === 0) continue;
        expect(stats.invulnerableSave, at).toMatch(roll);
        expect(stats.invulnerableSaveBetter === undefined, at).toBe(
          stats.invulnerableSaveBetterAgainst === undefined
        );
        if (stats.invulnerableSaveBetter !== undefined) {
          expect(stats.invulnerableSaveBetter, at).toMatch(roll);
        }
        if (stats.invulnerableSaveSee !== undefined) {
          expect(abilityNames(unit), at).toContain(stats.invulnerableSaveSee);
        }
      }
    }
  });
});
