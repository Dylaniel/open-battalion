import { describe, expect, it } from 'vitest';
import type { Army, ModelGroup, Unit } from '../types/army';
import type { ItemDrawing, ItemEffect } from '../types/itemEffect';
import {
  drawItemEffects,
  drawPickerItemEffects,
  itemNoteLine,
  itemSaveRuleNames,
  pickerItemNoteLines,
} from './itemEffects';
import { hydrateArmies, toStoredArmy } from './storedArmyHydration';
import { itemGroup, itemStats, itemUnit, type TestSlot } from './testItemUnit';
import { createArmyUnit } from './unitUtils';

/* Invented units, items and numbers. */

const arm: TestSlot = { id: 'arm', options: ['shield'] };
const plate: ItemEffect = { name: 'Plate', set: { wounds: 9 }, optionIds: ['shield'] };
const ward: ItemEffect = { name: 'Ward', set: { invulnerableSave: '5+' }, optionIds: ['shield'] };
const drone: ItemEffect = { name: 'Drone', add: { wounds: 1 }, optionIds: ['drone'] };
const drones: TestSlot = { id: 'bay', options: ['drone:2'], max: 2 };

const troops = (
  effects: ItemEffect[],
  slots: TestSlot[] = [arm],
  extra: Partial<ModelGroup> = {}
): ModelGroup => itemGroup('troop', [1, 10], slots, { itemEffects: effects, ...extra });

/** The unit with `models` of each group and the picks. */
const held = (
  groups: ModelGroup[],
  models: number[],
  wargear: Unit['wargear'] = {},
  extra: Partial<Unit> = {}
): Unit => ({
  ...itemUnit(groups, extra),
  composition: Object.fromEntries(groups.map((g, i) => [g.id, models[i]])),
  wargear,
});

const statsOf = (drawing: ItemDrawing, groupId = 'troop') =>
  drawing.unit.modelGroups?.[groupId].stats;
const lines = (drawing: ItemDrawing, key = 'troop'): string[] =>
  (drawing.notes[key] ?? []).map(itemNoteLine);

const freeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) Object.values(value).forEach(freeze);
  return Object.freeze(value);
};

