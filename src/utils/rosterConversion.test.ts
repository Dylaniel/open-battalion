import { describe, expect, it, vi } from 'vitest';
import type { Army, ModelGroup, Unit, WargearChoiceGroup, WargearOption } from '../types/army';
import { applyArmyEdit, buildNewArmy } from './armyForm';
import { getArmyUnits } from './armyDefinitions';
import { createFactionChangeGate } from './factionChange';
import { FakeStorage } from './fakeStorage';
import {
  applyRosterEdit,
  carryUnit,
  changeArmyRoster,
  describeListNotice,
  shownListNotice,
  submitArmyEdit,
} from './rosterConversion';
import type { RosterChange } from './rosterConversion';
import { loadArmiesFromStorage, saveArmiesToStorage } from './storedArmies';
import { toStoredArmy } from './storedArmyHydration';
import { createArmyUnit } from './unitUtils';

// Every datasheet, name and number here is made up, save the unit names the Warlord tables hold.

const STATS = {
  movement: 1,
  toughness: 1,
  save: 1,
  wounds: 1,
  leadership: 1,
  objectiveControl: 1,
};

const option = (id: string, name: string, groupId = id): WargearOption => ({
  id,
  name,
  groupId,
  description: name,
});

const slot = (id: string, extra: Partial<WargearChoiceGroup> = {}): WargearChoiceGroup => ({
  id,
  name: id,
  min: 0,
  max: 1,
  defaultOptionIds: [],
  ...extra,
});

const group = (
  id: string,
  min: number,
  max: number,
  extra: Partial<ModelGroup> = {}
): ModelGroup => ({
  id,
  name: id,
  category: 'follower',
  stats: STATS,
  minQuantity: min,
  maxQuantity: max,
  availableOptions: [],
  equippedWargear: [id],
  ...extra,
});

const sheet = (name: string, extra: Partial<Unit> = {}): Unit => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  name,
  faction: 'Orks',
  role: 'ELITES',
  basePoints: 100,
  stats: STATS,
  options: [],
  weapons: [],
  abilities: [],
  ...extra,
});

/** A leader and troopers, priced at 5 and 10 models. */
const squad = (
  options: WargearOption[] = [],
  groups: WargearChoiceGroup[] = [],
  extra: Partial<Unit> = {},
  prices: [number, number] = [100, 200],
  trooper: Partial<ModelGroup> = {}
): Unit =>
  sheet('Test Squad', {
    modelGroups: {
      boss: group('boss', 1, 1),
      troopers: group('troopers', 4, 9, {
        availableOptions: options,
        wargearGroups: groups,
        ...trooper,
      }),
    },
    pointTiers: [
      { composition: { boss: 1, troopers: 4 }, points: prices[0] },
      { composition: { boss: 1, troopers: 9 }, points: prices[1] },
    ],
    ...extra,
  });

const instance = (datasheet: Unit, extra: Partial<Unit> = {}): Unit => ({
  ...createArmyUnit(datasheet),
  roster: 'Orks',
  ...extra,
});

const TARGET = { edition: '10th' as const, roster: 'Necrons' };

const carry = (unit: Unit, next: Unit) => carryUnit(unit, next, TARGET, 'otherDatasheets');

const armyOf = (parts: Partial<Army>, faction = 'Orks'): Army => ({
  id: 'army',
  ...buildNewArmy(
    { armyName: 'Test', faction, subFaction: undefined, detachment: 'Any', points: 2000, note: '' },
    '10th'
  ),
  ...parts,
});

const change = (prev: Army, roster: Unit[], data: Partial<Army> = {}): RosterChange =>
  changeArmyRoster(prev, applyArmyEdit(prev, { faction: 'Necrons', ...data }), roster);

