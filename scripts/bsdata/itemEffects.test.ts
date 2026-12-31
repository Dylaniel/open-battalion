/** Made-up units and items: every name and number is invented. */
import { describe, expect, it } from 'vitest';
import type { ModelGroup, Unit, UnitStats } from '../../src/types/army';
import {
  applyItemEffects,
  readItemAbility,
  unusedItemRows,
  type ItemDiagnostics,
  type ItemTables,
} from './itemEffects';

const read = (description: string, name = 'Gizmo') => readItemAbility(name, description);

describe('readItemAbility', () => {
  it.each([
    ['The bearer has a 3+ invulnerable save.', { set: { invulnerableSave: '3+' } }],
    ['the bearer has a 3+ Invulnerable save', { set: { invulnerableSave: '3+' } }],
    [
      'The bearer has a 3+ invulnerable save and each time an attack is allocated to the bearer, ' +
        'subtract 1 from the Damage characteristic of that attack.',
      { set: { invulnerableSave: '3+' } },
    ],
    [
      'The bearer has a 3+ invulnerable save, but it loses the **^^Widget^^** keyword.',
      { set: { invulnerableSave: '3+' } },
    ],
    [
      'Models in the bearer’s unit have a 3+ invulnerable save.',
      { set: { invulnerableSave: '3+' }, wholeUnit: true },
    ],
    [
      'Models in the bearer’s unit have a 3+ invulnerable save. In addition, once per battle, ' +
        'something happens. When it does, they have the Feel No Pain 6+ ability.',
      { set: { invulnerableSave: '3+' }, wholeUnit: true },
    ],
    [
      'While the bearer is leading a unit, models in that unit have a 3+ invulnerable save.',
      { set: { invulnerableSave: '3+' }, when: 'leading' },
    ],
    [
      'While the bearer is leading a unit, models in that unit have a 3+ invulnerable save ' +
        'against ranged attacks.',
      { set: { invulnerableSave: '3+' }, against: 'ranged', when: 'leading' },
    ],
    [
      'The bearer has a Move characteristic of 9" and a Save characteristic of 2+.',
      { set: { movement: 9, save: '2+' } },
    ],
    [
      'The bearer has a Save characteristic of 2+ and a Move characteristic of 9".',
      { set: { movement: 9, save: '2+' } },
    ],
    ['The bearer has a Wounds characteristic of 9', { set: { wounds: 9 } }],
    ['The bearer can Fly and has a Move characteristic of 9".', { set: { movement: 9 } }],
    [
      'The bearer has a Move characteristic of 9" and can move over models and terrain features ' +
        'as if they were not there.',
      { set: { movement: 9 } },
    ],
    [
      'If equipped with a Widget Platform, this FORTIFICATION has a Wounds characteristic of 9.',
      { set: { wounds: 9 } },
    ],
    ["Add 2 to the bearer's Wounds characteristic.", { add: { wounds: 2 } }],
    [
      "Add 2 to the bearer's Toughness characteristic, but it no longer has the Widget ability.",
      { add: { toughness: 2 } },
    ],
    [
      "While the bearer's unit is not Battle-shocked, add 2 to the bearer's Objective Control " +
        'characteristic.',
      { add: { objectiveControl: 2 } },
    ],
    [
      "Add 2 to the Objective Control characteristic of models in the bearer's unit.",
      { add: { objectiveControl: 2 }, wholeUnit: true },
    ],
    [
      "Models in the bearer's unit have a Leadership characteristic of 5+",
      { set: { leadership: '5+' }, wholeUnit: true },
    ],
    [
      "Improve the Leadership characteristic of models in the bearer's unit by 2.",
      { add: { leadership: -2 }, wholeUnit: true },
    ],
    [
      "While the bearer's unit is within range of one or more objective markers you control, " +
        "improve the Leadership characteristic of models in the bearer's unit by 2.",
      { add: { leadership: -2 }, wholeUnit: true, when: 'objective' },
    ],
  ])('reads %s', (text, expected) => {
    expect(read(text)).toEqual(expected);
  });

  it.each([
    'The bearer has a 3+ invulnerable save against melee attacks.',
    'The bearer has a 3+ invulnerable save until it is hit.',
    'The bearer has a 3+ invulnerable save and each time an attack is made, it has another ' +
      'invulnerable save, subtract 1 from the Damage characteristic of that attack.',
    'Models in the bearer’s unit have a 3+ invulnerable save. In addition, once per battle, ' +
      'add 1 to the Wounds characteristic. When it does, they have the Feel No Pain 6+ ability.',
    'The bearer has a Toughness characteristic of 9.',
    'The bearer has a Move characteristic of 9+.',
    'The bearer has a Wounds characteristic of 9 and a Wounds characteristic of 8.',
    "Add 1 to the bearer's Leadership characteristic.",
    "Add 1 to the bearer's Save characteristic.",
    "Improve the Wounds characteristic of models in the bearer's unit by 1.",
    'While the bearer is wounded, the bearer has a Wounds characteristic of 9.',
    'If equipped with a Widget, this model has a 4+ invulnerable save.',
  ])('does not read %s', (text) => {
    expect(read(text)).toBe('unread');
  });

  it.each([
    'The bearer has +1 Wounds.',
    'Add 1 to the Wounds of the bearer.',
    "The bearer's Objective Control is 9.",
    'The bearer has Toughness 9.',
    'If equipped with a Widget, this model has a Save of 2+.',
    'Increase the bearer\'s Move by 2".',
    'The Leadership of the bearer is 5+.',
  ])('stops on a rewording it has no form for: %s', (text) => {
    expect(read(text)).toBe('unread');
  });

  it.each([
    'Each time the bearer is destroyed, on a 4+ the attacker suffers 3 mortal wounds.',
    'Once per battle, the bearer regains up to 3 lost wounds.',
    "The bearer's unit suffers D3 wounds.",
    'The bearer scores Critical Wounds on a 5+.',
    "The bearer's unit must take a Leadership test, subtracting 1 from the result.",
    'Each time the bearer makes a Normal move, it can move up to 6".',
    'The bearer can make a move of up to 6".',
    'After the bearer moves, pick a unit it passed during that move and roll six D6: on 5+, 1 hit.',
    "Add 1 to the Attacks characteristic of the bearer's weapons.",
    'The bearer has the Feel No Pain 5+ ability. It cannot save this model.',
  ])('takes no item from %s', (text) => {
    expect(read(text)).toBe('none');
  });

  it('takes no item from a save entry, the Shadow Field or a text with no bearer', () => {
    const text = 'The bearer has a 3+ invulnerable save.';

    expect(read(text, 'Invulnerable Save (3+)')).toBe('none');
    expect(read(text, 'Invunerable Save')).toBe('none');
    expect(read(text, 'Shadowfield')).toBe('none');
    expect(read('This model has a 3+ invulnerable save.')).toBe('none');
    expect(read("Add 1 to the bearer's Attacks characteristic.")).toBe('none');
  });

  it('takes nothing from a text that lowers an enemy number', () => {
    expect(
      read(
        'While an enemy unit is within 6" of the bearer, worsen the Leadership characteristic ' +
          'of models in that unit by 1.'
      )
    ).toBe('none');
  });
});

