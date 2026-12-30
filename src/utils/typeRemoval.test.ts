import { describe, expect, it } from 'vitest';

import type {
  LimitModifier,
  ModelGroup,
  SharedLimit,
  Unit,
  UnitPointTier,
  WargearChoiceGroup,
} from '@/types/army';
import { findRealUnit, HAS_REAL_DATA, loadRealFactionSync } from './testRealData';
import { onOptions } from './testSharedUnit';
import { collectFindings } from './typeFindings';
import { lostNames, namesGone, trimExcess } from './typeRemoval';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  applyTypeWargearChange,
  describeRemovedPicks,
  getUnitTypeView,
  getUnitTypeWarnings,
  nextRemovedPicks,
  NOTHING_REMOVED,
} from './unitTypeWargear';
import { calculateUnitPoints, createArmyUnit } from './unitUtils';

const stats = {
  movement: 6,
  toughness: 4,
  save: '3+',
  wounds: 2,
  leadership: '6+',
  objectiveControl: 2,
};

const option = (id: string, name: string, groupId: string) => ({
  id,
  name,
  groupId,
  description: name,
});

const choice = (
  id: string,
  min: number,
  max: number,
  defaults: string[],
  extra: Partial<WargearChoiceGroup> = {}
): WargearChoiceGroup => ({ id, name: id, min, max, defaultOptionIds: defaults, ...extra });

const member = (id: string, typeId: string, extra: Partial<ModelGroup>): ModelGroup => ({
  id,
  name: id,
  typeId,
  typeName: typeId,
  category: 'follower',
  stats,
  minQuantity: 0,
  maxQuantity: 20,
  equippedWargear: [],
  availableOptions: [],
  ...extra,
});

const tier = (composition: Record<string, number>): UnitPointTier => ({
  composition,
  points: 10 * Object.values(composition).reduce((sum, n) => sum + n, 0),
});

const sheet = (
  modelGroups: ModelGroup[],
  sizes: Record<string, number>[],
  extra: Partial<Unit> = {}
): Unit => ({
  id: 'test-squad',
  name: 'Test Squad',
  faction: 'Space Marines',
  role: 'TROOPS',
  basePoints: 10,
  stats,
  options: [],
  weapons: [],
  abilities: [],
  modelGroups: Object.fromEntries(modelGroups.map((m) => [m.id, m])),
  pointTiers: sizes.map(tier),
  ...extra,
});

const unitOf = (
  base: Unit,
  composition: Record<string, number>,
  wargear?: Unit['wargear']
): Unit => ({ ...createArmyUnit(base), composition, wargear });

/** While the unit has fewer than `size` models, the limit is `value`. */
const below = (size: number, value: number): LimitModifier => ({
  field: 'max',
  op: 'set',
  value,
  when: { count: { kind: 'models' }, op: 'lessThan', value: size },
});

/** A header "-" with what it said about itself. */
const minus = (unit: Unit, typeId: string) => {
  let takenOff: string[] = [];
  let withModel: string[] = [];
  const next = applyTypeCountChange(unit, typeId, -1, (a, b) => {
    takenOff = a;
    withModel = b;
  });
  return { next, takenOff, withModel };
};

const gun = (): ModelGroup =>
  member('trooper', 'trooper', {
    availableOptions: ['rifle', 'flamer', 'melta'].map((id) =>
      option(id, id[0].toUpperCase() + id.slice(1), 'gun')
    ),
    wargearGroups: [choice('gun', 1, 1, ['rifle'])],
  });

const plainSquad = sheet([gun()], [{ trooper: 2 }, { trooper: 10 }]);

