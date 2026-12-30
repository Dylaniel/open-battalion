import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Unit, UnitStats, WargearOption } from '../types/army';
import type { ItemEffect } from '../types/itemEffect';
import { abilityParts } from './abilityDisplay';
import { drawItemEffects, hasItemEffects } from './itemEffects';
import { itemKeyOf } from './itemPrice';
import { getModelTypes, type ModelType } from './modelTypes';
import { HAS_REAL_DATA, loadRealFactionSync, REAL_DATA_DIR } from './testRealData';
import { itemGroup, itemStats, itemUnit } from './testItemUnit';
import { effectiveUnitWargear } from './unitGear';
import {
  applyTypeItemChange,
  applyTypeWargearChange,
  applyUnitGearChange,
} from './unitTypeWargear';
import { createArmyUnit, normalizeModelGroupComposition } from './unitUtils';
import { countAt, effectiveWargear } from './wargearSelection';

/**
 * Every unit with `itemEffects` (tasks 21.98 and 21.35): as added, and with each option that gives
 * an item clicked to none, one and the most allowed, as the unit screen clicks it. Which holders
 * the data should have is not pinned here. The made-up units run the same sweep, so it is checked
 * whether or not the data has any.
 */

interface State {
  composition: Record<string, number>;
  wargear: Record<string, Record<string, number>>;
  gear: Record<string, number>;
}

const stateOf = (unit: Unit): State => {
  const composition = normalizeModelGroupComposition(unit, unit.composition);
  return {
    composition,
    wargear: effectiveWargear(unit, composition, unit.wargear),
    gear: effectiveUnitWargear(unit, unit.unitWargear),
  };
};

const effectsOf = (unit: Unit): ItemEffect[] => [
  ...(unit.itemEffects ?? []),
  ...Object.values(unit.modelGroups ?? {}).flatMap((group) => group.itemEffects ?? []),
];

const groupHolds = (state: State, groupId: string, effect: ItemEffect): boolean =>
  effect.optionIds === undefined
    ? state.composition[groupId] > 0
    : effect.optionIds.some((id) => countAt(state.wargear, groupId, id) > 0);

const anyWholeHolder = (unit: Unit, state: State): boolean =>
  (unit.itemEffects ?? []).some(
    (e) => e.optionIds === undefined || e.optionIds.some((id) => (state.gear[id] ?? 0) > 0)
  ) ||
  Object.entries(unit.modelGroups ?? {}).some(([groupId, group]) =>
    (group.itemEffects ?? []).some((e) => e.wholeUnit && groupHolds(state, groupId, e))
  );

const typeHasHolder = (unit: Unit, state: State, type: ModelType): boolean =>
  type.members.some((member) =>
    (member.itemEffects ?? []).some((e) => !e.wholeUnit && groupHolds(state, member.id, e))
  );

/** What is wrong with the drawing of the unit as it stands. */
const faults = (unit: Unit): string[] => {
  const found: string[] = [];
  const before = JSON.stringify(unit);
  const drawing = drawItemEffects(unit);
  if (JSON.stringify(unit) !== before) found.push('the unit was changed');
  const state = stateOf(unit);
  const named = new Set(
    effectsOf(unit).flatMap((e) => Object.keys({ ...e.set, ...e.add }) as (keyof UnitStats)[])
  );
  const whole = anyWholeHolder(unit, state);
  const judge = (key: string, was: UnitStats, now: UnitStats, held: boolean): void => {
    const differ = (Object.keys({ ...was, ...now }) as (keyof UnitStats)[]).filter(
      (stat) => was[stat] !== now[stat]
    );
    if (!held && (differ.length > 0 || drawing.notes[key] !== undefined)) {
      found.push(`${key}: changed or noted with no holder`);
    }
    differ
      .filter((stat) => !stat.startsWith('invulnerableSave') && !named.has(stat))
      .forEach((stat) => found.push(`${key}: ${stat} changed, which no item names`));
  };
  getModelTypes(unit).forEach((type) =>
    type.members.forEach((member) =>
      judge(
        type.id,
        member.stats,
        drawing.unit.modelGroups?.[member.id].stats as UnitStats,
        whole || typeHasHolder(unit, state, type)
      )
    )
  );
  unit.extraProfiles?.forEach((profile, i) =>
    judge(profile.name, profile.stats, drawing.unit.extraProfiles?.[i].stats as UnitStats, whole)
  );
  return found;
};