describe('who holds an item', () => {
  const group = troops([plate]);

  it('gives back the same unit when the data has no item effects', () => {
    const unit = held([itemGroup('troop', [1, 10], [arm])], [5], { troop: { shield: 5 } });
    const drawing = drawItemEffects(unit);

    expect(drawing.unit).toBe(unit);
    expect(drawing).toEqual({ unit, notes: {}, changed: {}, changedBy: {} });
  });

  it('gives back the same unit, with nothing to say, when nobody holds the item', () => {
    const unit = held([group], [5]);
    const drawing = drawItemEffects(unit);

    expect(drawing).toEqual({ unit, notes: {}, changed: {}, changedBy: {} });
    expect(drawing.unit).toBe(unit);
  });

  it('tells a note while only some hold it, and keeps the number', () => {
    const drawing = drawItemEffects(held([group], [5], { troop: { shield: 2 } }));

    expect(statsOf(drawing)?.wounds).toBe(4);
    expect(lines(drawing)).toEqual(['W 9: Plate ×2']);
    expect(drawing.changed).toEqual({});
  });

  it('changes and marks the number when all hold it', () => {
    const drawing = drawItemEffects(held([group], [5], { troop: { shield: 5 } }));

    expect(statsOf(drawing)?.wounds).toBe(9);
    expect(drawing.notes).toEqual({});
    expect(drawing.changed).toEqual({ troop: ['wounds'] });
    expect(drawing.changedBy).toEqual({ troop: ['Plate'] });
  });

  it('follows a default item as it is taken off and put back', () => {
    const slots = [{ id: 'arm', options: ['shield', 'blade'], fallback: 'shield' }];
    const unit = held([troops([plate], slots)], [5]);
    const off: Unit = { ...unit, wargear: { troop: { blade: 1 } } };

    expect(statsOf(drawItemEffects(unit))?.wounds).toBe(9);
    expect(statsOf(drawItemEffects(off))?.wounds).toBe(4);
    expect(lines(drawItemEffects(off))).toEqual(['W 9: Plate ×4']);
    expect(statsOf(drawItemEffects({ ...off, wargear: {} }))?.wounds).toBe(9);
  });

  it('judges a model type over all its groups, those without the item too', () => {
    const fixed: ItemEffect = { name: 'Plate', set: { wounds: 9 } };
    const bearers = itemGroup('bearer', [0, 5], [], { itemEffects: [fixed], typeId: 'guard' });
    const rest = itemGroup('rest', [0, 5], [], { typeId: 'guard' });

    const some = drawItemEffects(held([bearers, rest], [3, 2]));
    expect(lines(some, 'guard')).toEqual(['W 9: Plate ×3']);
    expect(statsOf(some, 'bearer')?.wounds).toBe(4);

    const all = drawItemEffects(held([bearers, rest], [3, 0]));
    expect(statsOf(all, 'bearer')?.wounds).toBe(9);
    expect(statsOf(all, 'rest')?.wounds).toBe(9);
    expect(drawItemEffects(held([bearers, rest], [0, 3])).notes).toEqual({});
  });

  it('does not take two choice groups for two different models', () => {
    const two = [arm, { id: 'other', options: ['buckler'] }];
    const item: ItemEffect = { ...ward, optionIds: ['shield', 'buckler'] };
    const unit = held([troops([item], two)], [4], { troop: { shield: 2, buckler: 2 } });
    const drawing = drawItemEffects(unit);

    expect(statsOf(drawing)?.invulnerableSave).toBeUndefined();
    expect(lines(drawing)).toEqual(['INV 5+: Ward ×4']);
    const all = drawItemEffects({ ...unit, wargear: { troop: { shield: 4 } } });
    expect(statsOf(all)?.invulnerableSave).toBe('5+');
  });

  it('adds up the picks of one choice group, each another model', () => {
    const slot = [{ id: 'arm', options: ['shield', 'buckler'] }];
    const item: ItemEffect = { ...plate, optionIds: ['shield', 'buckler'] };
    const unit = held([troops([item], slot)], [4], { troop: { shield: 1, buckler: 3 } });

    expect(statsOf(drawItemEffects(unit))?.wounds).toBe(9);
  });

  it('gives a model that holds two copies both, and tells no number while that is unsure', () => {
    const one = held([troops([drone], [drones])], [1], { troop: { drone: 2 } });
    expect(statsOf(drawItemEffects(one))?.wounds).toBe(6);

    const some = drawItemEffects(held([troops([drone], [drones])], [3], { troop: { drone: 3 } }));
    expect(statsOf(some)?.wounds).toBe(4);
    expect(lines(some)).toEqual(['W +1 each: Drone ×3']);

    // Two copies on two models may both be on one of them.
    const unsure = drawItemEffects(held([troops([drone], [drones])], [2], { troop: { drone: 2 } }));
    expect(statsOf(unsure)?.wounds).toBe(4);

    const full = drawItemEffects(held([troops([drone], [drones])], [3], { troop: { drone: 6 } }));
    expect(statsOf(full)?.wounds).toBe(6);
    expect(full.notes).toEqual({});
  });

  it('adds once where a model can hold only one', () => {
    const single = troops([drone], [{ id: 'bay', options: ['drone'] }]);

    expect(statsOf(drawItemEffects(held([single], [3], { troop: { drone: 3 } })))?.wounds).toBe(5);
    expect(lines(drawItemEffects(held([single], [3], { troop: { drone: 1 } })))).toEqual([
      'W 5: Drone ×1',
    ]);
  });

  it('counts a pick the data no longer offers, under the cap of its choice group', () => {
    const gone = troops([drone], [{ id: 'bay', options: ['drone:0'], max: 2 }]);

    expect(statsOf(drawItemEffects(held([gone], [1], { troop: { drone: 2 } })))?.wounds).toBe(6);
    expect(lines(drawItemEffects(held([gone], [3], { troop: { drone: 2 } })))).toEqual([
      'W +1 each: Drone ×2',
    ]);
  });
});