describe('carryUnit', () => {
  const options = [option('flamer', 'Test flamer'), option('saw', 'Test saw')];
  const groups = [slot('flamer'), slot('saw')];

  it('changes nothing but the roster on an identical datasheet', () => {
    const datasheet = squad(options, groups);
    const unit = instance(datasheet, {
      composition: { boss: 1, troopers: 6 },
      wargear: { troopers: { flamer: 1 } },
      totalPoints: 200,
      isWarlord: true,
      quantity: 2,
    });
    const result = carry(unit, datasheet);
    expect(result.problem).toBeNull();
    expect(result.removed).toEqual([]);
    expect(result.unit).toMatchObject({
      id: unit.id,
      roster: 'Necrons',
      composition: unit.composition,
      wargear: unit.wargear,
      totalPoints: 200,
      isWarlord: true,
      quantity: 2,
    });
  });

  it('takes the new prices and stats, with the same models', () => {
    const next = squad([], [], { stats: { ...STATS, movement: 7 } }, [130, 230]);
    const result = carry(instance(squad()), next);
    expect(result.unit.totalPoints).toBe(130);
    expect(result.unit.stats.movement).toBe(7);
    expect(result.unit.composition).toEqual({ boss: 1, troopers: 4 });
  });

  it('keeps a pick whose id the new version renamed, however the name is worded', () => {
    const before = squad(
      [option('a1', 'Test gun and two knives'), option('a2', 'Heavy-test axe')],
      [slot('a1'), slot('a2')]
    );
    const after = squad(
      [option('b1', '2 knives, test gun'), option('b2', 'heavy test axe')],
      [slot('b1'), slot('b2')]
    );
    const result = carry(instance(before, { wargear: { troopers: { a1: 1, a2: 1 } } }), after);
    expect(result.removed).toEqual([]);
    expect(result.unit.wargear).toEqual({ troopers: { b1: 1, b2: 1 } });
  });

  it('puts two picks of one name in the two slots that offer it', () => {
    const twoSlots = (ids: [string, string]) =>
      squad(
        [option(ids[0], 'Test claw', 'left'), option(ids[1], 'Test claw', 'right')],
        [slot('left', { replaces: ['l'] }), slot('right', { replaces: ['r'] })]
      );
    const unit = instance(twoSlots(['a', 'b']), { wargear: { troopers: { a: 1, b: 1 } } });
    const result = carry(unit, twoSlots(['c', 'd']));
    expect(result.unit.wargear).toEqual({ troopers: { c: 1, d: 1 } });
    const right = carry(
      instance(twoSlots(['a', 'b']), { wargear: { troopers: { b: 1 } } }),
      twoSlots(['c', 'd'])
    );
    expect(right.unit.wargear).toEqual({ troopers: { d: 1 } });
  });

  it('removes and names a pick and a unit option the new version lacks', () => {
    const before = squad(options, groups, {
      options: [{ id: 'banner', name: 'Test banner', points: 0 }],
    });
    const unit = instance(before, {
      wargear: { troopers: { flamer: 1, saw: 1 } },
      selectedOptions: ['banner'],
    });
    const result = carry(unit, squad([options[0]], [groups[0]]));
    expect(result.problem).toBeNull();
    expect(result.removed).toEqual(['Test saw', 'Test banner']);
    expect(result.unit.wargear).toEqual({ troopers: { flamer: 1 } });
    expect(result.unit.selectedOptions).toEqual([]);
  });

  it('keeps unit-level picks the same way', () => {
    const before = squad([], [], {
      unitWargearOptions: [option('icon', 'Test icon'), option('horn', 'Test horn')],
      unitWargearGroups: [slot('icon'), slot('horn')],
    });
    const after = squad([], [], {
      unitWargearOptions: [option('icon-2', 'Test icon')],
      unitWargearGroups: [slot('icon-2')],
    });
    const result = carry(instance(before, { unitWargear: { icon: 1, horn: 1 } }), after);
    expect(result.unit.unitWargear).toEqual({ 'icon-2': 1 });
    expect(result.removed).toEqual(['Test horn']);
  });

  it('keeps the mix and total when the model groups are renamed', () => {
    const renamed = sheet('Test Squad', {
      modelGroups: {
        chief: group('chief', 1, 1, { name: 'boss' }),
        grunts: group('grunts', 4, 9, { equippedWargear: ['troopers'] }),
      },
      pointTiers: [
        { composition: { chief: 1, grunts: 4 }, points: 110 },
        { composition: { chief: 1, grunts: 9 }, points: 210 },
      ],
    });
    const unit = instance(squad(), { composition: { boss: 1, troopers: 7 } });
    const result = carry(unit, renamed);
    expect(result.problem).toBeNull();
    expect(result.unit.composition).toEqual({ chief: 1, grunts: 7 });
  });

  it('refuses a unit too big or too small for the new version', () => {
    const big = instance(squad(), { composition: { boss: 1, troopers: 9 }, totalPoints: 200 });
    const small = squad([], [], {
      pointTiers: [{ composition: { boss: 1, troopers: 4 }, points: 100 }],
    });
    expect(carry(big, small).problem).toBe(
      "The Necrons version of Test Squad can't take as many models. Make the unit smaller or delete it first."
    );
    const tenOnly = squad([], [], {
      pointTiers: [{ composition: { boss: 1, troopers: 9 }, points: 200 }],
    });
    expect(carry(instance(squad()), tenOnly).problem).toBe(
      'The Necrons version of Test Squad needs more models. Make the unit bigger or delete it first.'
    );
  });

  const capped = (unitMax: number) =>
    squad([{ ...option('gun', 'Test gun'), unitMax }], [slot('gun')]);

  it('refuses a weapon mix the new version does not allow, in its warning’s words', () => {
    const unit = instance(capped(2), { wargear: { troopers: { gun: 2 } } });
    expect(carry(unit, capped(1)).problem).toMatch(
      /^The Necrons version of Test Squad doesn't allow this: .+over its limit of 1.*\. Change the unit or delete it first\.$/
    );
  });

  it('does not refuse a unit that was already over that limit', () => {
    const unit = instance(capped(1), { wargear: { troopers: { gun: 2 } } });
    expect(carry(unit, capped(1)).problem).toBeNull();
  });

  it('takes off a [Crucible] pick the new version forbids, and keeps a plain one', () => {
    const character = (gunMax: number) =>
      sheet('Test Hero [Crucible]', {
        crucible: true,
        modelGroups: {
          hero: group('hero', 1, 1, {
            availableOptions: [option('gun', 'Test gun')],
            wargearGroups: [slot('gun', { max: gunMax })],
          }),
        },
        pointTiers: [{ composition: { hero: 1 }, points: 80 }],
      });
    const unit = instance(character(1), { wargear: { hero: { gun: 1 } } });
    const result = carry(unit, character(0));
    expect(result.removed).toEqual(['Test gun']);
    expect(result.unit.wargear).toBeUndefined();
    expect(result.problem).toBeNull();
  });
});