describe('which model a header "-" takes', () => {
  it('takes the model with the most common weapon, standard or chosen', () => {
    const mostChosen = unitOf(plainSquad, { trooper: 5 }, { trooper: { flamer: 3 } });
    const chosen = minus(mostChosen, 'trooper');
    expect(chosen.next.wargear).toEqual({ trooper: { flamer: 2 } });
    expect(chosen.withModel).toEqual(['Flamer']);
    expect(chosen.takenOff).toEqual([]);
    const mostStandard = unitOf(plainSquad, { trooper: 5 }, { trooper: { flamer: 2 } });
    const standard = minus(mostStandard, 'trooper');
    expect(standard.next.wargear).toEqual({ trooper: { flamer: 2 } });
    expect(standard.withModel).toEqual([]);
  });

  it('takes a standard weapon first on a tie, then the one later in the data', () => {
    const even = minus(unitOf(plainSquad, { trooper: 4 }, { trooper: { flamer: 2 } }), 'trooper');
    expect(even.next.wargear).toEqual({ trooper: { flamer: 2 } });
    const chosen = minus(
      unitOf(plainSquad, { trooper: 4 }, { trooper: { flamer: 2, melta: 2 } }),
      'trooper'
    );
    expect(chosen.next.wargear).toEqual({ trooper: { flamer: 2, melta: 1 } });
    expect(chosen.withModel).toEqual(['Melta']);
  });

  it('takes the limited weapon instead where the others would break a limit', () => {
    const limited = sheet(
      [
        member('trooper', 'trooper', {
          availableOptions: [option('rifle', 'Rifle', 'gun'), option('heavy', 'Heavy', 'heavy')],
          wargearGroups: [choice('gun', 1, 1, ['rifle']), choice('heavy', 0, 1, [])],
        }),
      ],
      [{ trooper: 2 }, { trooper: 10 }]
    );
    limited.modelGroups!.trooper.wargearGroups![1].limitModifiers = [below(10, 0)];
    const at10 = unitOf(limited, { trooper: 10 }, { trooper: { heavy: 1 } });
    const crossing = minus(at10, 'trooper');
    expect(crossing.next.composition).toEqual({ trooper: 9 });
    expect(crossing.next.wargear).toBeUndefined();
    expect(crossing.withModel).toEqual(['Heavy']);
  });

  it('takes off as few picks as needed when no single model will do', () => {
    // Two each of flamer and melta from 10 models, one of each below that.
    const oneBelow10 = (optionId: string): SharedLimit => ({
      ...onOptions(optionId, optionId, [`trooper:${optionId}`], { max: 2 }),
      limitModifiers: [below(10, 1)],
    });
    const two = sheet([gun()], [{ trooper: 2 }, { trooper: 10 }], {
      sharedLimits: [oneBelow10('flamer'), oneBelow10('melta')],
    });
    const at10 = unitOf(two, { trooper: 10 }, { trooper: { flamer: 2, melta: 2 } });
    const result = minus(at10, 'trooper');
    expect(result.next.composition).toEqual({ trooper: 9 });
    // Nine models allow one of each. Six rifles are the most common, so a rifle model would be
    // first; it solves nothing, and the model of one limited weapon leaves instead.
    expect(result.next.wargear).toEqual({ trooper: { flamer: 1, melta: 1 } });
    expect(result.withModel).toEqual(['Melta']);
    expect(result.takenOff).toEqual(['Flamer']);
    expect(describeRemovedPicks(result.takenOff, result.withModel)).toBe(
      'Removed with the model: Melta. Removed, no longer possible: Flamer.'
    );
  });

  it('counts copies toward a unit-wide cap that only another group of the id carries', () => {
    const arms = (extra: Partial<ModelGroup['availableOptions'][number]> = {}) => ({
      availableOptions: [{ ...option('x', 'X', 'arms'), ...extra }, option('y', 'Y', 'arms')],
      wargearGroups: [choice('arms', 0, 1, [])],
    });
    // The leader caps X over the whole unit: four at nine models, three with fewer.
    const leader = arms({
      unitMax: 4,
      limitModifiers: [{ ...below(9, 3), field: 'unitMax' }],
    });
    leader.availableOptions.pop();
    const capped = sheet(
      [
        member('lead', 'trooper', {
          ...leader,
          category: 'leader',
          minQuantity: 1,
          maxQuantity: 1,
        }),
        member('troop', 'trooper', { ...arms(), minQuantity: 2, maxQuantity: 8 }),
      ],
      [3, 4, 5, 6, 7, 8, 9].map((n) => ({ lead: 1, troop: n - 1 }))
    );
    const unit = unitOf(capped, { lead: 1, troop: 8 }, { lead: { x: 1 }, troop: { x: 3, y: 4 } });
    const result = minus(unit, 'trooper');
    expect(result.next.composition).toEqual({ lead: 1, troop: 7 });
    expect(result.next.wargear).toEqual({ lead: { x: 1 }, troop: { x: 2, y: 4 } });
    expect(result.withModel).toEqual(['X']);
    expect(result.takenOff).toEqual([]);
  });

  it('takes a variant model, and names its weapon, when it is the most common', () => {
    const variants = sheet(
      [
        member('plain', 'trooper', { equippedWargear: ['rifle'] }),
        member('with-halberd', 'trooper', {
          name: 'Trooper w/ Halberd',
          equippedWargear: ['halberd'],
        }),
      ],
      [{ plain: 3 }, { plain: 8 }]
    );
    const unit = unitOf(variants, { plain: 1, 'with-halberd': 5 });
    const result = minus(unit, 'trooper');
    expect(result.next.composition).toEqual({ plain: 1, 'with-halberd': 4 });
    expect(result.withModel).toEqual(['halberd']);
  });

  it('is off only at the fewest models', () => {
    const all = unitOf(plainSquad, { trooper: 2 }, { trooper: { flamer: 2 } });
    expect(applyTypeCountChange(all, 'trooper', -1)).toBe(all);
    const three = unitOf(plainSquad, { trooper: 3 }, { trooper: { flamer: 3 } });
    expect(applyTypeCountChange(three, 'trooper', -1)).not.toBe(three);
  });
});