const stats = (extra: Partial<UnitStats> = {}): UnitStats => ({
  movement: 6,
  toughness: 4,
  save: '4+',
  wounds: 2,
  leadership: '7+',
  objectiveControl: 2,
  ...extra,
});

/** A group; an option is "id=Name", a default one "*id=Name", all in one choice group. */
const group = (id: string, options: string[] = [], extra: Partial<ModelGroup> = {}): ModelGroup => {
  const parsed = options.map((entry) => entry.replace(/^\*/, '').split('='));
  return {
    id,
    name: id,
    category: 'follower',
    stats: stats(),
    minQuantity: 1,
    maxQuantity: 5,
    equippedWargear: [],
    availableOptions: parsed.map(([optionId, name]) => ({
      id: optionId,
      name,
      description: name,
      groupId: 'slot',
    })),
    wargearGroups: [
      {
        id: 'slot',
        name: 'Slot',
        min: 0,
        max: 1,
        defaultOptionIds: options.filter((e) => e[0] === '*').map((e) => e.slice(1).split('=')[0]),
      },
    ],
    ...extra,
  };
};

const INVULNERABLE = 'The bearer has a 3+ invulnerable save.';
const WOUNDS = 'The bearer has a Wounds characteristic of 5.';
const ADDS = "Add 1 to the bearer's Wounds characteristic.";
const BANNER = "Add 1 to the Objective Control characteristic of models in the bearer's unit.";