describe('carrying picks into fewer slots', () => {
  /** One model offering `ids` (a gun, a claw) in the first and last of `slots`. */
  const armed = (ids: [string, string], slots: WargearChoiceGroup[]): Unit =>
    sheet('Test Walker', {
      modelGroups: {
        walker: group('walker', 1, 1, {
          availableOptions: [
            option(ids[0], 'Test gun', slots[0].id),
            option(ids[1], 'Test claw', slots[slots.length - 1].id),
          ],
          wargearGroups: slots,
        }),
      },
      pointTiers: [{ composition: { walker: 1 }, points: 90 }],
    });
  const twoArms = (): Unit =>
    instance(armed(['a', 'b'], [slot('left'), slot('right')]), {
      wargear: { walker: { a: 1, b: 1 } },
    });

  it('keeps one of two picks that map to one slot and names the other', () => {
    const result = carry(twoArms(), armed(['g', 'c'], [slot('arm')]));
    expect(result.problem).toBeNull();
    expect(result.unit.wargear).toEqual({ walker: { g: 1 } });
    expect(result.removed).toEqual(['Test claw']);
  });

  it('lets a pick that only repeats a default give way, and names it', () => {
    const result = carry(twoArms(), armed(['g', 'c'], [slot('arm', { defaultOptionIds: ['g'] })]));
    expect(result.unit.wargear).toEqual({ walker: { c: 1 } });
    expect(result.removed).toEqual(['Test gun']);
  });

  it('keeps the copies there is room for', () => {
    const before = squad([option('a', 'Test gun')], [slot('a')]);
    const after = squad([{ ...option('g', 'Test gun'), unitMax: 2 }], [slot('g')]);
    const result = carry(instance(before, { wargear: { troopers: { a: 4 } } }), after);
    expect(result.unit.wargear).toEqual({ troopers: { g: 2 } });
    expect(result.removed).toEqual(['Test gun']);
  });
});