describe('how many copies one model can hold', () => {
  it('counts a choice under a pick a model can take twice twice over', () => {
    const slots: TestSlot[] = [
      { id: 'bay', options: ['pod:2'], max: 2 },
      { id: 'rack', options: ['shield'] },
    ];
    const group = troops([{ name: 'Plate', set: { wounds: 9 }, optionIds: ['shield'] }], slots);
    const rack = group.wargearGroups?.find((g) => g.id === 'rack');
    if (rack !== undefined) rack.parentOptionId = 'pod';

    // Three copies may sit on two of the three models.
    const some = drawItemEffects(held([group], [3], { troop: { pod: 3, shield: 3 } }));
    expect(statsOf(some)?.wounds).toBe(4);
    expect(lines(some)).toEqual(['W 9: Plate ×3']);

    // Five can't fit on two.
    const all = drawItemEffects(held([group], [3], { troop: { pod: 5, shield: 5 } }));
    expect(statsOf(all)?.wounds).toBe(9);
  });

  it('takes the own cap of an option that has no choice group', () => {
    const group = troops([drone], [drones]);
    delete group.availableOptions[0].groupId;
    group.availableOptions[0].max = 3;
    group.wargearGroups = [];

    const drawing = drawItemEffects(held([group], [2], { troop: { drone: 3 } }));
    expect(statsOf(drawing)?.wounds).toBe(4);
    expect(lines(drawing)).toEqual(['W +1 each: Drone ×3']);
  });

  it('adds up two entries of one item that name different options of one group', () => {
    const slots: TestSlot[] = [arm, { id: 'off', options: ['buckler'] }];
    const entry = (optionId: string): ItemEffect => ({
      name: 'Plate',
      set: { wounds: 9 },
      optionIds: [optionId],
    });
    const group = troops([entry('shield'), entry('buckler')], slots);

    const all = drawItemEffects(held([group], [5], { troop: { shield: 5 } }));
    expect(statsOf(all)?.wounds).toBe(9);
    const some = drawItemEffects(held([group], [5], { troop: { shield: 1, buckler: 2 } }));
    expect(lines(some)).toEqual(['W 9: Plate ×3']);
  });
});

describe('whole-unit items', () => {
  const banner: ItemEffect = {
    name: 'Banner',
    add: { objectiveControl: 1 },
    wholeUnit: true,
    optionIds: ['banner'],
  };
  const bearer = itemGroup('bearer', [0, 1], [{ id: 'flag', options: ['banner'] }], {
    itemEffects: [banner],
  });
  const squad = itemGroup('troop', [1, 10]);
  const pilot = { extraProfiles: [{ name: 'Pilot', stats: itemStats({ objectiveControl: 1 }) }] };

  it('changes every statline, extra ones too, while a holder is there', () => {
    const drawing = drawItemEffects(
      held([bearer, squad], [1, 4], { bearer: { banner: 1 } }, pilot)
    );

    expect(statsOf(drawing, 'bearer')?.objectiveControl).toBe(3);
    expect(statsOf(drawing)?.objectiveControl).toBe(3);
    expect(drawing.unit.extraProfiles?.[0].stats.objectiveControl).toBe(2);
    expect(Object.keys(drawing.changed)).toEqual(['bearer', 'troop', 'Pilot']);
    expect(drawing.changedBy.Pilot).toEqual(['Banner']);
  });

  it('does nothing with a holder group of no models, and shows on a type of none', () => {
    const none = held([bearer, squad], [0, 4], { bearer: { banner: 1 } }, pilot);
    expect(drawItemEffects(none).unit).toBe(none);

    const other = itemGroup('spare', [0, 5]);
    const drawing = drawItemEffects(
      held([bearer, squad, other], [1, 4, 0], { bearer: { banner: 1 } })
    );
    expect(statsOf(drawing, 'spare')?.objectiveControl).toBe(3);
  });

  it('counts an item name once, however many hold it', () => {
    const fixed: ItemEffect = { name: 'Banner', add: { objectiveControl: 1 }, wholeUnit: true };
    const second = itemGroup('second', [1, 1], [], { itemEffects: [fixed] });
    const first = itemGroup('first', [1, 1], [], { itemEffects: [fixed] });

    const drawing = drawItemEffects(held([first, second], [1, 1]));
    expect(statsOf(drawing, 'first')?.objectiveControl).toBe(3);
  });

  it('does not raise a statline that already counts it', () => {
    const counted = itemGroup('bearer', [0, 1], [], {
      itemEffects: [
        { name: 'Banner', add: { objectiveControl: 1 }, wholeUnit: true, inStatline: true },
      ],
      stats: itemStats({ objectiveControl: 3 }),
    });
    const drawing = drawItemEffects(held([counted, squad], [1, 4]));

    expect(statsOf(drawing, 'bearer')?.objectiveControl).toBe(3);
    expect(statsOf(drawing)?.objectiveControl).toBe(3);
    expect(drawing.changed).toEqual({ troop: ['objectiveControl'] });
  });

  it('reads unit-level gear', () => {
    const unit = itemUnit([squad], {
      unitWargearOptions: [{ id: 'standard', description: 'Standard', name: 'Standard' }],
      itemEffects: [
        {
          name: 'Standard',
          add: { leadership: -1 },
          wholeUnit: true,
          optionIds: ['standard'],
        },
      ],
    });

    expect(drawItemEffects(unit).unit).toBe(unit);
    const drawing = drawItemEffects({ ...unit, unitWargear: { standard: 1 } });
    expect(statsOf(drawing)?.leadership).toBe('6+');
    expect(drawing.changedBy).toEqual({ troop: ['Standard'] });
  });
});