const unit = (
  abilities: [string, string][],
  groups: ModelGroup[],
  extra: Partial<Unit> = {}
): Unit => ({
  id: 'test-guard',
  name: 'Test Guard',
  faction: 'Test Guild',
  role: 'ELITES',
  basePoints: 10,
  stats: stats(),
  options: [],
  weapons: [],
  abilities: abilities.map(([name, description]) => ({ name, description })),
  modelGroups: Object.fromEntries(groups.map((g) => [g.id, g])),
  ...extra,
});

const NO_TABLES: ItemTables = { holders: [], inStatline: [] };

const apply = (made: Unit, tables: ItemTables = NO_TABLES): ItemDiagnostics => {
  const diagnostics: ItemDiagnostics = { problems: new Set(), met: new Set() };
  applyItemEffects(made, 'sheet-1', diagnostics, tables);
  return diagnostics;
};

const effects = (made: Unit) =>
  Object.fromEntries(Object.entries(made.modelGroups ?? {}).map(([id, g]) => [id, g.itemEffects]));

const problems = (made: Unit, tables?: ItemTables): string[] =>
  Array.from(apply(made, tables).problems);

describe('applyItemEffects: holders', () => {
  it('takes the options that name the item, and else the whole group', () => {
    const made = unit(
      [['Slab', INVULNERABLE]],
      [
        group('boss', ['a=Axe and Slab', 'b=Slab', 'c=Axe']),
        group('troop', [], { wargearNames: { slab: 'Slab' }, equippedWargear: ['slab'] }),
        group('Guard with Slab'),
        group('runt', ['d=Slabs', 'e=Megaslab']),
      ]
    );

    expect(problems(made)).toEqual([]);
    expect(effects(made)).toEqual({
      boss: [{ name: 'Slab', set: { invulnerableSave: '3+' }, optionIds: ['a', 'b'] }],
      troop: [{ name: 'Slab', set: { invulnerableSave: '3+' } }],
      'Guard with Slab': [{ name: 'Slab', set: { invulnerableSave: '3+' } }],
      runt: undefined,
    });
  });

  it('adds the table holder to what names find', () => {
    const made = unit([['Slab', INVULNERABLE]], [group('boss', ['a=Slab']), group('mate')]);
    const tables: ItemTables = {
      holders: [{ datasheetId: 'sheet-1', item: 'Slab', group: 'mate' }],
      inStatline: [],
    };
    const diagnostics = apply(made, tables);

    expect(Array.from(diagnostics.problems)).toEqual([]);
    expect(effects(made).mate).toEqual([{ name: 'Slab', set: { invulnerableSave: '3+' } }]);
    expect(unusedItemRows(diagnostics.met, tables)).toEqual([]);
  });

  it('keeps the options of a group that holds the item by default', () => {
    const made = unit(
      [['Slab', INVULNERABLE]],
      [group('boss', ['*a=Slab'], { wargearNames: { slab: 'Slab' }, equippedWargear: ['slab'] })]
    );

    expect(problems(made)).toEqual([]);
    expect(effects(made).boss?.[0].optionIds).toEqual(['a']);
  });

  it('writes unit gear on the unit', () => {
    const made = unit([['Flag', BANNER]], [group('boss')], {
      unitWargearOptions: [{ id: 'flag', name: 'Flag', description: 'Flag' }],
    });

    expect(problems(made)).toEqual([]);
    expect(made.itemEffects).toEqual([
      { name: 'Flag', add: { objectiveControl: 1 }, optionIds: ['flag'], wholeUnit: true },
    ]);
    expect(effects(made).boss).toBeUndefined();
  });

  it('writes one item the same way on every group, keys in one order', () => {
    const made = unit([['Flag', BANNER]], [group('Flag one'), group('two', ['a=Flag'])]);
    apply(made);

    const [one, two] = Object.values(effects(made)).map((list) => list?.[0]);
    expect(Object.keys(one ?? {})).toEqual(['name', 'add', 'wholeUnit']);
    expect(Object.keys(two ?? {})).toEqual(['name', 'add', 'optionIds', 'wholeUnit']);
  });

  it('leaves a unit with no items as it is', () => {
    const made = unit([['Rule', 'This model hits harder.']], [group('boss', ['a=Slab'])]);
    const before = JSON.stringify(made);

    expect(problems(made)).toEqual([]);
    expect(JSON.stringify(made)).toBe(before);
  });
});