describe('keeping standard gear', () => {
  /** One model whose arm holds `standard` unless something else is picked. */
  const walker = (standard: string, offered: [string, string][], extra = {}): Unit =>
    sheet('Test Walker', {
      modelGroups: {
        walker: group('walker', 1, 1, {
          equippedWargear: [standard],
          availableOptions: offered.map(([id, name]) => option(id, name, 'arm')),
          wargearGroups: [
            slot('arm', { min: 1, replaces: [standard], defaultOptionIds: [offered[0][0]] }),
          ],
          ...extra,
        }),
      },
      pointTiers: [{ composition: { walker: 1 }, points: 90 }],
    });
  const gunner = walker('test-gun', [['own-gun', 'Test gun']]);
  const clawed = walker('test-claw', [
    ['claw', 'Test claw'],
    ['gun', 'Test gun'],
  ]);

  it('stores it as a pick where the new version offers it, and drops it on the way back', () => {
    const unit = instance(gunner);
    const there = carry(unit, clawed);
    expect(there.unit.wargear).toEqual({ walker: { gun: 1 } });
    expect(there.removed).toEqual([]);
    const back = carry(there.unit, gunner);
    expect(back.unit.wargear).toBeUndefined();
    expect(back.removed).toEqual([]);
  });

  it('never displaces a pick, and follows the new datasheet for an item it lacks', () => {
    const picker = walker('test-gun', [
      ['own-gun', 'Test gun'],
      ['own-saw', 'Test saw'],
    ]);
    const sawn = instance(picker, { wargear: { walker: { 'own-saw': 1 } } });
    const sawClaw = walker('test-claw', [
      ['claw', 'Test claw'],
      ['gun', 'Test gun'],
      ['saw', 'Test saw'],
    ]);
    expect(carry(sawn, sawClaw).unit.wargear).toEqual({ walker: { saw: 1 } });
    const plain = carry(instance(gunner), walker('test-claw', [['claw', 'Test claw']]));
    expect(plain.unit.wargear).toBeUndefined();
    expect(plain.removed).toEqual([]);
  });

  it('names it when every slot that offers it already holds a pick', () => {
    const sawn = walker('test-gun', [['own-gun', 'Test gun']], {
      availableOptions: [option('saw', 'Test saw', 'back')],
      wargearGroups: [slot('back')],
      wargearNames: { 'test-gun': 'Test gun' },
    });
    const sawClaw = walker('test-claw', [
      ['claw', 'Test claw'],
      ['gun', 'Test gun'],
      ['saw', 'Test saw'],
    ]);
    const result = carry(instance(sawn, { wargear: { walker: { saw: 1 } } }), sawClaw);
    expect(result.problem).toBeNull();
    expect(result.unit.wargear).toEqual({ walker: { saw: 1 } });
    expect(result.removed).toEqual(['Test gun']);
  });

  it('drops and names it when the new version does not allow it', () => {
    const barred = walker('test-claw', [
      ['claw', 'Test claw'],
      ['gun', 'Test gun'],
    ]);
    const group = barred.modelGroups?.walker;
    if (group !== undefined) group.availableOptions[1] = { ...group.availableOptions[1], max: 0 };
    const result = carry(instance(gunner), barred);
    expect(result.problem).toBeNull();
    expect(result.unit.wargear).toBeUndefined();
    expect(result.removed).toEqual(['Test gun']);
  });
});