describe('the rank is what the removal takes', () => {
  /** A fist on every model that has no claws, and one model that may swap its rifle. */
  const withHeavy = sheet(
    [
      member('trooper', 'trooper', {
        equippedWargear: ['fist'],
        availableOptions: [option('rifle', 'Rifle', 'gun')],
        wargearGroups: [choice('gun', 1, 1, ['rifle'])],
      }),
      member('heavy', 'trooper', {
        maxQuantity: 1,
        equippedWargear: ['fist'],
        availableOptions: [
          option('heavy-rifle', 'Rifle', 'heavy-gun'),
          option('cannon', 'Cannon', 'heavy-gun'),
        ],
        wargearGroups: [choice('heavy-gun', 1, 1, ['heavy-rifle'])],
      }),
      member('clawed', 'trooper', { equippedWargear: ['claws'] }),
    ],
    [
      { trooper: 2, heavy: 1 },
      { trooper: 9, heavy: 1 },
    ]
  );

  it('ranks the last model of its kind by the weapon it takes with it', () => {
    const unit = unitOf(withHeavy, { trooper: 5, heavy: 1, clawed: 0 }, { heavy: { cannon: 1 } });
    const result = minus(unit, 'trooper');
    expect(result.next.composition).toEqual({ trooper: 4, heavy: 1, clawed: 0 });
    expect(result.next.wargear).toEqual({ heavy: { cannon: 1 } });
    expect([result.takenOff, result.withModel]).toEqual([[], []]);
  });

  it('keeps a single extra where every model has a starting weapon', () => {
    const drones = sheet(
      [
        member('trooper', 'trooper', {
          availableOptions: [option('burst', 'Burst', 'gun'), option('drone', 'Drone', 'drone')],
          wargearGroups: [
            choice('gun', 1, 1, [], { startOptionIds: ['burst'] }),
            choice('drone', 0, 1, []),
          ],
        }),
      ],
      [{ trooper: 2 }, { trooper: 10 }]
    );
    const unit = unitOf(drones, { trooper: 5 }, { trooper: { burst: 5, drone: 1 } });
    const result = minus(unit, 'trooper');
    expect(result.next.wargear).toEqual({ trooper: { burst: 4, drone: 1 } });
    expect(result.withModel).toEqual([]);
  });

  it('looks at every loadout a model could have, however many', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `w${i + 1}`);
    const many = sheet(
      [
        member('trooper', 'trooper', {
          availableOptions: ids.map((id) => option(id, id, 'arm')),
          wargearGroups: [choice('arm', 0, 2, [])],
        }),
      ],
      [{ trooper: 2 }, { trooper: 10 }]
    );
    const picks = Object.fromEntries(ids.map((id, i) => [id, i < 2 ? 3 : 1]));
    const result = minus(unitOf(many, { trooper: 8 }, { trooper: picks }), 'trooper');
    // Two of the most common weapon, the later one in the data: far down the 91 loadouts.
    expect(result.next.wargear).toEqual({ trooper: { ...picks, w2: 1 } });
    expect(result.withModel).toEqual(['w2']);
  });

  it('takes as many copies at once as an excess needs, whatever the stored count', () => {
    const huge = 1_000_000_000;
    const state = {
      composition: { trooper: 10 },
      wargear: { trooper: { flamer: huge, melta: huge } },
    };
    const trimmed = trimExcess(plainSquad, [], state);
    expect(trimmed.state.wargear).toEqual({ trooper: { flamer: 10 } });
    expect(trimmed.taken).toBe(2 * huge - 10);
  });

  it('takes off only the sub-picks its own step left without a parent', () => {
    const champion = sheet(
      [
        member('champion', 'champion', {
          maxQuantity: 1,
          availableOptions: [
            option('claw', 'Claw', 'main'),
            option('fist', 'Fist', 'under'),
            option('sword', 'Sword', 'side'),
          ],
          wargearGroups: [
            choice('main', 0, 1, []),
            choice('under', 0, 1, [], { parentOptionId: 'claw' }),
            choice('side', 0, 1, []),
          ],
        }),
      ],
      [{ champion: 1 }]
    );
    const composition = { champion: 1 };
    const saved = { champion: { claw: 1, fist: 3, sword: 1 } };
    const unit = unitOf(champion, composition, saved);
    const before = collectFindings(unit, composition, saved);
    const clicked = { champion: { claw: 1, fist: 3, sword: 2 } };
    expect(trimExcess(unit, before, { composition, wargear: clicked }).state.wargear).toEqual(
      saved
    );
  });
});