describe('applyItemEffects: numbers a statline already counts', () => {
  it('writes nothing for a fixed holder whose statline shows the set number', () => {
    const made = unit(
      [['Slab', WOUNDS]],
      [group('Guard with Slab', [], { stats: stats({ wounds: 5 }) }), group('boss', ['a=Slab'])]
    );

    expect(problems(made)).toEqual([]);
    expect(effects(made)['Guard with Slab']).toBeUndefined();
    expect(effects(made).boss).toEqual([{ name: 'Slab', set: { wounds: 5 }, optionIds: ['a'] }]);
  });

  const LEADS = "Models in the bearer's unit have a Leadership characteristic of 5+.";
  const shows = stats({ leadership: '5+' });

  it('stops where a fixed holder shows what it sets for the unit and others do not', () => {
    const made = unit(
      [['Flag', LEADS]],
      [group('Boss with Flag', [], { stats: shows }), group('troop')]
    );

    expect(problems(made)).toEqual([
      'Test Guild / Test Guard: "Flag": Boss with Flag already shows what it sets for the unit, ' +
        'so the other models would never get it',
    ]);
    expect(effects(made).troop).toBeUndefined();
  });

  it('writes nothing where every group shows what a fixed holder sets for the unit', () => {
    const made = unit(
      [['Flag', LEADS]],
      [group('Boss with Flag', [], { stats: shows }), group('troop', [], { stats: shows })]
    );

    expect(problems(made)).toEqual([]);
    expect(effects(made)).toEqual({ 'Boss with Flag': undefined, troop: undefined });
  });

  it('keeps an invulnerable save the statline already has', () => {
    const made = unit(
      [['Slab', INVULNERABLE]],
      [group('Guard with Slab', [], { stats: stats({ invulnerableSave: '3+' }) })]
    );

    expect(problems(made)).toEqual([]);
    expect(effects(made)['Guard with Slab']).toHaveLength(1);
  });

  it('stops for an item that can be put back and is already counted', () => {
    const made = unit(
      [['Slab', WOUNDS]],
      [group('boss', ['a=Slab'], { stats: stats({ wounds: 5 }) })]
    );

    expect(problems(made)).toEqual([
      'Test Guild / Test Guard: "Slab": boss already shows it, but can put it back',
    ]);
    expect(effects(made).boss).toBeUndefined();
  });

  it('stops for unit gear every statline already shows', () => {
    const made = unit(
      [['Flag', "Models in the bearer's unit have a Leadership characteristic of 7+."]],
      [group('boss')],
      { unitWargearOptions: [{ id: 'flag', name: 'Flag', description: 'Flag' }] }
    );

    expect(problems(made)[0]).toContain('every statline already shows it');
  });

  const counted = {
    datasheetId: 'sheet-1',
    item: 'Flag',
    group: 'Guard with Flag',
    reference: 'guard',
  };
  const flagUnit = (objectiveControl: number): Unit =>
    unit(
      [['Flag', BANNER]],
      [group('Guard with Flag', [], { stats: stats({ objectiveControl }) }), group('guard')]
    );

  it('marks a counted group of a whole-unit item', () => {
    const made = flagUnit(3);
    const tables: ItemTables = { holders: [], inStatline: [counted] };
    const diagnostics = apply(made, tables);

    expect(Array.from(diagnostics.problems)).toEqual([]);
    expect(effects(made)['Guard with Flag']).toEqual([
      { name: 'Flag', add: { objectiveControl: 1 }, wholeUnit: true, inStatline: true },
    ]);
    expect(unusedItemRows(diagnostics.met, tables)).toEqual([]);
  });

  it('writes nothing for a counted group of a bearer-only item', () => {
    const made = unit(
      [['Flag', ADDS]],
      [group('Guard with Flag', [], { stats: stats({ wounds: 3 }) }), group('guard')]
    );

    expect(problems(made, { holders: [], inStatline: [counted] })).toEqual([]);
    expect(effects(made)['Guard with Flag']).toBeUndefined();
  });

  it('stops for a counted row the numbers do not bear out', () => {
    expect(problems(flagUnit(2), { holders: [], inStatline: [counted] })[0]).toContain(
      'is not guard with the item counted'
    );
  });

  it('stops for a counted row on an item that can be taken off', () => {
    const made = unit(
      [['Flag', BANNER]],
      [group('bearer', ['a=Flag'], { stats: stats({ objectiveControl: 3 }) }), group('guard')]
    );
    const tables: ItemTables = { holders: [], inStatline: [{ ...counted, group: 'bearer' }] };

    expect(problems(made, tables)[0]).toContain(
      'the counted row of bearer is for a fixed, added number'
    );
  });

  it('stops for a fixed holder that differs by the amount and has no row', () => {
    expect(problems(flagUnit(3))[0]).toContain('may already count it');
  });

  it('writes an added number where the statline does not differ', () => {
    const made = flagUnit(2);

    expect(problems(made)).toEqual([]);
    expect(effects(made)['Guard with Flag']).toHaveLength(1);
  });
});

