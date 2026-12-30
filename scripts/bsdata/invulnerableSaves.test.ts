import { describe, expect, it } from 'vitest';
import type { ModelGroup, Unit, UnitStats } from '../../src/types/army';
import { applyInvulnerableSaves, readSaveAbility } from './invulnerableSaves';

/* Invented models and numbers. */

const line: UnitStats = {
  movement: 6,
  toughness: 3,
  save: '4+',
  wounds: 1,
  leadership: '7+',
  objectiveControl: 1,
};

const group = (name: string, more: Partial<ModelGroup> = {}): ModelGroup => ({
  id: name.toLowerCase().replace(/ /g, '-'),
  name,
  category: 'follower',
  stats: { ...line },
  minQuantity: 1,
  maxQuantity: 1,
  equippedWargear: [],
  availableOptions: [],
  ...more,
});

const save = (description: string, name = 'Invulnerable Save') => ({ name, description });

const unitOf = (
  groups: ModelGroup[],
  abilities: Unit['abilities'],
  more: Partial<Unit> = {}
): Unit => ({
  id: 'test',
  name: 'Test Squad',
  faction: 'Orks',
  role: 'ELITES',
  basePoints: 1,
  stats: { ...line },
  options: [],
  weapons: [],
  abilities,
  modelGroups: Object.fromEntries(groups.map((g) => [g.id, g])),
  ...more,
});

const run = (unit: Unit): string[] => {
  const problems = new Set<string>();
  applyInvulnerableSaves(unit, problems);
  return Array.from(problems);
};

/** The save fields of every model group, in order. */
const savesOf = (unit: Unit): Record<string, unknown>[] =>
  Object.values(unit.modelGroups ?? {}).map((g) =>
    Object.fromEntries(Object.entries(g.stats).filter(([key]) => key.startsWith('invulnerable')))
  );

describe('one form of text', () => {
  const plain = { invulnerableSave: '5+' };
  const ranged = { invulnerableSave: '5+', invulnerableSaveAgainst: 'ranged' };
  const meleeBetter = {
    invulnerableSave: '5+',
    invulnerableSaveBetter: '4+',
    invulnerableSaveBetterAgainst: 'melee',
  };

  it.each([
    ['This model has a 5+ invulnerable save.', plain],
    ['Models in this units have an invulnerable save of 5+', plain],
    ['The bearer has an invulnerable save of 5+.', plain],
    ['A Test Squad has a 5+ invulnerable save.', plain],
    ['5+', plain],
    ['This model has a 5+ invulnerable save against ranged attacks only.', ranged],
    ['^^This model has a 5+ invulnerable save against ranged attacks.^^', ranged],
    [
      '4+\n* This model has a 4+ invulnerable save against melee attacks.',
      { invulnerableSave: '4+', invulnerableSaveAgainst: 'melee' },
    ],
    [
      'This unit has a 5+ invulnerable save. This invulnerable save is improved to 4+ against melee attacks.',
      meleeBetter,
    ],
    [
      'Models in this unit have a 5+ invulnerable save. This invulnerable save is improved to 4+ against Psychic Attacks.',
      { ...meleeBetter, invulnerableSaveBetterAgainst: 'psychic' },
    ],
    [
      'This unit has a 5+ invulnerable save. This unit has a 4+ invulnerable save against melee attacks.',
      meleeBetter,
    ],
    [
      'This unit has a 5+ invulnerable save against ranged attacks, and 4+ invulnerable save against melee attacks.',
      meleeBetter,
    ],
    [
      'This model has a 5+ invulnerable save. You cannot re-roll invulnerable saving throws made for this model.',
      plain,
    ],
  ])('reads "%s"', (description, fields) => {
    const unit = unitOf([group('Test Squad')], [save(description)]);
    expect(run(unit)).toEqual([]);
    expect(savesOf(unit)).toEqual([fields]);
    expect(unit.stats).toEqual({ ...line, ...fields });
  });

  it('takes a name spelled "Invunerable" and one that carries the roll', () => {
    const unit = unitOf([group('Test Squad')], [save('5+', 'Invunerable Save (5+*)')]);
    expect(run(unit)).toEqual([]);
    expect(savesOf(unit)).toEqual([plain]);
  });

  it('names the item that limits the save', () => {
    const unit = unitOf(
      [group('Test Squad')],
      [
        save('This unit has a 2+ invulnerable save. (See Glowfield ability)'),
        { name: 'Glow Field', description: 'It can be lost.' },
      ]
    );
    expect(run(unit)).toEqual([]);
    expect(savesOf(unit)).toEqual([{ invulnerableSave: '2+', invulnerableSaveSee: 'Glow Field' }]);
  });

  it('reads a Shadow Field that states the roll, and passes over one that does not', () => {
    const stated =
      'An Overlord has an Invulnerable Save of 2+. You cannot re-roll it. It can be lost.';
    const unit = unitOf([group('Test Squad')], [{ name: 'Shadow Field', description: stated }]);
    expect(run(unit)).toEqual([]);
    expect(savesOf(unit)).toEqual([
      { invulnerableSave: '2+', invulnerableSaveSee: 'Shadow Field' },
    ]);
    expect(readSaveAbility('Shadowfield', 'It can be lost.', [])).toBe('none');
  });

  it('gives no statline a save for an item of another name', () => {
    const unit = unitOf(
      [group('Test Squad')],
      [{ name: 'Big Shield', description: 'The bearer has a 4+ invulnerable save.' }, 'Loud']
    );
    expect(run(unit)).toEqual([]);
    expect(savesOf(unit)).toEqual([{}]);
    expect(unit.stats).toEqual(line);
  });
});