type Click = (unit: Unit, action: 'add' | 'remove') => Unit;

/** A click on one option of a model group, by whichever control the unit screen gives it. */
const modelClick =
  (groupId: string, option: WargearOption): Click =>
  (unit, action) => {
    const type = getModelTypes(unit).find((t) => t.members.some((m) => m.id === groupId));
    if (type === undefined) return unit;
    const key = itemKeyOf(option.name ?? option.description);
    const byItem = applyTypeItemChange(unit, type.id, key, action);
    if (byItem !== unit) return byItem;
    const byOption = applyTypeWargearChange(unit, type.id, option.id, action);
    if (byOption !== unit) return byOption;
    if (action === 'add') return applyTypeWargearChange(unit, type.id, option.id, 'select');
    // A pick of one is taken off by picking another of its group.
    const others = unit.modelGroups?.[groupId].availableOptions.filter(
      (o) => o.groupId === option.groupId && o.id !== option.id
    );
    for (const other of others ?? []) {
      const next = applyTypeWargearChange(unit, type.id, other.id, 'select');
      if (next !== unit) return next;
    }
    return unit;
  };

interface Target {
  click: Click;
  count: (unit: Unit) => number;
}

/** Every option that gives an item. */
const targets = (unit: Unit): Target[] => [
  ...Object.entries(unit.modelGroups ?? {}).flatMap(([groupId, group]) => {
    const ids = new Set((group.itemEffects ?? []).flatMap((e) => e.optionIds ?? []));
    return group.availableOptions
      .filter((option) => ids.has(option.id))
      .map((option) => ({
        click: modelClick(groupId, option),
        count: (u: Unit) => countAt(stateOf(u).wargear, groupId, option.id),
      }));
  }),
  ...Array.from(new Set((unit.itemEffects ?? []).flatMap((e) => e.optionIds ?? []))).map(
    (id): Target => ({
      click: (u, action) => {
        const next = applyUnitGearChange(u, id, action);
        return next !== u || action === 'remove' ? next : applyUnitGearChange(u, id, 'select');
      },
      count: (u) => stateOf(u).gear[id] ?? 0,
    })
  ),
];

/** Clicks while each click moves the option's count the way asked. */
const clickTo = (unit: Unit, target: Target, action: 'add' | 'remove', steps = 40): Unit => {
  let now = unit;
  for (let i = 0; i < steps; i += 1) {
    const next = target.click(now, action);
    const moved = target.count(next) - target.count(now);
    if (action === 'add' ? moved <= 0 : moved >= 0) return now;
    now = next;
  }
  return now;
};

const drawn = (unit: Unit): string => JSON.stringify(drawItemEffects(unit));

/** Options and ability names the data's entries point at but the unit doesn't have. */
const danglingEntries = (unit: Unit): string[] => {
  const abilities = new Set(unit.abilities.map((ability) => abilityParts(ability).name));
  const gear = new Set((unit.unitWargearOptions ?? []).map((o) => o.id));
  const found = effectsOf(unit)
    .filter((e) => !abilities.has(e.name))
    .map((e) => `no ability ${e.name}`);
  (unit.itemEffects ?? []).forEach((e) =>
    (e.optionIds ?? []).filter((id) => !gear.has(id)).forEach((id) => found.push(`no gear ${id}`))
  );
  Object.values(unit.modelGroups ?? {}).forEach((group) => {
    const ids = new Set(group.availableOptions.map((o) => o.id));
    (group.itemEffects ?? []).forEach((e) =>
      (e.optionIds ?? [])
        .filter((id) => !ids.has(id))
        .forEach((id) => found.push(`${group.id}: no option ${id}`))
    );
  });
  return found;
};

interface SweepResult {
  faults: string[];
  /** States judged. */
  states: number;
  /** Options brought back to their starting count with the same picks. */
  restored: number;
}