describe('refusing by what is broken, not by its wording', () => {
  const capped = (unitMax: number, groupName = 'gun'): Unit =>
    squad(
      [{ ...option('gun', 'Test gun'), unitMax: 9 }],
      [slot('gun', { name: groupName, max: null })],
      { sharedLimits: undefined },
      [100, 200],
      { wargearGroups: [slot('gun', { name: groupName, max: unitMax, perModels: 5 })] }
    );
  const over = (): Unit => instance(capped(1), { wargear: { troopers: { gun: 3 } } });

  it('does not refuse a breach the unit had because its group is renamed', () => {
    expect(carry(over(), capped(1, 'Renamed mount')).problem).toBeNull();
  });

  it('refuses a breach that grows', () => {
    expect(carry(over(), capped(0, 'Renamed mount')).problem).toMatch(
      /^The Necrons version of Test Squad doesn't allow this: .+3.+\. Change the unit/
    );
  });

  it('refuses a model type cut down to the new version’s size', () => {
    const typed = (specialMax: number): Unit =>
      sheet('Test Squad', {
        modelGroups: {
          troopers: group('troopers', 3, 5),
          specials: group('specials', 0, specialMax),
        },
        pointTiers: [{ composition: { troopers: 5 }, points: 100 }],
      });
    const unit = instance(typed(2), { composition: { troopers: 3, specials: 2 } });
    expect(carry(unit, typed(2)).problem).toBeNull();
    expect(carry(unit, typed(1)).problem).toMatch(
      /^The Necrons version of Test Squad doesn't allow this: .+over its limit of 1\. /
    );
  });
});

it('shows the list’s notice until the army it names is deleted', () => {
  const notice = describeListNotice('named', 'Test', 'Line.');
  const named = armyOf({ id: 'named' });
  const other = armyOf({ id: 'other' });
  expect(shownListNotice(notice, [named, other])).toBe('In "Test":\nLine.');
  expect(shownListNotice(notice, [named])).toBe('In "Test":\nLine.');
  expect(shownListNotice(notice, [other])).toBeNull();
  expect(shownListNotice(null, [named])).toBeNull();
});