describe('which models have it', () => {
  const squad = () => [group('Boss'), group('Grunt'), group('Hound')];
  const five = { invulnerableSave: '5+' };

  it.each([
    ["This unit's BOSS model has a 5+ invulnerable save"],
    ['Boss has a 5+ Invulnerable Save'],
    ['A Boss has a 5+ invulnerable save.'],
  ])('gives the named model only: "%s"', (description) => {
    const unit = unitOf(squad(), [save(description)]);
    expect(run(unit)).toEqual([]);
    expect(savesOf(unit)).toEqual([five, {}, {}]);
  });

  it('reads the roll from the name where the text names the models', () => {
    const unit = unitOf(squad(), [save('Grunt models only.', 'Invulnerable Save (5+*)')]);
    expect(run(unit)).toEqual([]);
    expect(savesOf(unit)).toEqual([{}, five, {}]);
  });

  it('leaves out the model the text excludes', () => {
    const text = 'Models in this unit (excluding the Hound) have a 5+ invulnerable save.';
    const unit = unitOf(squad(), [save(text)]);
    expect(run(unit)).toEqual([]);
    expect(savesOf(unit)).toEqual([five, five, {}]);
  });

  it('gives a model named in the entry name that entry, and the others the rest', () => {
    const unit = unitOf(squad(), [
      save('This model has a 5+ invulnerable save.'),
      save('This model has a 3+ invulnerable save.', 'Invulnerable Save (3+*) [Hound]'),
    ]);
    expect(run(unit)).toEqual([]);
    expect(savesOf(unit)).toEqual([five, five, { invulnerableSave: '3+' }]);
  });

  it('gives a unit of one model group the save whatever the name says', () => {
    const unit = unitOf([group('Loud Herald')], [save('5+', 'Invulnerable Save: Herald')]);
    expect(run(unit)).toEqual([]);
    expect(savesOf(unit)).toEqual([five]);
  });

  it('matches a model type name, and both its loadouts', () => {
    const typed = [
      group('Grunt w/ Axe', { typeId: 'grunt', typeName: 'Grunt' }),
      group('Grunt w/ Bow', { typeId: 'grunt', typeName: 'Grunt' }),
      group('Boss'),
    ];
    const unit = unitOf(typed, [save('Grunt has a 5+ invulnerable save.')]);
    expect(run(unit)).toEqual([]);
    expect(savesOf(unit)).toEqual([five, five, {}]);
  });
});

describe('a condition that reads like a name', () => {
  const stops = (unit: Unit, said: RegExp): void => {
    const before = JSON.stringify(unit);
    expect(run(unit)).toEqual([expect.stringMatching(said)]);
    expect(JSON.stringify(unit)).toBe(before);
  };
  const alone = () => [group('Test Trooper')];

  it.each([
    'During battle it has a 5+ invulnerable save.',
    'After moving it has a 5+ invulnerable save.',
    'It never has a 5+ invulnerable save.',
    'Friendly walkers nearby have a 5+ invulnerable save.',
  ])('stops the run on a unit of one model group: "%s"', (description) => {
    stops(unitOf(alone(), [save(description)]), /neither the unit nor its model/);
    stops(
      unitOf([], [save(description)], { modelGroups: undefined }),
      /neither the unit nor its model/
    );
  });

  it('stops it where the text only names the models and the name has the roll', () => {
    const entry = save('Battle-shocked models only.', 'Invulnerable Save (5+*)');
    stops(unitOf(alone(), [entry]), /neither the unit nor its model/);
  });

  it.each([
    'Invulnerable Save (while wounded)',
    'Invulnerable Save: against big attacks',
    'Invulnerable Save [after moving]',
  ])('stops it for an entry name that is one: "%s"', (name) => {
    stops(unitOf(alone(), [save('5+', name)]), /no known form/);
  });

  it.each([
    'Test Squad has a 5+ invulnerable save.',
    'A Test Trooper has a 5+ invulnerable save.',
    'The Test Squad has a 5+ invulnerable save.',
  ])('reads the unit or its model group: "%s"', (description) => {
    const unit = unitOf(alone(), [save(description)]);
    expect(run(unit)).toEqual([]);
    expect(savesOf(unit)).toEqual([{ invulnerableSave: '5+' }]);
  });

  it('matches a name that begins with an article', () => {
    const unit = unitOf([group('The Herald')], [save('The Herald has a 5+ invulnerable save.')]);
    expect(run(unit)).toEqual([]);
    expect(savesOf(unit)).toEqual([{ invulnerableSave: '5+' }]);
  });
});