describe('what a click names', () => {
  it('says nothing for standard gear or the starting gear a model takes with it', () => {
    const armed = sheet([gun()], [{ trooper: 2 }, { trooper: 10 }]);
    armed.modelGroups!.trooper.wargearGroups![0].defaultOptionIds = [];
    armed.modelGroups!.trooper.wargearGroups![0].startOptionIds = ['flamer'];
    const unit = unitOf(armed, { trooper: 4 }, { trooper: { flamer: 4 } });
    const result = minus(unit, 'trooper');
    expect(result.next.wargear).toEqual({ trooper: { flamer: 3 } });
    expect([result.takenOff, result.withModel]).toEqual([[], []]);
    expect(describeRemovedPicks([], [])).toBeNull();
  });

  it('names a starting weapon the leaving model held a second of', () => {
    const twin = sheet([gun()], [{ trooper: 2 }, { trooper: 10 }]);
    twin.modelGroups!.trooper.wargearGroups![0] = choice('gun', 1, 2, [], {
      startOptionIds: ['flamer'],
    });
    const result = minus(unitOf(twin, { trooper: 4 }, { trooper: { flamer: 8 } }), 'trooper');
    expect(result.next.wargear).toEqual({ trooper: { flamer: 6 } });
    expect(result.withModel).toEqual(['Flamer']);
  });

  it('keeps the model count, the points and the picks through "-" and "+"', () => {
    let unit = unitOf(plainSquad, { trooper: 6 }, { trooper: { flamer: 4, melta: 2 } });
    for (let i = 0; i < 4; i += 1) {
      const down = applyTypeCountChange(unit, 'trooper', -1);
      expect(down.composition!.trooper).toBe(unit.composition!.trooper - 1);
      expect(down.totalPoints).toBe(calculateUnitPoints(down, down.selectedOptions));
      const up = applyTypeCountChange(down, 'trooper', 1);
      expect(up.composition!.trooper).toBe(unit.composition!.trooper);
      expect(up.wargear).toEqual(down.wargear);
      unit = down;
    }
    expect(unit.composition).toEqual({ trooper: 2 });
    // Rapid clicks at the floor change nothing.
    for (let i = 0; i < 5; i += 1) expect(applyTypeCountChange(unit, 'trooper', -1)).toBe(unit);
  });

  it('names only a weapon the unit has fewer of', () => {
    const before = unitOf(plainSquad, { trooper: 5 }, { trooper: { flamer: 2, melta: 1 } });
    const after = unitOf(plainSquad, { trooper: 5 }, { trooper: { flamer: 2 } });
    expect(namesGone(['Flamer', 'Melta'], before, after)).toEqual(['Melta']);
  });

  it('names a pick only when it is gone and no longer carried', () => {
    const before = { composition: { trooper: 5 }, wargear: { trooper: { flamer: 2, melta: 1 } } };
    const after = { composition: { trooper: 6 }, wargear: { trooper: { flamer: 2 } } };
    // What a "+" that had to take a pick off says (the shared-limit fallback).
    expect(lostNames(plainSquad, before, after)).toEqual(['Melta']);
    expect(lostNames(plainSquad, before, { ...before, composition: { trooper: 6 } })).toEqual([]);
  });
});