const sweep = (datasheet: Unit): SweepResult => {
  const start = createArmyUnit(datasheet);
  const startDrawing = drawn(start);
  const startState = JSON.stringify(stateOf(start));
  const result: SweepResult = { faults: danglingEntries(datasheet), states: 0, restored: 0 };
  const judge = (unit: Unit): void => {
    result.states += 1;
    result.faults.push(...faults(unit));
  };
  judge(start);
  targets(start).forEach((target) => {
    const none = clickTo(start, target, 'remove');
    const one = clickTo(none, target, 'add', 1);
    const most = clickTo(one, target, 'add');
    [none, one, most].forEach(judge);
    const want = target.count(start);
    let back = most;
    for (let i = 0; i < 40 && target.count(back) !== want; i += 1) {
      const next = target.click(back, target.count(back) > want ? 'remove' : 'add');
      if (next === back) break;
      back = next;
    }
    judge(back);
    if (JSON.stringify(stateOf(back)) !== startState) return;
    result.restored += 1;
    if (drawn(back) !== startDrawing) result.faults.push('undoing did not restore the drawing');
  });
  if (drawn(start) !== startDrawing) result.faults.push('the start changed');
  return result;
};

describe('the sweep over made-up units', () => {
  const arm = { id: 'arm', options: ['shield'] };
  const bay = { id: 'bay', options: ['drone:2'], max: 2 };
  const flag = { id: 'flag', options: ['banner', 'horn'], fallback: 'banner' };
  const sheet = itemUnit(
    [
      itemGroup('boss', [1, 1], [flag, arm], {
        itemEffects: [
          { name: 'Banner', add: { objectiveControl: 1 }, wholeUnit: true, optionIds: ['banner'] },
          { name: 'Shield', set: { invulnerableSave: '5+' }, optionIds: ['shield'] },
        ],
      }),
      itemGroup('troop', [3, 3], [bay], {
        itemEffects: [{ name: 'Drone', add: { wounds: 1 }, optionIds: ['drone'] }],
      }),
    ],
    {
      abilities: ['Banner', 'Shield', 'Drone', 'Standard'],
      extraProfiles: [{ name: 'Pilot', stats: itemStats() }],
      unitWargearGroups: [{ id: 'kit', name: 'Kit', min: 0, max: 1, defaultOptionIds: [] }],
      unitWargearOptions: [
        { id: 'standard', description: 'Standard', name: 'Standard', groupId: 'kit' },
      ],
      itemEffects: [
        { name: 'Standard', add: { leadership: -1 }, wholeUnit: true, optionIds: ['standard'] },
      ],
    }
  );

  it('clicks every option to none, one and most, and finds nothing wrong', () => {
    const result = sweep(sheet);

    expect(result.faults).toEqual([]);
    expect(result.states).toBe(1 + 4 * 4);
    expect(result.restored).toBe(4);
  });

  it('reaches no copies, one and the most', () => {
    const start = createArmyUnit(sheet);
    const counts = targets(start).map((target) => {
      const none = clickTo(start, target, 'remove');
      const one = clickTo(none, target, 'add', 1);
      return [none, one, clickTo(one, target, 'add')].map(target.count);
    });

    expect(counts).toEqual([
      [0, 1, 1],
      [0, 1, 1],
      [0, 1, 6],
      [0, 1, 1],
    ]);
  });

  it('reports an entry that points at nothing', () => {
    const wrong = itemUnit([
      itemGroup('troop', [1, 1], [], {
        itemEffects: [{ name: 'Gone', set: { wounds: 9 }, optionIds: ['nothing'] }],
      }),
    ]);

    expect(sweep(wrong).faults).toEqual(['no ability Gone', 'troop: no option nothing']);
  });
});

describe.skipIf(!HAS_REAL_DATA)('item effects over the public data', () => {
  const units = (): Unit[] =>
    fs
      .readdirSync(REAL_DATA_DIR)
      .flatMap((file) => loadRealFactionSync(file.replace(/\.json$/, '')));

  it('gives back every unit without item effects as it is', () => {
    const wrong = units()
      .filter((unit) => !hasItemEffects(unit))
      .filter((unit) => {
        const added = createArmyUnit(unit);
        return drawItemEffects(unit).unit !== unit || drawItemEffects(added).unit !== added;
      })
      .map((unit) => `${unit.faction}: ${unit.id}`);

    expect(wrong).toEqual([]);
  }, 120_000);

  it('holds for every unit with them, through its clicks', () => {
    const wrong = units()
      .filter(hasItemEffects)
      .flatMap((unit) => sweep(unit).faults.map((f) => `${unit.faction}: ${unit.id}: ${f}`));

    expect(wrong).toEqual([]);
  }, 120_000);
});