describe('the numbers', () => {
  const all = (effects: ItemEffect[], stats = itemStats()): ItemDrawing =>
    drawItemEffects(held([troops(effects, [arm], { stats })], [2], { troop: { shield: 2 } }));

  it('takes every set before any add, and reads a roll as its number', () => {
    const drawing = all([
      { name: 'Charm', add: { wounds: 2, leadership: -1 }, optionIds: ['shield'] },
      { name: 'Plate', set: { wounds: 9, leadership: '8+', save: '2+' }, optionIds: ['shield'] },
    ]);

    expect(statsOf(drawing)).toEqual({ ...itemStats(), wounds: 11, leadership: '7+', save: '2+' });
    // The leadership ends where the datasheet has it, so it is not marked.
    expect(drawing.changed.troop).toEqual(['save', 'wounds']);
    expect(drawing.changedBy.troop).toEqual(['Charm', 'Plate']);
  });

  it('writes a number back as a number, and leaves what is no number', () => {
    const lead: ItemEffect = { name: 'Charm', add: { leadership: -1 }, optionIds: ['shield'] };

    expect(statsOf(all([lead], itemStats({ leadership: 7 })))?.leadership).toBe(6);
    expect(statsOf(all([lead], itemStats({ leadership: '-' })))?.leadership).toBe('-');
  });

  it('keeps a condition out of the numbers and says it', () => {
    const drawing = all([
      {
        name: 'Flag',
        add: { leadership: -1 },
        wholeUnit: true,
        optionIds: ['shield'],
        when: 'objective',
      },
    ]);

    expect(statsOf(drawing)?.leadership).toBe('7+');
    expect(lines(drawing)).toEqual(['LD 6+: Flag (while in range of an objective you control)']);
    expect(drawing.changed).toEqual({});
  });

  it('names one item once for two numbers, in statline order', () => {
    const tomb: ItemEffect = { name: 'Tomb', set: { save: '2+', movement: 5 } };
    const group = itemGroup('bearer', [1, 1], [], { itemEffects: [tomb], typeId: 'guard' });
    const rest = itemGroup('rest', [1, 1], [], { typeId: 'guard' });

    expect(lines(drawItemEffects(held([group, rest], [1, 1])), 'guard')).toEqual([
      'M 5", SV 2+: Tomb ×1',
    ]);
  });

  it('works each note out from the drawn statline', () => {
    const charm: ItemEffect = { name: 'Charm', add: { wounds: 1 }, optionIds: ['ring'] };
    const two = [arm, { id: 'finger', options: ['ring'] }];
    const drawing = drawItemEffects(
      held([troops([plate, charm], two)], [2], { troop: { shield: 2, ring: 1 } })
    );

    expect(statsOf(drawing)?.wounds).toBe(9);
    expect(lines(drawing)).toEqual(['W 10: Charm ×1']);
  });
});