/** A sergeant whose weapon pick closes the squad's, and a squad with a capped pick. */
const led = (extra: Partial<Unit> = {}): Unit => {
  const withSword: LimitModifier = {
    field: 'max',
    op: 'set',
    value: 0,
    when: {
      count: { kind: 'option', refs: [{ modelGroupId: 'sergeant', optionId: 'sword' }] },
      op: 'atLeast',
      value: 1,
    },
  };
  const sergeant = member('sergeant', 'sergeant', {
    minQuantity: 1,
    maxQuantity: 1,
    availableOptions: [option('knife', 'Knife', 'arm'), option('sword', 'Sword', 'arm')],
    wargearGroups: [choice('arm', 1, 1, ['knife'])],
  });
  // The squad's flamer is closed by the sergeant's sword.
  const troopers = gun();
  troopers.availableOptions[1].limitModifiers = [withSword];
  return sheet(
    [sergeant, troopers],
    [
      { sergeant: 1, trooper: 4 },
      { sergeant: 1, trooper: 9 },
    ],
    extra
  );
};

describe('a pick on a one-model type', () => {
  it('takes off what it closes in another model group and names it, not the choice it replaces', () => {
    const unit = unitOf(led(), { sergeant: 1, trooper: 4 }, { trooper: { flamer: 1, melta: 1 } });
    let names: string[] = [];
    const next = applyTypeWargearChange(unit, 'sergeant', 'sword', 'select', (a) => (names = a));
    expect(next.wargear).toEqual({ sergeant: { sword: 1 }, trooper: { melta: 1 } });
    expect(names).toEqual(['Flamer']);
    expect(getUnitTypeWarnings(next)).toEqual([]);
  });

  it('leaves a pick that was over before the click, also when an unrelated one changes', () => {
    const over = unitOf(
      led(),
      { sergeant: 1, trooper: 4 },
      { sergeant: { sword: 1 }, trooper: { flamer: 1 } }
    );
    let told = false;
    const changed = applyTypeItemChange(over, 'trooper', 'melta', 'add', () => (told = true));
    expect(changed.wargear!.trooper).toEqual({ flamer: 1, melta: 1 });
    const smaller = minus(unitOf(led(), { sergeant: 1, trooper: 5 }, over.wargear), 'trooper');
    expect(smaller.next.wargear).toEqual(over.wargear);
    expect(told).toBe(false);
  });

  it('takes off and names a unit-level pick it closes', () => {
    const unit = led({
      unitWargearGroups: [choice('banner', 0, 1, [])],
      unitWargearOptions: [
        {
          ...option('banner', 'Banner', 'banner'),
          limitModifiers: [
            {
              field: 'max',
              op: 'set',
              value: 0,
              when: {
                count: { kind: 'option', refs: [{ modelGroupId: 'sergeant', optionId: 'sword' }] },
                op: 'atLeast',
                value: 1,
              },
            },
          ],
        },
      ],
    });
    const held: Unit = {
      ...unitOf(unit, { sergeant: 1, trooper: 4 }),
      unitWargear: { banner: 1 },
    };
    let names: string[] = [];
    const next = applyTypeWargearChange(held, 'sergeant', 'sword', 'select', (a) => (names = a));
    expect(next.unitWargear).toBeUndefined();
    expect(names).toEqual(['Banner']);
  });
});

