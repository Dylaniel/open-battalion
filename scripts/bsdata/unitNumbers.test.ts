import { describe, expect, it } from 'vitest';
import type { Unit } from '../../src/types/army';
import {
  NUMBER_TABLES,
  SECOND_PASSENGER,
  applyUnitNumbers,
  readOrders,
  readTransport,
  unusedNumberRows,
} from './unitNumbers';
import type { BoxText, NumberRun, NumberTables } from './unitNumbers';

/** Invented texts, numbers and ids throughout. */
const tables: NumberTables = {
  passengerNotes: ['note'],
  secondPassenger: ['second'],
  countsUnits: ['whole'],
  byPick: [
    { datasheetId: 'one-text', modelGroupId: 'wagon', optionId: 'big-gun' },
    {
      datasheetId: 'two-texts',
      modelGroupId: 'wagon',
      optionId: 'web',
      profiles: { base: 'p1', withPick: 'p2' },
    },
  ],
};

const box = (text: string, more: Partial<BoxText> = {}): BoxText => ({
  name: 'Transport',
  text,
  typed: true,
  ...more,
});
const holds = (n: number, rest = ''): string =>
  `This model has a transport capacity of ${n} WIDGET models. ${rest}`;
const read = (id: string, ...boxes: BoxText[]) => readTransport(id, boxes, tables);