describe('invulnerable saves', () => {
  const save = (
    stats: ReturnType<typeof itemStats>,
    effects: ItemEffect[],
    bearers = 3
  ): ItemDrawing =>
    drawItemEffects(held([troops(effects, [arm], { stats })], [3], { troop: { shield: bearers } }));

  it('puts a save all hold into the statline, unmarked', () => {
    const drawing = save(itemStats(), [ward]);

    expect(statsOf(drawing)?.invulnerableSave).toBe('5+');
    expect(drawing.notes).toEqual({});
    expect(drawing.changed).toEqual({});
    expect(drawing.changedBy).toEqual({});
  });

  it('notes a save only some hold, with no column added', () => {
    const drawing = save(itemStats(), [ward], 2);

    expect(statsOf(drawing)).toEqual(itemStats());
    expect(lines(drawing)).toEqual(['INV 5+: Ward ×2']);
  });

  it('says nothing where the statline has as good a save', () => {
    expect(save(itemStats({ invulnerableSave: '5+' }), [ward], 2).notes).toEqual({});
    expect(save(itemStats({ invulnerableSave: '4+' }), [ward]).notes).toEqual({});
  });

  it('replaces a worse save with all that was said of it', () => {
    const own = itemStats({ invulnerableSave: '6+', invulnerableSaveAgainst: 'ranged' });
    const drawing = save(own, [ward]);

    expect(statsOf(drawing)).toEqual({ ...itemStats(), invulnerableSave: '5+' });
  });

  it('keeps a better roll of the statline, and notes the item beside it', () => {
    const own = itemStats({
      invulnerableSave: '6+',
      invulnerableSaveBetter: '4+',
      invulnerableSaveBetterAgainst: 'melee',
    });
    const drawing = save(own, [ward]);

    expect(statsOf(drawing)).toEqual(own);
    expect(lines(drawing)).toEqual(['INV 5+: Ward']);
  });

  it('notes an item’s full save beside a better one that counts only against some attacks', () => {
    const own = itemStats({ invulnerableSave: '4+', invulnerableSaveAgainst: 'ranged' });
    const drawing = save(own, [ward]);

    expect(statsOf(drawing)).toEqual(own);
    expect(lines(drawing)).toEqual(['INV 5+: Ward']);
  });

  it('never lets a limited save replace an unlimited one', () => {
    const shot: ItemEffect = {
      ...ward,
      set: { invulnerableSave: '4+' },
      against: 'ranged',
      when: 'leading',
    };
    const drawing = save(itemStats({ invulnerableSave: '6+' }), [shot]);

    expect(statsOf(drawing)?.invulnerableSave).toBe('6+');
    expect(lines(drawing)).toEqual(['INV 4+: Ward (while leading, against ranged attacks only)']);
    // Against ranged attacks only, with no condition of play: still not the statline's.
    const limited = save(itemStats(), [{ ...ward, against: 'ranged' }]);
    expect(statsOf(limited)?.invulnerableSave).toBeUndefined();
    expect(lines(limited)).toEqual(['INV 5+: Ward (against ranged attacks only)']);
  });

  it('takes the best of two items, and hides the worse', () => {
    const better: ItemEffect = { ...ward, name: 'Halo', set: { invulnerableSave: '4+' } };
    const drawing = save(itemStats(), [ward, better]);

    expect(statsOf(drawing)?.invulnerableSave).toBe('4+');
    expect(drawing.notes).toEqual({});
  });

  it('draws the save on an extra statline for a whole-unit item', () => {
    const dome: ItemEffect = { ...ward, wholeUnit: true };
    const drawing = drawItemEffects(
      held(
        [troops([dome])],
        [3],
        { troop: { shield: 1 } },
        {
          extraProfiles: [{ name: 'Pilot', stats: itemStats() }],
        }
      )
    );

    expect(statsOf(drawing)?.invulnerableSave).toBe('5+');
    expect(drawing.unit.extraProfiles?.[0].stats.invulnerableSave).toBe('5+');
  });

  it('gives Battle Mode one card per item, the copies added up', () => {
    const groups = ['first', 'second'].map((id) =>
      itemGroup(id, [1, 10], [arm], { itemEffects: [ward] })
    );
    const some = drawItemEffects(
      held(groups, [3, 3], { first: { shield: 1 }, second: { shield: 2 } })
    );
    expect(itemSaveRuleNames(some)).toEqual(['Invulnerable Save 5+ (Ward ×3)']);

    const dome: ItemEffect = { ...ward, wholeUnit: true, when: 'leading', against: 'ranged' };
    const whole = drawItemEffects(
      held([troops([dome]), itemGroup('boss', [1, 1])], [3, 1], { troop: { shield: 1 } })
    );
    expect(itemSaveRuleNames(whole)).toEqual([
      'Invulnerable Save 5+ (Ward, while leading, against ranged attacks only)',
    ]);
  });
});