describe.runIf(HAS_REAL_DATA)('down from 20 to 10 models (task 21.93)', () => {
  const squads = [
    {
      name: 'Cadian Shock Troops',
      sergeant: 'shock-trooper-sergeant',
      trooper: 'shock-trooper',
      weapons: ['vox caster', 'flamer', 'meltagun'],
      copies: [1, 1, 1],
    },
    {
      name: 'Catachan Jungle Fighters',
      sergeant: 'jungle-fighter-sergeant',
      trooper: 'jungle-fighter',
      weapons: ['vox caster', 'flamer'],
      copies: [1, 2],
    },
    {
      name: 'Death Korps of Krieg',
      sergeant: 'death-korps-watchmaster',
      trooper: 'death-korps-trooper',
      weapons: ['vox caster', 'death korps of krieg medi pack', 'flamer', 'meltagun'],
      copies: [1, 1, 1, 1],
    },
  ];
  /** After how many of the nine trooper "-" the Sergeant's one is clicked. */
  const orders = [0, 4, 9];

  it.each(squads.flatMap((s) => orders.map((after) => ({ ...s, after }))))(
    '$name keeps every special weapon, the Sergeant leaving after $after troopers',
    ({ name, sergeant, trooper, weapons, copies, after }) => {
      const sheetOf = loadRealFactionSync('astra-militarum').find((u) => u.name === name)!;
      let unit = createArmyUnit(sheetOf);
      for (let i = 0; i < 20; i += 1) {
        unit = applyTypeCountChange(applyTypeCountChange(unit, sergeant, 1), trooper, 1);
      }
      weapons.forEach((key, w) => {
        for (let i = 0; i < copies[w]; i += 1) {
          unit = applyTypeItemChange(unit, trooper, key, 'add');
        }
      });
      const carried = (of: Unit): number[] =>
        weapons.map(
          (key) => getUnitTypeView(of, trooper)[0].items.find((i) => i.key === key)!.count
        );
      const models = (of: Unit): number =>
        Object.values(of.composition!).reduce((sum, n) => sum + n, 0);
      expect(models(unit)).toBe(20);
      expect(carried(unit)).toEqual(copies);

      const clicks: string[] = Array(9).fill(trooper);
      clicks.splice(after, 0, sergeant);
      clicks.forEach((typeId) => {
        const result = minus(unit, typeId);
        expect(result.next).not.toBe(unit);
        expect([...result.withModel, ...result.takenOff]).toEqual([]);
        unit = result.next;
        expect(carried(unit)).toEqual(copies);
        // Between the printed sizes the trooper's derived minimum is not warned about.
        expect(
          getUnitTypeWarnings(unit).filter((w) => w.includes('below its minimum of 1'))
        ).toEqual([]);
      });
      expect(models(unit)).toBe(10);
      expect(getUnitTypeWarnings(unit)).toEqual([]);
    }
  );
});

describe.runIf(HAS_REAL_DATA)('the two click-test squads (task 21.93)', () => {
  const full = (slug: string, id: string, typeId: string): Unit => {
    let unit = createArmyUnit(findRealUnit(loadRealFactionSync(slug), id));
    for (let i = 0; i < 20; i += 1) unit = applyTypeCountChange(unit, typeId, 1);
    return unit;
  };
  const addAll = (start: Unit, typeId: string, itemKey: string): Unit => {
    let unit = start;
    for (let i = 0; i < 20; i += 1) unit = applyTypeItemChange(unit, typeId, itemKey, 'add');
    return unit;
  };
  const count = (unit: Unit, typeId: string, itemKey: string): number =>
    getUnitTypeView(unit, typeId)[0].items.find((i) => i.key === itemKey)!.count;

  it('Heavy Intercessors: a Heavy Bolter goes at the line, the common rifle above it', () => {
    const type = 'heavy-intercessors';
    const unit = addAll(
      full('space-marines', 'heavy-intercessor-squad', type),
      type,
      'heavy bolter'
    );
    expect(count(unit, type, 'heavy bolter')).toBe(2);
    const first = minus(unit, type);
    expect(count(first.next, type, 'heavy bolter')).toBe(1);
    expect(first.withModel).toEqual(['Heavy Bolter']);
    const second = minus(first.next, type);
    expect(count(second.next, type, 'heavy bolter')).toBe(1);
    expect(second.withModel).toEqual([]);
  });

  it('Battle Sisters: an item click names no weapon the squad still has', () => {
    const type = 'battle-sister';
    let unit = createArmyUnit(
      findRealUnit(loadRealFactionSync('adepta-sororitas'), 'battle-sisters-squad')
    );
    const clicks = [
      ['meltagun', 'add'],
      ['artificer crafted storm bolter', 'add'],
      ['meltagun', 'remove'],
      ['multi melta', 'add'],
    ] as const;
    clicks.forEach(([key, action]) => {
      const before = unit;
      let names: string[] = [];
      unit = applyTypeItemChange(unit, type, key, action, (a) => (names = a));
      expect(unit).not.toBe(before);
      names.forEach((name) => {
        const itemKey = name.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
        expect(count(unit, type, itemKey)).toBeLessThan(count(before, type, itemKey));
      });
    });
  });

  it('Celestian Sacresants: "-" works with every model on halberds', () => {
    const type = 'celestian-sacresant';
    const unit = addAll(
      full('adepta-sororitas', 'celestian-sacresants', type),
      type,
      'anointed halberd'
    );
    const models = count(unit, type, 'anointed halberd');
    const result = minus(unit, type);
    expect(count(result.next, type, 'anointed halberd')).toBe(models - 1);
    expect(result.withModel).toEqual(['Anointed Halberd']);
  });
});