describe('readTransport', () => {
  it('reads the number of each form', () => {
    expect(read('a', box(holds(9)))).toEqual({ capacity: 9, problems: [] });
    expect(
      read('a', box('This FORTIFICATION has a transport capacity of 7 WIDGET models.')).capacity
    ).toBe(7);
    expect(
      read('a', box('This Fortification has a transport capacity of 7 models.')).capacity
    ).toBe(7);
    expect(
      read('a', box('■ This model has a^^ transport**\n capacity of 4 WIDGET models.')).capacity
    ).toBe(4);
    expect(
      read(
        'second',
        box('This model has a transport capacity of all of the following: \n- 31 models\n- 2 cogs')
      ).capacity
    ).toBe(31);
  });

  const counting = (phrase: string): BoxText =>
    box(`This model has a transport capacity of ${phrase}.`);
  const UNTOLD = ['the Transport text does not say whether it counts models or units'];

  it('reads what the number counts from the noun of its phrase', () => {
    for (const phrase of [
      '4 WIDGET models',
      '4 models from the following units: Cog, Lever',
      '4 WIDGET (excluding COG and LEVER models)',
      '4 WIDGET models (excluding COG units)',
    ]) {
      expect(read('a', counting(phrase))).toEqual({
        capacity: Number(phrase[0]),
        problems: [],
      });
    }
  });

  it('takes the first noun where a second kind follows', () => {
    expect(read('second', counting('1 WIDGET model or 2 COG units'))).toEqual({
      capacity: 1,
      problems: [],
    });
  });

  it('marks one unit or several on a listed datasheet', () => {
    expect(read('whole', counting('1 WIDGET unit'))).toEqual({
      capacity: 1,
      countsUnits: true,
      problems: [],
    });
    expect(read('whole', counting('3 WIDGET units'))).toEqual({
      capacity: 3,
      countsUnits: true,
      problems: [],
    });
    expect(read('whole', counting('1 WIDGET unit (excluding COG models)')).countsUnits).toBe(true);
  });

  it('stops on units that are not listed, and on a listed datasheet that counts models', () => {
    for (const phrase of ['1 WIDGET unit', '3 WIDGET units']) {
      expect(read('a', counting(phrase))).toEqual({
        problems: ['the text counts units: list the datasheet'],
      });
    }
    expect(read('whole', counting('3 WIDGET models'))).toEqual({
      problems: ['listed as counting units, but the text counts models'],
    });
  });

  it('stops on a phrase with neither noun', () => {
    for (const phrase of ['7 widgets', '7 WIDGET. Each COG model takes up the space of 2 models']) {
      expect(read('a', counting(phrase))).toEqual({ problems: UNTOLD });
      expect(read('whole', counting(phrase))).toEqual({ problems: UNTOLD });
    }
  });

  it('reads what the number with a pick counts as well', () => {
    const rest = 'With the big gun it has a transport capacity of 2 WIDGET';
    expect(read('one-text', box(holds(9, `${rest} units.`))).problems).toEqual([
      'the text counts units: list the datasheet',
    ]);
    expect(read('one-text', box(holds(9, `${rest}.`))).problems).toEqual(UNTOLD);
    const other = (phrase: string): BoxText[] => [
      box(holds(9), { profileId: 'p1' }),
      { ...counting(phrase), profileId: 'p2' },
    ];
    expect(read('two-texts', ...other('2 WIDGET units')).problems).toHaveLength(1);
    expect(read('two-texts', ...other('2 widgets')).problems).toEqual(UNTOLD);
  });

  it('takes the same text from two profiles as one', () => {
    expect(read('a', box(holds(9)), box(`${holds(9)}  `, { typed: false }))).toEqual({
      capacity: 9,
      problems: [],
    });
  });

  it('gives nothing and no problem without a text', () => {
    expect(read('a')).toEqual({ problems: [] });
  });

  it('stops on a text with no number', () => {
    const result = read('a', box('This model carries some WIDGET models.'));
    expect(result.capacity).toBeUndefined();
    expect(result.problems).toHaveLength(1);
  });

  it('stops on two numbers or two texts unless the datasheet is listed', () => {
    expect(
      read('a', box(holds(9, 'With the big gun it has a transport capacity of 5 models.'))).problems
    ).toHaveLength(1);
    expect(read('a', box(holds(9)), box(holds(5))).problems).toEqual([
      'several different Transport texts',
    ]);
  });

  it('reads the number for a pick from the second statement of one text', () => {
    const text = holds(9, 'With the big gun it has a transport capacity of 5 WIDGET models.');
    expect(read('one-text', box(text))).toEqual({ capacity: 9, withPick: 5, problems: [] });
  });

  it('reads the number for a pick from the second profile, whatever the order', () => {
    const boxes = [box(holds(5), { profileId: 'p2' }), box(holds(9), { profileId: 'p1' })];
    expect(read('two-texts', ...boxes)).toEqual({ capacity: 9, withPick: 5, problems: [] });
    expect(read('two-texts', boxes[1]).problems).toHaveLength(1);
  });

  it('stops when a listed capacity by pick has no other number', () => {
    expect(read('one-text', box(holds(9))).problems).toHaveLength(1);
  });

  it('takes the first number of a listed second kind of passenger, and stops on an unlisted one', () => {
    for (const rest of [
      'It can also transport 1 COG model.',
      'It can instead transport 1 COG model.',
      'It takes 6 WIDGET models and 1 COG model.',
      'It takes 6 WIDGET models or 1 COG model.',
    ]) {
      expect(read('second', box(holds(9, rest)))).toEqual({
        capacity: 9,
        withPick: undefined,
        problems: [],
      });
      expect(read('a', box(holds(9, rest))).problems).toHaveLength(1);
    }
    expect(read('second', box(holds(9))).problems).toHaveLength(1);
  });

  it('stops on other wordings of a second kind of passenger', () => {
    for (const rest of [
      'It takes 6 WIDGET models and one COG model.',
      'It takes 6 WIDGET models and a COG model.',
      'It can also carry 1 COG model.',
      'It can additionally transport 1 COG model.',
    ]) {
      expect(read('a', box(holds(9, rest))).problems).toHaveLength(1);
      expect(read('second', box(holds(9, rest))).problems).toEqual([]);
    }
  });

  it('stops on another statement of the capacity unless the datasheet is listed', () => {
    for (const rest of [
      'With the big gun its capacity is reduced to 5 models.',
      'With the big gun its capacity is increased to 12 models.',
      'With the big gun, halve its Transport Capacity.',
      'With the big gun it has transport capacity 5.',
    ]) {
      expect(read('a', box(holds(9, rest))).problems).toEqual([
        'the text states the capacity a second time: list the datasheet or read it',
      ]);
      expect(read('second', box(holds(9, `It can also transport 1 COG model. ${rest}`)))).toEqual({
        capacity: 9,
        withPick: undefined,
        problems: [],
      });
      // A row by pick reads two "capacity of" statements; other wording there is not judged.
      expect(
        read('one-text', box(holds(9, `It has a transport capacity of 5 models. ${rest}`))).problems
      ).toEqual([]);
    }
  });

  it('takes room per passenger and keyword lists as no second kind', () => {
    for (const rest of [
      'Each COG model takes up the space of 2 models and a SPROCKET model takes up the space of 3 models.',
      'Each COG model takes the space of 2 models and each SPROCKET model takes the space of 3.',
      'It cannot transport COG, SPROCKET and a LEVER model.',
    ]) {
      expect(read('a', box(holds(9, rest)))).toEqual({
        capacity: 9,
        withPick: undefined,
        problems: [],
      });
    }
  });

  it('gives a passenger note no number', () => {
    expect(read('note', box('This unit cannot embark within a WIDGET.'))).toEqual({ problems: [] });
    expect(read('note', box(holds(9))).problems).toHaveLength(1);
  });

  it('lists fourteen units with a second kind of passenger, one of them under two datasheets', () => {
    expect(new Set(SECOND_PASSENGER).size).toBe(15);
    expect(NUMBER_TABLES.secondPassenger).toBe(SECOND_PASSENGER);
  });
});