describe('a model type with no models', () => {
  const boss = itemGroup('boss', [1, 1]);
  const guard = (
    effects: ItemEffect[],
    slots: TestSlot[] = [],
    extra: Partial<ModelGroup> = {}
  ): ModelGroup => itemGroup('guard', [0, 5], slots, { itemEffects: effects, ...extra });
  const fixedPlate: ItemEffect = { name: 'Plate', set: { wounds: 9 } };
  const drawn = (group: ModelGroup, wargear: Unit['wargear'] = {}): ItemDrawing =>
    drawItemEffects(held([boss, group], [1, 0], wargear));

  it('shows the item its models always carry, and leaves the other types alone', () => {
    const drawing = drawn(guard([fixedPlate]));

    expect(statsOf(drawing, 'guard')?.wounds).toBe(9);
    expect(statsOf(drawing, 'boss')?.wounds).toBe(4);
    expect(drawing.changed).toEqual({ guard: ['wounds'] });
    expect(drawing.changedBy).toEqual({ guard: ['Plate'] });
    expect(drawing.notes).toEqual({});
  });

  it('adds an amount once, as the first model would have it', () => {
    const drawing = drawn(guard([{ name: 'Drone', add: { wounds: 1 } }]));

    expect(statsOf(drawing, 'guard')?.wounds).toBe(5);
  });

  it('shows the item a new model has by default or is given at the start', () => {
    const options = ['shield', 'axe'];
    const byDefault = guard([plate], [{ id: 'arm', options, fallback: 'shield' }]);
    const atStart = guard([plate], [{ id: 'arm', options, start: ['shield'] }]);
    const onlyChosen = guard([plate], [{ id: 'arm', options, fallback: 'axe' }]);

    expect(statsOf(drawn(byDefault), 'guard')?.wounds).toBe(9);
    expect(statsOf(drawn(atStart), 'guard')?.wounds).toBe(9);
    // A pick left stored for a group with no models is nobody's.
    expect(statsOf(drawn(onlyChosen, { guard: { shield: 1 } }), 'guard')?.wounds).toBe(4);
  });

  it('is judged by the member a first model would be', () => {
    const bare = itemGroup('bare', [0, 5], [], { typeId: 'guard' });
    const carrier = itemGroup('carrier', [0, 1], [], {
      typeId: 'guard',
      itemEffects: [fixedPlate],
    });
    const none = drawItemEffects(held([boss, bare, carrier], [1, 0, 0]));
    expect(statsOf(none, 'carrier')?.wounds).toBe(4);
    expect(none.notes).toEqual({});

    const plain = { ...bare, maxQuantity: 1, itemEffects: [fixedPlate] };
    const most = { ...carrier, maxQuantity: 5, itemEffects: undefined };
    const first = drawItemEffects(held([boss, most, plain], [1, 0, 0]));
    expect(statsOf(first, 'carrier')?.wounds).toBe(4);
  });

  it('gives no whole-unit item to anyone when its only bearers are in that type', () => {
    const banner: ItemEffect = { name: 'Banner', add: { objectiveControl: 1 }, wholeUnit: true };
    const unit = held([boss, guard([banner])], [1, 0]);

    expect(drawItemEffects(unit)).toEqual({ unit, notes: {}, changed: {}, changedBy: {} });
  });

  it('shows nothing of its own where only what models hold is asked for', () => {
    const unit = held([boss, guard([fixedPlate])], [1, 0]);

    expect(drawItemEffects(unit, { heldOnly: true })).toEqual({
      unit,
      notes: {},
      changed: {},
      changedBy: {},
    });
  });

  it('tells a conditional save with no count', () => {
    const cloak: ItemEffect = {
      name: 'Cloak',
      set: { invulnerableSave: '4+' },
      against: 'ranged',
    };

    const drawing = drawn(guard([cloak]));

    expect(lines(drawing, 'guard')).toEqual(['INV 4+: Cloak (against ranged attacks only)']);
    expect(drawing.notes.guard?.map((note) => note.held)).toEqual([0]);
  });

  it('reads the same in the picker row of a new unit', () => {
    const slots = [{ id: 'arm', options: ['shield'], fallback: 'shield' }];
    const sheet = itemUnit([boss, guard([plate], slots)], {
      pointTiers: [{ composition: { boss: 1, guard: 0 }, points: 10 }],
    });
    const added = createArmyUnit(sheet);
    const preview = drawPickerItemEffects(sheet);

    expect(added.composition?.guard).toBe(0);
    expect(statsOf(preview, 'guard')?.wounds).toBe(9);
    expect(statsOf(preview, 'guard')).toEqual(statsOf(drawItemEffects(added), 'guard'));
    expect(preview.changed).toEqual(drawItemEffects(added).changed);
  });
});