describe('changeArmyRoster', () => {
  const plain = sheet('Plain Unit');

  it('writes no roster on a converted unit and leaves a stub as it was', () => {
    const stub = instance(plain, { id: 'stub', missingDatasheet: true });
    const prev = armyOf({ otherDatasheets: [instance(plain), stub] });
    const { army, error, notice } = change(prev, [sheet('Plain Unit', { faction: 'Necrons' })]);
    expect(error).toBeNull();
    expect(notice).toBeNull();
    expect(army.otherDatasheets[0].faction).toBe('Necrons');
    expect(army.otherDatasheets[1]).toBe(stub);
    const stored = toStoredArmy(army).otherDatasheets;
    expect(stored[0].roster).toBeUndefined();
    expect(stored[1].roster).toBe('Orks');
  });

  it('finds a datasheet under another id by its name', () => {
    const prev = armyOf({ otherDatasheets: [instance(plain)] });
    const renamed = sheet('PLAIN UNIT', { id: 'plain-2', basePoints: 110 });
    const { army } = change(prev, [renamed]);
    expect(army.otherDatasheets[0]).toMatchObject({ datasheetId: 'plain-2', totalPoints: 110 });
  });

  it('converts nothing when the roster stays the same', () => {
    const prev = armyOf({ otherDatasheets: [instance(plain)] });
    const roster = [sheet('Plain Unit', { basePoints: 500 })];
    const same = change(prev, roster, { faction: 'Orks', armyName: 'Renamed' });
    expect(same.army.otherDatasheets).toBe(prev.otherDatasheets);
    expect(same.army.armyName).toBe('Renamed');
    const unchanged = applyRosterEdit(prev, { armyName: 'Again' }, null);
    expect(unchanged.army.otherDatasheets).toBe(prev.otherDatasheets);
    expect(unchanged.notice).toBeNull();
  });

  it('saves through the gate with what changed, or refuses with the reason', async () => {
    const prev = armyOf({ otherDatasheets: [instance(plain)] });
    const submit = vi.fn();
    const refuse = vi.fn();
    const data = { faction: 'Necrons' };
    const send = (roster: Unit[]) =>
      submitArmyEdit(
        createFactionChangeGate(
          () => {},
          async () => roster
        ),
        () => prev,
        data,
        submit,
        refuse
      );
    const dear = [sheet('Plain Unit', { basePoints: 120 })];
    await send(dear);
    expect(refuse).not.toHaveBeenCalled();
    expect(submit.mock.calls[0]).toEqual([
      data,
      { rosterUnits: dear, notice: expect.stringContaining('100 → 120 points') },
    ]);
    await send([sheet('Plain Unit', { basePoints: 4001 })]);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(refuse).toHaveBeenCalledWith(expect.stringContaining('With the Necrons versions'));
    expect(describeListNotice('army', 'Test', 'Line.')?.text).toBe('In "Test":\nLine.');
    expect(describeListNotice('army', 'Test', null)).toBeNull();
  });

  it('runs again on the army as it is now, keeping what changed meanwhile', () => {
    const before = armyOf({ otherDatasheets: [instance(plain, { id: 'a' })] });
    const roster = [sheet('Plain Unit', { basePoints: 120 })];
    const now = {
      ...before,
      otherDatasheets: [...before.otherDatasheets, instance(plain, { id: 'b' })],
    };
    const { army } = applyRosterEdit(now, { faction: 'Necrons' }, roster);
    expect(army.otherDatasheets.map((u) => [u.id, u.totalPoints])).toEqual([
      ['a', 120],
      ['b', 120],
    ]);
  });

  it('words the notice, counting identical lines once', () => {
    const saw = [option('saw', 'Test saw')];
    const before = squad(saw, [slot('saw')]);
    const cheap = sheet('Plain Unit', { basePoints: 100 });
    const picked = (id: string) => instance(before, { id, wargear: { troopers: { saw: 1 } } });
    const prev = armyOf({
      otherDatasheets: [
        picked('a'),
        picked('b'),
        instance(cheap, { id: 'c' }),
        instance(cheap, { id: 'd' }),
      ],
    });
    const { notice } = change(prev, [
      squad([], [], {}, [90, 200]),
      sheet('Plain Unit', { basePoints: 120 }),
    ]);
    expect(notice?.split('\n')).toEqual([
      'Now using the Necrons versions.',
      'Test Squad ×2: removed Test saw, 100 → 90 points each.',
      'Plain Unit ×2: 100 → 120 points each.',
      "Changing back won't restore removed picks.",
    ]);
  });

  it('says a new required choice, and nothing about removals when there are none', () => {
    const ability = [option('might', 'Test might', 'abilities')];
    const hero = (min: number) =>
      sheet('Test Hero [Crucible]', {
        crucible: true,
        role: 'HQ',
        modelGroups: {
          hero: group('hero', 1, 1, {
            availableOptions: ability,
            wargearGroups: [slot('abilities', { min })],
          }),
        },
        pointTiers: [{ composition: { hero: 1 }, points: 80 }],
      });
    const prev = armyOf({ characters: [instance(hero(0))] });
    expect(change(prev, [hero(1)]).notice).toBe(
      'Now using the Necrons versions.\nTest Hero [Crucible]: needs a new choice on its page.'
    );
  });

  it('moves a unit whose role differs, before the copy limit is judged', () => {
    const elite = sheet('Plain Unit');
    const character = sheet('Plain Unit', { role: 'HQ' });
    const prev = armyOf({ characters: [instance(character, { isWarlord: true })] });
    const { army, notice } = change(prev, [elite]);
    expect(army.characters).toEqual([]);
    expect(army.otherDatasheets).toHaveLength(1);
    expect(notice).toBe(
      'Now using the Necrons versions.\nPlain Unit: moved to Other Datasheets, no longer the Warlord.'
    );

    // Four of a Battleline datasheet are allowed; three of one that is not.
    const line = sheet('Line Unit', { role: 'TROOPS' });
    const four = [1, 2, 3, 4].map((n) => instance(line, { id: `l${n}` }));
    const refused = change(armyOf({ battleline: four }), [sheet('Line Unit')]);
    expect(refused.error).toMatch(/^With the Necrons versions: .+Line Unit.+ Nothing was saved\.$/);
    expect(refused.army.battleline).toEqual(four);
    expect(refused.notice).toBeNull();
  });

  it('takes a barred Warlord’s mark off and gives it to the unit that must have it', () => {
    const jester = sheet('Death Jester', { role: 'HQ' });
    const angron = sheet('Angron', { role: 'HQ' });
    const prev = armyOf({
      characters: [instance(jester, { id: 'j', isWarlord: true }), instance(angron, { id: 'a' })],
    });
    const { army, notice } = change(prev, [jester, angron], { faction: 'Drukhari' });
    expect(army.characters.map((u) => u.isWarlord === true)).toEqual([false, true]);
    expect(notice).toContain("Death Jester: can't be your Warlord here, so the mark is off.");
    expect(notice).toContain('Angron must be your Warlord.');
    expect(notice).not.toContain('removed picks');
  });

  it('refuses the whole edit for a unit problem, and returns the army as it was', () => {
    const big = instance(squad(), { id: 's', composition: { boss: 1, troopers: 9 } });
    const prev = armyOf({ otherDatasheets: [instance(plain), big] });
    const small = squad([], [], {
      pointTiers: [{ composition: { boss: 1, troopers: 4 }, points: 100 }],
    });
    const result = change(prev, [plain, small], { armyName: 'New name' });
    expect(result.error).toContain("can't take as many models");
    expect(result.army).toBe(prev);
  });

  it('refuses more Unaligned points than the army may hold', () => {
    const ally = (points: number) =>
      sheet('Test Beast', { allyGroup: 'unaligned', basePoints: points });
    const prev = armyOf({ alliedUnits: [instance(ally(400))] });
    expect(change(prev, [ally(600)]).error).toMatch(
      /^With the Necrons versions: .+Unaligned Forces\. Nothing was saved\.$/
    );
    // Lowering the points limit in the same edit only warns, as it does without a conversion.
    expect(change(prev, [ally(400)], { points: 1000 }).error).toBeNull();
  });

  it('refuses going over the ceiling, without saying twice that nothing changed', () => {
    const prev = armyOf({ otherDatasheets: [instance(plain)] });
    const { error } = change(prev, [sheet('Plain Unit', { basePoints: 4001 })]);
    expect(error).toMatch(/^With the Necrons versions: That would take .+nothing was changed\.$/);
  });

  it('allows going over the player’s own points limit', () => {
    const prev = armyOf({ otherDatasheets: [instance(plain)] });
    const result = change(prev, [sheet('Plain Unit', { basePoints: 2500 })]);
    expect(result.error).toBeNull();
    expect(result.notice).toContain('Plain Unit: 100 → 2500 points.');
  });

  it('saves and loads back as converted, with no load notice', async () => {
    const before = squad([option('a', 'Test saw')], [slot('a')]);
    const after = squad([option('b', 'Test saw')], [slot('b')], {}, [130, 230]);
    const prev = armyOf({
      otherDatasheets: [instance(before, { wargear: { troopers: { a: 1 } } })],
    });
    const { army } = change(prev, [after]);
    const storage = new FakeStorage();
    expect(saveArmiesToStorage(storage, [army])).toBeNull();
    const loaded = await loadArmiesFromStorage(storage, async () => [after]);
    expect(loaded.notice ?? null).toBeNull();
    const [unit] = getArmyUnits(loaded.armies[0]);
    expect(unit).toMatchObject({
      roster: 'Necrons',
      totalPoints: 130,
      wargear: { troopers: { b: 1 } },
    });
  });
});