describe('statlines', () => {
  const extra = { name: 'Small Ones', stats: { ...line, wounds: 9 } };

  it.each([
    ['Models in this unit have a 5+ invulnerable save.', { invulnerableSave: '5+' }],
    ['This model has a 5+ invulnerable save.', undefined],
    ['Test Squad has a 5+ invulnerable save.', undefined],
  ])('gives an extra statline only a save worded for the unit: "%s"', (description, fields) => {
    const unit = unitOf([group('Test Squad')], [save(description)], {
      extraProfiles: [{ ...extra }],
    });
    expect(run(unit)).toEqual([]);
    expect(unit.extraProfiles?.[0].stats).toEqual({ ...extra.stats, ...fields });
    expect(extra.stats.invulnerableSave).toBeUndefined();
  });

  it('copies a statline that groups and the unit share', () => {
    const shared: UnitStats = { ...line };
    const unit = unitOf(
      [group('Boss', { stats: shared }), group('Grunt', { stats: shared })],
      [save('Boss has a 5+ invulnerable save.')],
      { stats: shared }
    );
    expect(run(unit)).toEqual([]);
    expect(savesOf(unit)).toEqual([{ invulnerableSave: '5+' }, {}]);
    expect(unit.stats.invulnerableSave).toBe('5+');
    expect(shared).toEqual(line);
  });

  it('gives the unit statline the save of the first group with its six characteristics', () => {
    const tough = group('Tough', { stats: { ...line, toughness: 9 } });
    const unit = unitOf([tough, group('Grunt')], [save('Tough has a 5+ invulnerable save.')], {
      stats: { ...line },
    });
    expect(run(unit)).toEqual([]);
    expect(unit.stats).toEqual(line);
  });

  it('writes a unit without model groups on its own statline', () => {
    const unit = unitOf([], [save('5+')], { modelGroups: undefined });
    expect(run(unit)).toEqual([]);
    expect(unit.stats.invulnerableSave).toBe('5+');
  });
});

describe('what stops the run', () => {
  const stopped = (unit: Unit, said: RegExp): void => {
    const before = JSON.stringify(unit);
    const problems = run(unit);
    expect(problems.some((problem) => said.test(problem))).toBe(true);
    expect(problems.every((problem) => problem.startsWith('Orks / Test Squad: '))).toBe(true);
    expect(JSON.stringify(unit)).toBe(before);
  };
  const squad = () => [group('Boss'), group('Grunt')];

  it.each([
    'While leading a unit, this model has a 5+ invulnerable save.',
    'This model has a 5+ invulnerable save against big attacks.',
    'This model has a 7+ invulnerable save.',
    'Improves by one.',
    'While angry this model has a 5+ invulnerable save.',
    'Once per battle the bearer has a 5+ invulnerable save.',
  ])('a text in no known form: "%s"', (description) => {
    stopped(unitOf(squad(), [save(description)]), /no known form/);
  });

  it('a Shadow Field whose roll is in an unknown form', () => {
    const item = { name: 'Shadow Field', description: 'It gives a 2+ save sometimes.' };
    stopped(unitOf(squad(), [item]), /no known form/);
  });

  it('an item named by the text that the unit has not', () => {
    const text = 'This unit has a 2+ invulnerable save. (See Lost Charm ability)';
    stopped(unitOf(squad(), [save(text)]), /no known form/);
  });

  it.each([
    'Stranger has a 5+ invulnerable save.',
    'Models in this unit (excluding the Stranger) have a 5+ invulnerable save.',
  ])('a model no group of a unit with several is: "%s"', (description) => {
    stopped(unitOf(squad(), [save(description)]), /names "Stranger"/);
  });

  it.each([
    ['5+', '4+'],
    ['5+', 'This model has a 5+ invulnerable save against melee attacks.'],
    ['4+', 'This model has a 5+ invulnerable save against melee attacks.'],
    ['4+', 'This model has a 3+ invulnerable save against ranged attacks.'],
  ])("two saves that don't combine: %s and %s", (first, second) => {
    stopped(unitOf(squad(), [save(first), save(second)]), /don't combine/);
  });

  it('models of one type with different saves', () => {
    const typed = [
      group('Grunt w/ Axe', { typeId: 'grunt', typeName: 'Grunt' }),
      group('Grunt w/ Bow', { typeId: 'grunt', typeName: 'Grunt' }),
    ];
    const one = save('5+', 'Invulnerable Save [Grunt w/ Axe]');
    stopped(unitOf(typed, [one]), /different saves/);
  });

  it('a save that reaches no statline', () => {
    const text = 'Models in this unit (excluding the Test Squad) have a 5+ invulnerable save.';
    stopped(unitOf([group('Test Squad')], [save(text)]), /reaches no statline/);
  });
});