describe('what is drawn from', () => {
  const unit = held(
    [troops([plate, ward])],
    [2],
    { troop: { shield: 2 } },
    {
      extraProfiles: [{ name: 'Pilot', stats: itemStats() }],
    }
  );

  it('leaves the unit as it was', () => {
    const before = JSON.parse(JSON.stringify(unit));
    const drawing = drawItemEffects(freeze(unit));

    expect(drawing.unit).not.toBe(unit);
    expect(unit).toEqual(before);
  });

  it('previews the default squad with the picks a new unit starts with', () => {
    const slots = [{ id: 'arm', options: ['shield'], start: ['shield'] }];
    const sheet = itemUnit([itemGroup('troop', [3, 6], slots, { itemEffects: [plate] })]);

    expect(statsOf(drawItemEffects(sheet))?.wounds).toBe(4);
    expect(statsOf(drawPickerItemEffects(sheet))?.wounds).toBe(9);
    expect(sheet.wargear).toBeUndefined();
  });

  it('previews the squad a new unit is, where that is not the fewest models', () => {
    // The smallest make-up trades two troopers for a team; a new unit is the standard squad.
    const slots = [{ id: 'arm', options: ['shield'], start: ['shield'] }];
    const sheet = itemUnit(
      [
        itemGroup('boss', [1, 1]),
        itemGroup('troop', [0, 4], slots, { itemEffects: [plate] }),
        itemGroup('team', [0, 1], [], {
          itemEffects: [{ name: 'Flag', add: { objectiveControl: 1 }, wholeUnit: true }],
        }),
      ],
      {
        pointTiers: [{ composition: { boss: 1, troop: 2, team: 1 }, points: 10 }],
        pointsByType: true,
        modelSwap: { out: { troop: 2 }, in: { team: 1 } },
      }
    );
    const added = createArmyUnit(sheet);
    const preview = drawPickerItemEffects(sheet);

    expect(added.composition).toEqual({ boss: 1, troop: 4, team: 0 });
    expect(preview.notes).toEqual(drawItemEffects(added).notes);
    expect(statsOf(preview)).toEqual(statsOf(drawItemEffects(added)));
    expect(statsOf(preview)?.wounds).toBe(9);
    expect(statsOf(preview)?.objectiveControl).toBe(2);
  });

  it('lists each note line once for the picker', () => {
    const fixed: ItemEffect = { name: 'Flag', add: { leadership: -1 }, wholeUnit: true };
    const flagged = itemGroup('troop', [1, 1], [], {
      itemEffects: [{ ...fixed, when: 'objective' }],
    });
    const drawing = drawPickerItemEffects(itemUnit([flagged, itemGroup('boss', [1, 1])]));

    expect(pickerItemNoteLines(drawing)).toEqual([
      'LD 6+: Flag (while in range of an objective you control)',
    ]);
  });

  it('shows the numbers for an army saved before, and stores none of them', async () => {
    const slots = [{ id: 'arm', options: ['shield'], start: ['shield'] }];
    const sheetOf = (effects: ItemEffect[]): Unit =>
      itemUnit([itemGroup('troop', [3, 6], slots, { itemEffects: effects })]);
    const army: Army = {
      id: 'a',
      armyName: 'Test army',
      edition: '10th',
      faction: 'Test Guild',
      detachment: 'Bakers',
      points: 2000,
      characters: [],
      battleline: [],
      dedicatedTransports: [],
      otherDatasheets: [createArmyUnit(sheetOf([]))],
      alliedUnits: [],
    };
    const stored = toStoredArmy(army);

    const { armies } = await hydrateArmies([stored], async () => [sheetOf([plate])]);
    const [loaded] = armies[0].otherDatasheets;

    expect(statsOf(drawItemEffects(loaded))?.wounds).toBe(9);
    expect(loaded.modelGroups?.troop.stats.wounds).toBe(4);
    expect(toStoredArmy(armies[0])).toEqual(stored);
    expect(JSON.stringify(stored)).not.toContain('Plate');
  });
});