describe('readOrders', () => {
  const orders = (text: string): BoxText => box(text, { name: 'Orders' });

  it('reads one number, with or without "up to"', () => {
    expect(readOrders([orders('This OFFICER can issue 3 Orders to WIDGETS.')])).toEqual({
      orders: 3,
      problems: [],
    });
    expect(readOrders([orders('This OFFICER can issue up to 1 Order.')])).toEqual({
      orders: 1,
      problems: [],
    });
  });

  it('stops on none, two numbers or two texts', () => {
    expect(readOrders([orders('This OFFICER gives Orders.')]).problems).toHaveLength(1);
    expect(
      readOrders([orders('It can issue 2 Orders, then can issue 1 Order.')]).problems
    ).toHaveLength(1);
    expect(
      readOrders([orders('It can issue 2 Orders.'), orders('It can issue 3 Orders.')]).problems
    ).toHaveLength(1);
  });

  it('gives nothing without a text', () => {
    expect(readOrders([])).toEqual({ problems: [] });
  });
});

const unit = (more: Partial<Unit> = {}): Unit => ({
  id: 'wagon',
  name: 'Wagon',
  faction: 'Test',
  role: 'ELITES',
  basePoints: 1,
  stats: { movement: 1, toughness: 1, save: '6+', wounds: 1, leadership: 6, objectiveControl: 1 },
  options: [],
  weapons: [],
  abilities: [],
  modelGroups: {
    wagon: {
      id: 'wagon',
      name: 'Wagon',
      category: 'follower',
      stats: {
        movement: 1,
        toughness: 1,
        save: '6+',
        wounds: 1,
        leadership: 6,
        objectiveControl: 1,
      },
      minQuantity: 1,
      maxQuantity: 1,
      equippedWargear: [],
      availableOptions: [{ id: 'big-gun', description: 'Big gun' }],
    },
  },
  ...more,
});
const newRun = (): NumberRun => ({ met: new Set(), problems: new Set() });

describe('applyUnitNumbers', () => {
  it('writes the capacity, its variant by pick and the orders', () => {
    const wagon = unit();
    const run = newRun();
    const text = holds(9, 'With the big gun it has a transport capacity of 5 WIDGET models.');
    applyUnitNumbers(
      wagon,
      'one-text',
      [box(text), box('It can issue 2 Orders.', { name: 'Orders' })],
      run,
      tables
    );
    expect(wagon.transportCapacity).toBe(9);
    expect(wagon.transportCapacityWith).toEqual({
      modelGroupId: 'wagon',
      optionId: 'big-gun',
      capacity: 5,
    });
    expect(wagon.orders).toBe(2);
    expect(Array.from(run.met)).toEqual(['one-text']);
    expect(run.problems.size).toBe(0);
  });

  it('writes that the capacity counts units, and only where it does', () => {
    const run = newRun();
    const whole = unit();
    applyUnitNumbers(
      whole,
      'whole',
      [box('This model has a transport capacity of 1 WIDGET unit.')],
      run,
      tables
    );
    expect(whole.transportCapacity).toBe(1);
    expect(whole.transportCountsUnits).toBe(true);
    expect(Array.from(run.met)).toEqual(['whole']);
    const models = unit();
    applyUnitNumbers(models, 'a', [box(holds(9))], run, tables);
    expect(models).not.toHaveProperty('transportCountsUnits');
    expect(run.problems.size).toBe(0);
  });

  it('stops when the unit has no option for the listed pick', () => {
    const run = newRun();
    const text = holds(9, 'With the gun it has a transport capacity of 5 WIDGET models.');
    applyUnitNumbers(unit({ modelGroups: {} }), 'one-text', [box(text)], run, tables);
    expect(run.problems.size).toBe(1);
  });

  it('names the unit in a problem and writes no number', () => {
    const wagon = unit();
    const run = newRun();
    applyUnitNumbers(wagon, 'a', [box('No number here.')], run, tables);
    expect(wagon.transportCapacity).toBeUndefined();
    expect(Array.from(run.problems)[0]).toMatch(/^Test \/ Wagon: /);
  });

  it('drops the ability of a typed passenger note and keeps one BSData writes as an ability', () => {
    const note = 'This unit cannot embark within a WIDGET.';
    const typed = unit({
      abilities: [
        { name: 'Transport', description: note },
        { name: 'Other', description: 'x' },
      ],
    });
    applyUnitNumbers(typed, 'note', [box(note)], newRun(), tables);
    expect(typed.abilities).toEqual([{ name: 'Other', description: 'x' }]);

    const written = unit({ abilities: [{ name: 'Transport', description: note }] });
    applyUnitNumbers(written, 'note', [box(note, { typed: false })], newRun(), tables);
    expect(written.abilities).toHaveLength(1);
    expect(written.transportCapacity).toBeUndefined();
  });

  it('leaves a unit without a box as it was', () => {
    const plain = unit();
    applyUnitNumbers(plain, 'a', [], newRun(), tables);
    expect(plain).toEqual(unit());
  });
});

describe('unusedNumberRows', () => {
  it('names the listed ids no datasheet with a Transport text had', () => {
    expect(unusedNumberRows(new Set(['note', 'one-text']), tables)).toEqual([
      'second',
      'two-texts',
      'whole',
    ]);
  });
});