describe.runIf(HAS_REAL_DATA)("a pick a click takes from another type's model (task 21.93)", () => {
  const reavers = (): Unit => {
    const sheetOf = loadRealFactionSync('drukhari').find((u) => u.name === 'Reavers')!;
    let unit = createArmyUnit(sheetOf);
    for (let i = 0; i < 3; i += 1) unit = applyTypeCountChange(unit, 'reaver', 1);
    for (let i = 0; i < 2; i += 1) unit = applyTypeItemChange(unit, 'reaver', 'blaster', 'add');
    return unit;
  };
  const blasters = (unit: Unit): number =>
    getUnitTypeView(unit, 'reaver')[0].items.find((i) => i.key === 'blaster')!.count;

  it("names the squad's Blaster the Champion's takes, the unit's total unchanged", () => {
    const unit = reavers();
    expect(blasters(unit)).toBe(2);
    let names: string[] = [];
    const next = applyTypeWargearChange(
      unit,
      'arena-champion',
      'bike-weapon-blaster',
      'select',
      (a, b) => (names = [...a, ...b])
    );
    expect(blasters(next)).toBe(1);
    expect(names).toEqual(['Blaster']);
  });

  it('names nothing when the click stays inside its own type', () => {
    let names: string[] = [];
    const unit = applyTypeItemChange(reavers(), 'reaver', 'blaster', 'remove');
    const next = applyTypeItemChange(unit, 'reaver', 'heat lance', 'add', (x) => (names = x));
    expect(next).not.toBe(unit);
    expect(blasters(next)).toBe(1);
    expect(names).toEqual([]);
  });
});

describe('the line naming what went (task 21.93)', () => {
  const bolter = { takenOff: [], withModel: ['Heavy bolter'] };
  const fist = { takenOff: ['Power fist'], withModel: [] };

  it('stays over a click that takes nothing, and over a refused one', () => {
    expect(nextRemovedPicks(bolter, NOTHING_REMOVED, true)).toBe(bolter);
    expect(nextRemovedPicks(bolter, fist, false)).toBe(bolter);
    expect(nextRemovedPicks(NOTHING_REMOVED, NOTHING_REMOVED, true)).toBe(NOTHING_REMOVED);
  });

  it('gives way to a newer accepted loss of either kind', () => {
    expect(nextRemovedPicks(bolter, fist, true)).toBe(fist);
    expect(nextRemovedPicks(fist, bolter, true)).toBe(bolter);
  });
});

describe('what the header "-" says before the click (task 21.93)', () => {
  // The squad may hold its flamer only from 6 models.
  const squad = sheet(
    [
      member('leader', 'leader', { category: 'leader', maxQuantity: 2, minQuantity: 1 }),
      { ...gun(), minQuantity: 2 },
    ],
    [3, 4, 5, 6, 7].map((n) => ({ leader: 1, trooper: n - 1 }))
  );
  squad.modelGroups!.trooper.availableOptions[1].limitModifiers = [below(6, 0)];
  squad.modelGroups!.trooper.availableOptions[1].max = 1;

  it('names what it takes from another model type, as the line after it does', () => {
    const unit = unitOf(squad, { leader: 2, trooper: 4 }, { trooper: { flamer: 1 } });
    const hint = getUnitTypeView(unit, 'leader')[0].decreaseEffects;
    const result = minus(unit, 'leader');
    expect([...result.withModel, ...result.takenOff]).toEqual(['Flamer']);
    expect(hint).toEqual([{ key: 'flamer', name: 'Flamer', delta: -1 }]);
  });

  it('says nothing where the click takes nothing', () => {
    const unit = unitOf(squad, { leader: 2, trooper: 5 }, { trooper: { flamer: 1 } });
    expect(getUnitTypeView(unit, 'leader')[0].decreaseEffects).toEqual([]);
  });
});