describe('applyItemEffects: stops', () => {
  it('names the unit and item of a text in no form', () => {
    const made = unit(
      [['Slab', 'The bearer has a 3+ invulnerable save against melee attacks.']],
      [group('boss', ['a=Slab'])]
    );

    expect(problems(made)).toEqual([
      'Test Guild / Test Guard: no known form reads the item "Slab"',
    ]);
    expect(effects(made).boss).toBeUndefined();
  });

  it('stops for two abilities of one name that differ', () => {
    const made = unit(
      [
        ['Slab', INVULNERABLE],
        ['Slab', WOUNDS],
      ],
      [group('boss', ['a=Slab'])]
    );

    expect(problems(made)[0]).toContain('two abilities "Slab" say different things');
  });

  it('stops where no model holds the item', () => {
    expect(problems(unit([['Slab', INVULNERABLE]], [group('boss', ['a=Megaslab'])]))[0]).toContain(
      'no model is found to hold the item "Slab"'
    );
  });

  it('stops for unit gear whose text is about its bearer', () => {
    const made = unit([['Slab', INVULNERABLE]], [group('boss')], {
      unitWargearOptions: [{ id: 'slab', name: 'Slab', description: 'Slab' }],
    });

    expect(problems(made)[0]).toContain('is unit gear, but its text gives it to its bearer only');
  });

  it('stops where a fixed item has only options that are no default', () => {
    const made = unit(
      [['Slab', INVULNERABLE]],
      [group('boss', ['a=Slab'], { wargearNames: { slab: 'Slab' }, equippedWargear: ['slab'] })]
    );

    expect(problems(made)[0]).toContain('the fixed copies would be lost');
  });

  it('stops where a choice group replaces the carried item', () => {
    const made = unit(
      [['Slab', INVULNERABLE]],
      [
        group('boss', [], {
          wargearNames: { slab: 'Slab' },
          equippedWargear: ['slab'],
          wargearGroups: [
            { id: 'w', name: 'W', min: 0, max: 1, defaultOptionIds: [], replaces: ['slab'] },
          ],
        }),
      ]
    );

    expect(problems(made)[0]).toContain('a choice group replaces it');
  });

  it('stops for two items in one option', () => {
    const made = unit(
      [
        ['Slab', INVULNERABLE],
        ['Great Slab', INVULNERABLE],
      ],
      [group('boss', ['a=Great Slab'])]
    );

    expect(problems(made)).toContain(
      'Test Guild / Test Guard: the option a matches the items Slab and Great Slab'
    );
  });

  it('stops for a row whose item or group is gone, and lists rows of no unit', () => {
    const tables: ItemTables = {
      holders: [
        { datasheetId: 'sheet-1', item: 'Gone', group: 'boss' },
        { datasheetId: 'sheet-1', item: 'Slab', group: 'nobody' },
        { datasheetId: 'sheet-2', item: 'Slab', group: 'boss' },
      ],
      inStatline: [{ datasheetId: 'sheet-2', item: 'Slab', group: 'boss', reference: 'mate' }],
    };
    const made = unit([['Slab', INVULNERABLE]], [group('boss', ['a=Slab'])]);
    const diagnostics = apply(made, tables);

    expect(Array.from(diagnostics.problems)).toEqual([
      'Test Guild / Test Guard: a table row names the item "Gone", which is gone',
      'Test Guild / Test Guard: a table row names the group nobody, which is gone',
    ]);
    expect(unusedItemRows(diagnostics.met, tables)).toEqual([
      'holder|sheet-2|Slab|boss',
      'counted|sheet-2|Slab|boss',
    ]);
  });
});
