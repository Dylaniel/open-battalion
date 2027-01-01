import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import type { ModelGroup, Unit, UnitStats, WargearOption } from '../types/army';
import type { ItemEffect, ItemNote, ItemNoteValue } from '../types/itemEffect';
import { abilityParts } from './abilityDisplay';
import { formatCharacteristic, type CharacteristicKind } from './characteristics';
import { drawItemEffects, hasItemEffects } from './itemEffects';
import { itemKeyOf } from './itemPrice';
import { getBaseMember, getModelTypes, type ModelType } from './modelTypes';
import { findRealUnit, HAS_REAL_DATA, loadRealFactionSync, REAL_DATA_DIR } from './testRealData';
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
 * an item clicked to none and to each count from one to the most allowed, as the unit screen clicks
 * it. Each drawing is compared with statlines, notes and marks worked out here, on their own: who
 * certainly holds an item is counted by pigeonhole, so a number that changes when it may not, or by
 * more than its items allow, fails, and so does a note or a mark that is wrong, missing or extra. A
 * type with no models is judged by the defaults and starting picks of the member a first model
 * would be.
 * The made-up units run the same sweep, so it is checked whether or not the data has any.
 *
 * The units and items the data has are pinned (`PINNED`), so that a lost holder or unit fails.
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

/* ------------------------------------------------------------------ */
/* The statlines worked out independently of `itemEffects.ts`          */
/* ------------------------------------------------------------------ */

/** The most a cap can be in any state: its own value and everything that raises it. */
const largest = (
  base: number | null | undefined,
  modifiers: ModelGroup['limitModifiers'] = []
): number => {
  if (base === null) return Infinity;
  const changes = modifiers.filter((m) => m.field === 'max');
  const sets = changes.flatMap((m) => (m.op === 'set' ? [m.value] : []));
  const adds = changes.flatMap((m) => (m.op !== 'set' && m.value > 0 ? [m.value] : []));
  return Math.max(base ?? 0, ...sets) + adds.reduce((sum, value) => sum + value, 0);
};

const choiceOf = (group: ModelGroup, id: string | undefined) =>
  group.wargearGroups?.find((choice) => choice.id === id);

/** How many copies of the option a choice hangs under one model can have. */
const carriersOf = (group: ModelGroup, choiceId: string | undefined): number => {
  const parentId = choiceOf(group, choiceId)?.parentOptionId;
  const parent = group.availableOptions.find((o) => o.id === parentId);
  return parent === undefined ? 1 : optionCap(group, parent);
};

const optionCap = (group: ModelGroup, option: WargearOption): number => {
  const own = largest(option.max, option.limitModifiers);
  const choice = choiceOf(group, option.groupId);
  const shared = choice === undefined ? 1 : largest(choice.max, choice.limitModifiers);
  return Math.max(1, own > 0 ? own : shared) * carriersOf(group, option.groupId);
};

interface PerModel {
  /** The fewest and the most copies of the item any one model of the group can be holding. */
  least: number;
  most: number;
  /** Copies held by the group. */
  copies: number;
  /** Copies one model may hold at all. */
  cap: number;
}

const perModel = (
  state: State,
  groupId: string,
  group: ModelGroup,
  optionIds: string[] | undefined
): PerModel => {
  const models = state.composition[groupId] ?? 0;
  if (optionIds === undefined) return { least: 1, most: 1, copies: models, cap: 1 };
  const byChoice = new Map<string, WargearOption[]>();
  group.availableOptions
    .filter((option) => optionIds.includes(option.id))
    .forEach((option) => {
      const key = option.groupId ?? option.id;
      byChoice.set(key, (byChoice.get(key) ?? []).concat(option));
    });
  const total = { least: 0, most: 0, copies: 0, cap: 0 };
  Array.from(byChoice).forEach(([key, options]) => {
    const choice = choiceOf(group, key);
    const counts = options.map((o) => countAt(state.wargear, groupId, o.id));
    const caps = options.map((o) => optionCap(group, o));
    const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0);
    const shared =
      choice === undefined
        ? sum(caps)
        : Math.min(
            sum(caps),
            Math.max(1, largest(choice.max, choice.limitModifiers)) * carriersOf(group, key)
          );
    const held = sum(counts);
    // Everyone else filled to the cap leaves this much for one model.
    total.least += Math.max(
      0,
      held - (models - 1) * shared,
      ...counts.map((count, i) => count - (models - 1) * caps[i])
    );
    total.most += Math.min(shared, sum(counts.map((count, i) => Math.min(count, caps[i]))));
    total.copies += held;
    total.cap += shared;
  });
  return total;
};

/** One item on one statline, as counted here. */
interface Applied {
  effect: ItemEffect;
  /** Copies held. */
  held: number;
  /** Every model certainly holds it (with `add`: the same number of copies). */
  all: boolean;
  /** Copies each model holds; 1 where that isn't known. */
  times: number;
  /** Not all hold it, and a model may hold more than one. */
  each: boolean;
}

/** Copies of an option a new model has: defaults not swapped out, and starting picks. */
const newCopies = (group: ModelGroup, option: WargearOption): number => {
  const choice = choiceOf(group, option.groupId);
  if (choice === undefined) return 0;
  const parent = group.availableOptions.find((o) => o.id === choice.parentOptionId);
  const carriers =
    choice.parentOptionId === undefined ? 1 : parent === undefined ? 0 : newCopies(group, parent);
  const starts = choice.startOptionIds ?? [];
  const swapped = starts.filter((id) => !choice.defaultOptionIds.includes(id)).length;
  const defaults = choice.defaultOptionIds.filter((id) => id === option.id).length;
  return (
    (Math.max(0, defaults - swapped) + starts.filter((id) => id === option.id).length) * carriers
  );
};

/** The bearer items an empty type shows: those of the model "+" would add, held by nobody. */
const firstModelItems = (unit: Unit, type: ModelType): Applied[] => {
  const member = getBaseMember(unit, type);
  return (member.itemEffects ?? []).flatMap((effect) => {
    if (effect.wholeUnit === true) return [];
    const copies =
      effect.optionIds === undefined
        ? 1
        : member.availableOptions
            .filter((option) => effect.optionIds?.includes(option.id))
            .reduce((sum, option) => sum + newCopies(member, option), 0);
    const times = effect.add === undefined ? 1 : copies;
    return copies > 0 ? [{ effect, held: 0, all: true, times, each: false }] : [];
  });
};

/** The items someone of the type holds that only their holders get. */
const bearerItems = (unit: Unit, state: State, type: ModelType): Applied[] => {
  const members = type.members.filter((member) => state.composition[member.id] > 0);
  if (members.length === 0) return firstModelItems(unit, type);
  const own = members.flatMap((member) =>
    (member.itemEffects ?? []).filter((e) => e.wholeUnit !== true)
  );
  const names = Array.from(new Set(own.map((e) => e.name)));
  return names.flatMap((name) => {
    const effect = own.find((e) => e.name === name) as ItemEffect;
    const amounts = members.map((member): PerModel => {
      const entry = member.itemEffects?.find((e) => e.name === name && e.wholeUnit !== true);
      return entry === undefined
        ? { least: 0, most: 0, copies: 0, cap: 0 }
        : perModel(state, member.id, member, entry.optionIds);
    });
    const held = amounts.reduce((sum, a) => sum + a.copies, 0);
    if (held === 0) return [];
    const times = amounts[0].least;
    const all =
      effect.add === undefined
        ? amounts.every((a) => a.least >= 1)
        : times >= 1 && amounts.every((a) => a.least === times && a.most === times);
    const each = !all && amounts.some((a) => a.cap > 1);
    return [{ effect, held, all, times: all && effect.add !== undefined ? times : 1, each }];
  });
};

/** The whole-unit items someone holds, each name once. */
const wholeItems = (unit: Unit, state: State): Applied[] => {
  const found = new Map<string, Applied>();
  const count = (effect: ItemEffect, held: number): void => {
    if (held <= 0) return;
    const before = found.get(effect.name)?.held ?? 0;
    found.set(effect.name, { effect, held: before + held, all: true, times: 1, each: false });
  };
  Object.entries(unit.modelGroups ?? {}).forEach(([groupId, group]) =>
    (group.itemEffects ?? [])
      .filter((e) => e.wholeUnit === true)
      .forEach((e) => count(e, perModel(state, groupId, group, e.optionIds).copies))
  );
  (unit.itemEffects ?? []).forEach((e) =>
    count(
      e,
      e.optionIds === undefined
        ? 1
        : e.optionIds.reduce((sum, id) => sum + (state.gear[id] ?? 0), 0)
    )
  );
  return Array.from(found.values());
};

const rollOf = (value: unknown): number =>
  typeof value === 'string' ? parseInt(value, 10) : Number(value);

/** The items that change a number: every model holds them, with no condition. */
const applying = (items: Applied[]): Applied[] =>
  items.filter((item) => item.all && item.effect.when === undefined);

/** The item whose save replaces the statline's: the best one, if it beats every printed roll. */
const newSave = (stats: UnitStats, items: Applied[]): Applied | undefined => {
  const [best] = applying(items)
    .filter(({ effect }) => effect.against === undefined && effect.set?.invulnerableSave)
    .sort(
      (a, b) => rollOf(a.effect.set?.invulnerableSave) - rollOf(b.effect.set?.invulnerableSave)
    );
  const printed = [stats.invulnerableSave, stats.invulnerableSaveBetter].filter(Boolean);
  const roll = rollOf(best?.effect.set?.invulnerableSave);
  return best !== undefined && printed.every((own) => roll < rollOf(own)) ? best : undefined;
};

const raisedBy = (value: unknown, by: number): number | string =>
  typeof value === 'string' ? `${rollOf(value) + by}+` : rollOf(value) + by;

/** The statline with the items that always apply written into it. */
const expected = (stats: UnitStats, items: Applied[]): Record<string, unknown> => {
  const next: Record<string, unknown> = { ...stats };
  const applied = applying(items);
  applied.forEach(({ effect }) =>
    Object.entries(effect.set ?? {})
      .filter(([stat]) => stat !== 'invulnerableSave')
      .forEach(([stat, value]) => (next[stat] = value))
  );
  applied.forEach(({ effect, times }) =>
    Object.entries(effect.add ?? {}).forEach(([stat, by]) => {
      next[stat] = raisedBy(next[stat], (by as number) * times);
    })
  );
  const save = newSave(stats, items);
  if (save !== undefined) {
    Object.keys(next)
      .filter((key) => key.startsWith('invulnerableSave'))
      .forEach((key) => delete next[key]);
    next.invulnerableSave = save.effect.set?.invulnerableSave;
  }
  return next;
};

/** The characteristics in statline order, with how a note writes each. */
const NOTED: [keyof UnitStats, CharacteristicKind][] = [
  ['movement', 'distance'],
  ['toughness', 'plain'],
  ['save', 'roll'],
  ['invulnerableSave', 'roll'],
  ['wounds', 'plain'],
  ['leadership', 'roll'],
  ['objectiveControl', 'plain'],
];

/** What a note says of one characteristic of an item, on the statline as expected. */
const noteValue = (
  want: Record<string, unknown>,
  item: Applied,
  isNewSave: boolean,
  [stat, kind]: [keyof UnitStats, CharacteristicKind]
): ItemNoteValue[] => {
  const { set, add } = item.effect;
  const replaced = (set as Record<string, number | string> | undefined)?.[stat];
  const by = (add as Record<string, number> | undefined)?.[stat];
  const written = (value: number | string): string => formatCharacteristic(value, kind);
  if (stat === 'invulnerableSave') {
    const covered =
      want.invulnerableSaveAgainst === undefined &&
      want.invulnerableSaveCondition === undefined &&
      rollOf(want.invulnerableSave) <= rollOf(replaced);
    return replaced === undefined || isNewSave || covered
      ? []
      : [{ stat, value: written(replaced) }];
  }
  if (applying([item]).length > 0 || (replaced === undefined && by === undefined)) return [];
  if (item.each && replaced === undefined) {
    return [{ stat, value: `${(by as number) > 0 ? '+' : ''}${by}`, each: true }];
  }
  const from = replaced ?? (want[stat] as number | string);
  const value = written(by === undefined ? from : raisedBy(from, by * item.times));
  return value === written(want[stat] as number | string) ? [] : [{ stat, value }];
};

interface Marks {
  notes: ItemNote[];
  changed: string[];
  changedBy: string[];
}

const byName = (notes: ItemNote[]): ItemNote[] =>
  [...notes].sort((a, b) => a.name.localeCompare(b.name));

/** The notes and marks the statline should have. */
const expectedMarks = (stats: UnitStats, items: Applied[]): Marks => {
  const want = expected(stats, items);
  const save = newSave(stats, items);
  const notes = items.flatMap((item): ItemNote[] => {
    const values = NOTED.flatMap((stat) => noteValue(want, item, item === save, stat));
    if (values.length === 0) return [];
    const { name, wholeUnit, against, when } = item.effect;
    const limited = values.some((v) => v.stat === 'invulnerableSave');
    return [
      {
        name,
        values,
        held: item.held,
        ...(item.all ? { all: true as const } : {}),
        ...(wholeUnit === true ? { wholeUnit } : {}),
        ...(limited && against !== undefined ? { against } : {}),
        ...(when === undefined ? {} : { when }),
      },
    ];
  });
  // The invulnerable save is never marked.
  const changed = NOTED.map(([stat]) => stat).filter(
    (stat) => stat !== 'invulnerableSave' && want[stat] !== (stats as unknown as typeof want)[stat]
  );
  const marking = applying(items).filter(({ effect }) =>
    changed.some((stat) => stat in (effect.set ?? {}) || stat in (effect.add ?? {}))
  );
  const changedBy = Array.from(new Set(marking.map((item) => item.effect.name))).sort();
  return { notes: byName(notes), changed, changedBy };
};

/** Whether two statlines differ in any characteristic, listed one by one. */
const differences = (want: Record<string, unknown>, got: UnitStats): string[] => {
  const read = got as unknown as Record<string, unknown>;
  return Object.keys({ ...want, ...read })
    .filter((key) => want[key] !== read[key])
    .map((key) => `${key} is ${String(read[key])}, not ${String(want[key])}`);
};

/** What is wrong with the drawing of the unit as it stands. */
const faults = (unit: Unit): string[] => {
  const found: string[] = [];
  const before = JSON.stringify(unit);
  const drawing = drawItemEffects(unit);
  if (JSON.stringify(unit) !== before) found.push('the unit was changed');
  const state = stateOf(unit);
  const whole = wholeItems(unit, state);
  const anyWhole = anyWholeHolder(unit, state);
  const judged = new Set<string>();
  const judge = (
    key: string,
    stats: UnitStats,
    now: UnitStats,
    items: Applied[],
    held: boolean
  ): void => {
    if (!held && (now !== stats || drawing.notes[key] !== undefined)) {
      const changed = differences({ ...stats }, now);
      if (changed.length > 0 || drawing.notes[key] !== undefined) {
        found.push(`${key}: changed or noted with no holder`);
      }
    }
    differences(expected(stats, items), now).forEach((what) => found.push(`${key}: ${what}`));
    judged.add(key);
    const want = expectedMarks(stats, items);
    const got: Marks = {
      notes: byName(drawing.notes[key] ?? []),
      changed: drawing.changed[key] ?? [],
      changedBy: [...(drawing.changedBy[key] ?? [])].sort(),
    };
    (['notes', 'changed', 'changedBy'] as const)
      .filter((part) => !isDeepStrictEqual(got[part], want[part]))
      .forEach((part) =>
        found.push(
          `${key}: ${part} ${JSON.stringify(got[part])}, not ${JSON.stringify(want[part])}`
        )
      );
  };
  getModelTypes(unit).forEach((type) => {
    const counted = new Set(
      type.members
        .flatMap((m) => (m.itemEffects ?? []).filter((e) => e.inStatline))
        .map((e) => e.name)
    );
    const bearer = bearerItems(unit, state, type);
    const items = bearer.concat(whole.filter((item) => !counted.has(item.effect.name)));
    const empty = type.members.every((member) => state.composition[member.id] === 0);
    type.members.forEach((member) =>
      judge(
        type.id,
        member.stats,
        drawing.unit.modelGroups?.[member.id].stats as UnitStats,
        items,
        anyWhole || (empty ? bearer.length > 0 : typeHasHolder(unit, state, type))
      )
    );
  });
  unit.extraProfiles?.forEach((profile, i) =>
    judge(
      profile.name,
      profile.stats,
      drawing.unit.extraProfiles?.[i].stats as UnitStats,
      whole,
      anyWhole
    )
  );
  [drawing.notes, drawing.changed, drawing.changedBy]
    .flatMap((record) => Object.keys(record))
    .filter((key) => !judged.has(key))
    .forEach((key) => found.push(`${key}: notes or marks for no statline`));
  return found;
};

type Action = 'add' | 'remove';
type Click = (unit: Unit, action: Action) => Unit;

interface Target {
  click: Click;
  count: (unit: Unit) => number;
  /**
   * Presses the item's "+" until this option holds a copy: where two options give one item, a row
   * fills the first before the second.
   */
  fill?: (unit: Unit) => Unit;
}

/**
 * A click on one option of a model group, by whichever control of the unit screen moves it: the
 * item's row, the option's, or for a pick of one the pick of another of its group.
 */
const modelTarget = (groupId: string, option: WargearOption): Target => {
  const count = (unit: Unit): number => countAt(stateOf(unit).wargear, groupId, option.id);
  const click: Click = (unit, action) => {
    const type = getModelTypes(unit).find((t) => t.members.some((m) => m.id === groupId));
    if (type === undefined) return unit;
    const others = (unit.modelGroups?.[groupId].availableOptions ?? []).filter(
      (o) => o.groupId === option.groupId && o.id !== option.id
    );
    const ways: (() => Unit)[] = [
      () =>
        applyTypeItemChange(unit, type.id, itemKeyOf(option.name ?? option.description), action),
      () => applyTypeWargearChange(unit, type.id, option.id, action),
      ...(action === 'add'
        ? [() => applyTypeWargearChange(unit, type.id, option.id, 'select')]
        : others.flatMap((o) => [
            // A default is taken off by the "+" of what replaces it.
            () => applyTypeItemChange(unit, type.id, itemKeyOf(o.name ?? o.description), 'add'),
            () => applyTypeWargearChange(unit, type.id, o.id, 'add'),
            () => applyTypeWargearChange(unit, type.id, o.id, 'select'),
          ])),
    ];
    for (const way of ways) {
      const next = way();
      if (action === 'add' ? count(next) > count(unit) : count(next) < count(unit)) return next;
    }
    return unit;
  };
  const fill = (unit: Unit): Unit => {
    const type = getModelTypes(unit).find((t) => t.members.some((m) => m.id === groupId));
    let now = unit;
    for (let i = 0; i < 40 && type !== undefined && count(now) === 0; i += 1) {
      const key = itemKeyOf(option.name ?? option.description);
      const next = applyTypeItemChange(now, type.id, key, 'add');
      if (next === now) break;
      now = next;
    }
    return now;
  };
  return { click, count, fill };
};

const gearTarget = (id: string): Target => ({
  click: (unit, action) => {
    const next = applyUnitGearChange(unit, id, action);
    return next !== unit || action === 'remove' ? next : applyUnitGearChange(unit, id, 'select');
  },
  count: (unit) => stateOf(unit).gear[id] ?? 0,
});

/** Clicks while each click moves the option's count the way asked. */
const clickTo = (unit: Unit, target: Target, action: Action, steps = 40): Unit => {
  let now = unit;
  for (let i = 0; i < steps; i += 1) {
    const next = target.click(now, action);
    const moved = target.count(next) - target.count(now);
    if (action === 'add' ? moved <= 0 : moved >= 0) return now;
    now = next;
  }
  return now;
};

/** Every option that gives an item, with a key to count it by. */
const targets = (unit: Unit): (Target & { key: string; groupId: string })[] => [
  ...Object.entries(unit.modelGroups ?? {}).flatMap(([groupId, group]) => {
    const ids = new Set((group.itemEffects ?? []).flatMap((e) => e.optionIds ?? []));
    return group.availableOptions
      .filter((option) => ids.has(option.id))
      .map((option) => ({
        ...modelTarget(groupId, option),
        key: `${groupId}/${option.id}`,
        groupId,
      }));
  }),
  ...Array.from(new Set((unit.itemEffects ?? []).flatMap((e) => e.optionIds ?? []))).map((id) => ({
    ...gearTarget(id),
    key: id,
    groupId: '',
  })),
];

/** The group's other picks taken off, to make room where a limit is shared. */
const freed = (unit: Unit, groupId: string, keep: Target): Unit =>
  (unit.modelGroups?.[groupId]?.availableOptions ?? []).reduce((now, option) => {
    const other = modelTarget(groupId, option);
    const next = clickTo(now, other, 'remove');
    return keep.count(next) < keep.count(now) ? now : next;
  }, unit);

/** The unit clicked back to the start's counts, as far as the buttons go. */
const restored = (unit: Unit, start: Unit): Unit => {
  const all = [
    ...Object.entries(start.modelGroups ?? {}).flatMap(([groupId, group]) =>
      group.availableOptions.map((option) => modelTarget(groupId, option))
    ),
    ...(start.unitWargearOptions ?? []).map((option) => gearTarget(option.id)),
  ];
  let now = unit;
  for (let round = 0; round < 3; round += 1) {
    for (const action of ['remove', 'add'] as const) {
      for (const target of all) {
        const want = target.count(start);
        const have = target.count(now);
        if (action === 'remove' ? have > want : have < want) {
          now = clickTo(now, target, action, Math.abs(have - want));
        }
      }
    }
    if (JSON.stringify(stateOf(now)) === JSON.stringify(stateOf(start))) return now;
  }
  return now;
};

/** What the drawing shows: the statlines, notes and marks, not how the picks are stored. */
const drawn = (unit: Unit): string => {
  const { unit: made, notes, changed, changedBy } = drawItemEffects(unit);
  const stats = [
    ...Object.values(made.modelGroups ?? {}).map((group) => group.stats),
    ...(made.extraProfiles ?? []).map((profile) => profile.stats),
  ];
  return JSON.stringify([stats, notes, changed, changedBy]);
};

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
  /** Options that give an item, and those no click gets a copy of. */
  options: number;
  neverHeld: string[];
  /** Options after whose clicks the start could not be clicked back. */
  notRestored: string[];
}

/** As a new unit is, and with models in every group that can be given an item. */
const starts = (datasheet: Unit): Unit[] => {
  const added = createArmyUnit(datasheet);
  const composition = { ...normalizeModelGroupComposition(added, added.composition) };
  Object.entries(datasheet.modelGroups ?? {}).forEach(([groupId, group]) => {
    if (!group.itemEffects?.some((e) => e.optionIds !== undefined)) return;
    composition[groupId] = Math.max(composition[groupId], Math.min(2, group.maxQuantity));
  });
  const manned = { ...added, composition };
  return JSON.stringify(stateOf(manned)) === JSON.stringify(stateOf(added))
    ? [added]
    : [added, manned];
};

const sweep = (datasheet: Unit): SweepResult => {
  const result: SweepResult = {
    faults: danglingEntries(datasheet),
    states: 0,
    options: 0,
    neverHeld: [],
    notRestored: [],
  };
  const judge = (unit: Unit): void => {
    result.states += 1;
    result.faults.push(...faults(unit));
  };
  const held = new Set<string>();
  const seen = new Set<string>();
  starts(datasheet).forEach((start) => {
    const startDrawing = drawn(start);
    judge(start);
    targets(start).forEach((target) => {
      seen.add(target.key);
      const none = clickTo(start, target, 'remove');
      let one = clickTo(none, target, 'add', 1);
      if (target.count(one) === 0) {
        one = clickTo(freed(none, target.groupId, target), target, 'add', 1);
      }
      if (target.count(one) === 0) one = target.fill?.(none) ?? one;
      // Every count from one to the most: a number can be wrong only in between.
      let most = one;
      [none, one].forEach(judge);
      for (let next = clickTo(most, target, 'add', 1); next !== most; ) {
        judge(next);
        most = next;
        next = clickTo(most, target, 'add', 1);
      }
      if (target.count(most) > 0) held.add(target.key);
      const back = restored(most, start);
      judge(back);
      if (JSON.stringify(stateOf(back)) !== JSON.stringify(stateOf(start))) {
        result.notRestored.push(target.key);
      } else if (drawn(back) !== startDrawing) {
        result.faults.push('undoing did not restore the drawing');
      }
    });
    if (drawn(start) !== startDrawing) result.faults.push('the start changed');
  });
  result.options = seen.size;
  result.neverHeld = Array.from(seen).filter((key) => !held.has(key));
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
      // A type with no models, whose item its first model would carry.
      itemGroup('spare', [0, 1], [], {
        itemEffects: [{ name: 'Drone', add: { wounds: 1 } }],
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

  it('clicks every option to none and each count up to the most, and finds nothing wrong', () => {
    const result = sweep(sheet);

    expect(result.faults).toEqual([]);
    // The start; per option none and restored; 1 to 6 drones, and the one copy of the other three.
    expect(result.states).toBe(1 + 4 * 2 + 6 + 3);
    expect(result).toMatchObject({ options: 4, neverHeld: [], notRestored: [] });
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

/** Every unit with item effects, by faction file, with the items (public names). */
const PINNED: Record<string, string[]> = {
  'adepta-sororitas': ['mortifiers: Anchorite Sarcophagus'],
  'adeptus-custodes': [
    'allarus-custodians: Vexilla',
    'custodian-guard: Praesidium Shield + Vexilla',
    'custodian-wardens: Vexilla',
    'shield-captain: Praesidium Shield',
  ],
  aeldari: [
    'corsair-voidreavers: Mistshield',
    'corsair-voidscarred: Mistshield',
    'dire-avengers: Shimmershield',
    'shining-spears: Shimmershield',
    'skathach-wraithknight-legends: Scattershield',
    'storm-guardians: Serpent Shield',
    'wraithblades: Forceshield',
    'wraithknight-with-ghostglaive: Scattershield',
    'wraithknight: Scattershield',
  ],
  'agents-of-the-imperium': [
    'aquila-kill-team: Astartes shield',
    'deathwatch-kill-team: Astartes shield',
    'deathwatch-terminator-squad-legends: Storm shield',
    "grey-knights-terminator-squad: Ancient's Banner",
    'imperial-navy-breachers: Endurant shield',
    'proteus-kill-team-legends: Astartes shield + Storm shield',
    'sanctifiers: Simulacrum Imperialis',
    'sisters-of-battle-squad: Simulacrum Imperialis',
    'veteran-bike-squad-legends: Astartes Shield',
  ],
  'astra-militarum': [
    'bullgryn-squad: Brute Shield + Slabshield',
    'cadian-command-squad: Regimental Standard',
    'catachan-command-squad: Regimental Standard',
    'hells-last-legends: Regimental Banner',
    'krieg-command-squad: Regimental Standard',
    'militarum-tempestus-command-squad: Regimental Standard',
    'ogryn-bodyguard: Brute Shield + Slabshield',
  ],
  'black-templars': ['impulsor: Shield Dome'],
  'blood-angels': ['sanguinary-guard: Sanguinary Banner'],
  'chaos-daemons': [
    'bloodcrushers: Daemonic Icon',
    'bloodletters: Daemonic Icon',
    'daemonettes: Daemonic Icon',
    'keeper-of-secrets: Shining aegis',
    'pink-horrors: Daemonic Icon',
    'plague-drones: Daemonic Icon',
    'plaguebearers: Daemonic Icon',
    'pox-riders-legends: Daemonic Icon',
    'seekers: Daemonic Icon',
  ],
  'dark-angels': ['azrael: The Lion Helm', 'deathwing-strikemaster-legends: Storm Shield'],
  'death-guard': ['plague-drones: Daemonic Icon', 'plaguebearers: Daemonic Icon'],
  deathwatch: [
    'deathwatch-terminator-squad: Storm Shield',
    'deathwatch-veterans: Astartes shield',
    'decimus-kill-team: Astartes shield',
  ],
  drukhari: [
    'corsair-voidreavers: Mistshield',
    'corsair-voidscarred: Mistshield',
    'hand-of-the-archon: Kabalite icon',
    'kabalite-warriors: Kabalite Icon',
  ],
  'emperor-s-children': [
    'daemonettes: Daemonic Icon',
    'keeper-of-secrets: Shining aegis',
    'seekers: Daemonic Icon',
  ],
  'genestealer-cults': [
    'cadian-command-squad: Regimental Standard',
    'catachan-command-squad: Regimental Standard',
    'hells-last-legends: Regimental Banner',
    'krieg-command-squad: Regimental Standard',
  ],
  'grey-knights': [
    "brotherhood-terminator-squad: Ancient's Banner",
    "paladin-squad: Ancient's Banner",
  ],
  'leagues-of-votann': [
    'einhyr-champion: Weavefield crest',
    'einhyr-hearthguard: Weavefield crest',
    'hearthkyn-warriors: Weavefield crest',
    'k-hl: Rampart crest',
    'thar-the-destined: Rampart crest',
  ],
  necrons: ['lychguard: Dispersion Shield', 'tomb-blades: Shieldvanes'],
  orks: [
    'battlewagon: ’Ard Case',
    'big-mek-in-mega-armour: Kustom Force Field',
    'big-mek-on-warbike-legends: Kustom Force Field',
    'wazbom-blastajet: Blastajet Force Field',
  ],
  'space-marines': [
    'ancient-in-terminator-armor: Terminator Storm Shield',
    'assault-squad-legends: Astartes Shield',
    'assault-squad-with-jump-packs-legends: Astartes Shield',
    'captain-on-bike-legends: Relic Shield',
    'captain-with-jump-pack: Relic Shield',
    'captain: Relic Shield',
    'chaplain-in-terminator-armour: Relic Shield',
    'command-squad-legends: Astartes Shield',
    'company-veterans-on-bikes-legends: Storm Shield',
    'impulsor: Shield Dome',
    'lieutenant: Storm Shield',
    'terminator-assault-squad: Storm Shield',
    'vanguard-veteran-squad-legends: Storm Shield',
    'vanguard-veteran-squad-with-jump-packs: Storm Shield',
  ],
  'space-wolves': [
    'thunderwolf-cavalry: Storm Shield',
    'venerable-dreadnought: Blizzard shield',
    'wolf-guard-battle-leader-in-terminator-armour-legends: Relic shield',
    'wolf-guard-battle-leader-on-thunderwolf-legends: Storm Shield',
    'wolf-guard-battle-leader: Storm Shield',
    'wolf-guard-headtakers-2: Storm Shield',
    'wolf-guard-headtakers: Storm Shield',
    'wolf-guard-legends: Storm Shield',
    'wolf-guard-pack-leader-in-terminator-armour-legends: Storm Shield',
    'wolf-guard-pack-leader-legends: Storm Shield',
    'wolf-guard-pack-leader-with-jump-pack-legends: Storm Shield',
    'wolf-guard-terminators: Storm Shield',
    'wolf-lord-on-thunderwolf-legends: Relic shield',
    'wulfen-dreadnought: Blizzard shield',
  ],
  't-au-empire': [
    'breacher-team: Shield Drone',
    'broadside-battlesuits: Shield Drone',
    'cadre-fireblade: Shield Drone',
    'commander-in-coldstar-battlesuit: Shield Drone + Shield Generator',
    'commander-in-crisis-battlesuit-legends: Shield Drone + Shield Generator',
    'commander-in-enforcer-battlesuit: Shield Drone + Shield Generator',
    'crisis-battlesuits-legends: Shield Drone + Shield Generator',
    'crisis-fireknife-battlesuits: Shield Drone',
    'crisis-starscythe-battlesuits: Shield Drone',
    'crisis-sunforge-battlesuits: Shield Drone',
    'ethereal: Hover Drone + Shield Drone',
    'pathfinder-team: Shield Drone',
    'strike-team: Shield Drone',
    'tidewall-shieldline: Tidewall Defence Platform',
    'xv9-hazard-battlesuits-legends: Shield Drone + Shield Generator',
  ],
  'thousand-sons': ['pink-horrors: Daemonic Icon', 'tzaangors: Herd banner'],
  ultramarines: ['wardens-of-ultramar: Refractor Field + Storm Shield'],
  'world-eaters': ['bloodcrushers: Daemonic Icon', 'bloodletters: Daemonic Icon'],
};

/** The groups that hold an item no option or name alone would show, or that a statline counts. */
const PINNED_HOLDERS: [string, string, string, string[]][] = [
  [
    'agents-of-the-imperium',
    'imperial-navy-breachers',
    'Endurant shield',
    ['navis-armsman-w-heavy-shotgun'],
  ],
  ['ultramarines', 'wardens-of-ultramar', 'Storm Shield', ['veteran-sergeant-metaurus']],
  ['ultramarines', 'wardens-of-ultramar', 'Refractor Field', ['gaius-silva']],
  ['aeldari', 'storm-guardians', 'Serpent Shield', ['serpents-scale-platform']],
  ['dark-angels', 'azrael', 'The Lion Helm', ['azrael']],
  [
    'space-marines',
    'command-squad-legends',
    'Astartes Shield',
    ['company-champion', 'company-veterans'],
  ],
  ['astra-militarum', 'hells-last-legends', 'Regimental Banner', ['lesks-hero-4']],
  ['genestealer-cults', 'hells-last-legends', 'Regimental Banner', ['lesks-hero-4']],
  ['space-marines', 'terminator-assault-squad', 'Storm Shield', ['assault-terminator-sergeant']],
  ['space-wolves', 'wolf-guard-terminators', 'Storm Shield', ['wolf-guard-terminator-pack-leader']],
  [
    'adeptus-custodes',
    'custodian-guard',
    'Praesidium Shield',
    ['custodian-guard-sentinel-blade-praesidium-shield'],
  ],
];

const realUnit = (file: string, id: string): Unit => findRealUnit(loadRealFactionSync(file), id);

const entryOf = (unit: Unit, groupId: string, name: string): ItemEffect => {
  const list = groupId === '' ? unit.itemEffects : unit.modelGroups?.[groupId].itemEffects;
  const found = list?.find((e) => e.name === name);
  if (found === undefined) throw new Error(`no ${name} on ${groupId}`);
  return found;
};

/** One click per step on an option of a model group, as the screen does it. */
const click = (
  unit: Unit,
  groupId: string,
  optionId: string,
  action: 'add' | 'remove',
  steps = 1
): Unit => {
  const option = unit.modelGroups?.[groupId].availableOptions.find((o) => o.id === optionId);
  if (option === undefined) throw new Error(`no option ${optionId}`);
  const next = clickTo(unit, modelTarget(groupId, option), action, steps);
  if (next === unit) throw new Error(`${optionId} did not move`);
  return next;
};

/** The first option the entry names, on the group that has it. */
const firstOption = (unit: Unit, groupId: string, name: string): string =>
  entryOf(unit, groupId, name).optionIds?.[0] as string;

const drawnStats = (unit: Unit, groupId: string): UnitStats =>
  drawItemEffects(unit).unit.modelGroups?.[groupId].stats as UnitStats;
const printed = (unit: Unit, groupId: string): UnitStats =>
  unit.modelGroups?.[groupId].stats as UnitStats;
const noteCount = (unit: Unit, groupId: string): number[] =>
  (drawItemEffects(unit).notes[unit.modelGroups?.[groupId].typeId ?? groupId] ?? []).map(
    (note) => note.held
  );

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

  it('has exactly the pinned units and items', () => {
    const found: Record<string, string[]> = {};
    fs.readdirSync(REAL_DATA_DIR).forEach((file) => {
      const slug = file.replace(/\.json$/, '');
      loadRealFactionSync(slug)
        .filter(hasItemEffects)
        .forEach((unit) => {
          const names = Array.from(new Set(effectsOf(unit).map((e) => e.name))).sort();
          (found[slug] ??= []).push(`${unit.id}: ${names.join(' + ')}`);
        });
    });
    Object.values(found).forEach((list) => list.sort());

    expect(found).toEqual(PINNED);
  });

  it('has the pinned holder groups', () => {
    PINNED_HOLDERS.forEach(([file, id, name, groups]) => {
      const holders = Object.entries(realUnit(file, id).modelGroups ?? {})
        .filter(([, group]) => group.itemEffects?.some((e) => e.name === name))
        .map(([groupId]) => groupId);

      expect([id, name, holders]).toEqual([id, name, groups]);
    });
  });

  it('holds for every unit with them, through its clicks', () => {
    let options = 0;
    const neverHeld: string[] = [];
    const notRestored: string[] = [];
    const wrong = units()
      .filter(hasItemEffects)
      .flatMap((unit) => {
        const result = sweep(unit);
        options += result.options;
        neverHeld.push(...result.neverHeld.map((key) => `${unit.id}: ${key}`));
        notRestored.push(...result.notRestored.map((key) => `${unit.id}: ${key}`));
        return result.faults.map((f) => `${unit.faction}: ${unit.id}: ${f}`);
      });

    expect(wrong).toEqual([]);
    expect(options).toBeGreaterThan(0);
    expect({ neverHeld, notRestored }).toEqual({ neverHeld: [], notRestored: [] });
  }, 120_000);
});

/** Squads named by the two designs: numbers are compared with the datasheet's and the entry's. */
describe.skipIf(!HAS_REAL_DATA)('the pinned squads', () => {
  it("Bullgryns have the shield's Wounds by default, until one gives it up", () => {
    const squad = createArmyUnit(realUnit('astra-militarum', 'bullgryn-squad'));
    const shield = entryOf(squad, 'bullgryn', 'Slabshield');

    for (const id of ['bullgryn', 'bullgryn-bone-ead']) {
      expect(drawnStats(squad, id).wounds).toBe(shield.set?.wounds);
      expect(drawnStats(squad, id).wounds).toBeGreaterThan(printed(squad, id).wounds as number);
    }
    const fewer = click(squad, 'bullgryn', shield.optionIds?.[0] as string, 'remove');
    expect(drawnStats(fewer, 'bullgryn').wounds).toBe(printed(fewer, 'bullgryn').wounds);
    expect(noteCount(fewer, 'bullgryn')).toContain((fewer.composition?.bullgryn as number) - 1);
  });

  it("a Wolf Guard Battle Leader starts with the shield's Wounds, marked", () => {
    const leader = createArmyUnit(realUnit('space-wolves', 'wolf-guard-battle-leader'));
    const id = 'wolf-guard-battle-leader';
    const drawing = drawItemEffects(leader);

    expect(drawnStats(leader, id).wounds).toBe(entryOf(leader, id, 'Storm Shield').set?.wounds);
    expect(Object.values(drawing.changed)).toEqual([['wounds']]);
    expect(Object.values(drawing.changedBy)).toEqual([['Storm Shield']]);
  });

  it('Assault Terminators: the fixed shield type stays, the sergeant is raised', () => {
    const datasheet = realUnit('space-marines', 'terminator-assault-squad');
    const fixed = 'assault-terminator-w-thunder-hammer-storm-shield';
    const made = createArmyUnit(datasheet);
    const squad = { ...made, composition: { ...made.composition, [fixed]: 2 } };
    const sergeant = 'assault-terminator-sergeant';
    const wounds = entryOf(squad, sergeant, 'Storm Shield').set?.wounds;

    expect(drawnStats(squad, fixed)).toEqual(printed(squad, fixed));
    expect(printed(squad, fixed).wounds).toBe(wounds);
    expect(drawnStats(squad, sergeant).wounds).toBe(wounds);
    expect(printed(squad, sergeant).wounds).toBeLessThan(wounds as number);
  });

  it('Custodian Guard with and without a vexilla (shielded W4/OC3 and shieldless W3/OC3)', () => {
    const spear = 'custodian-guard-guardian-spear';
    const shield = 'custodian-guard-sentinel-blade-praesidium-shield';
    const shieldedVexilla = 'custodian-guard-vexilla-praesidium-shield-misericordia';
    const shieldlessVexilla = 'custodian-guard-vexilla-misericordia';
    const made = createArmyUnit(realUnit('adeptus-custodes', 'custodian-guard'));

    expect(Object.keys(made.modelGroups ?? {})).toContain(shieldedVexilla);
    expect(Object.keys(made.modelGroups ?? {})).toContain(shieldlessVexilla);
    expect(printed(made, shieldedVexilla).wounds).toBe(4);
    expect(printed(made, shieldedVexilla).objectiveControl).toBe(3);
    expect(printed(made, shieldlessVexilla).wounds).toBe(3);
    expect(printed(made, shieldlessVexilla).objectiveControl).toBe(3);
    expect(made.sharedLimits).toContainEqual({
      id: 'vexilla',
      name: 'Custodian Guard (Vexilla, Praesidium Shield & Misericordia) and 1 more',
      count: [{ kind: 'models', modelGroupIds: [shieldedVexilla, shieldlessVexilla] }],
      max: 1,
    });

    const banner = entryOf(made, shieldedVexilla, 'Vexilla').add?.objectiveControl as number;
    const plate = entryOf(made, shield, 'Praesidium Shield').add?.wounds as number;

    for (const [withShield, withoutShield] of [
      [0, 0],
      [1, 0],
      [0, 1],
    ] as const) {
      const hasVexilla = withShield + withoutShield;
      const unit: Unit = {
        ...made,
        composition: {
          [spear]: 2,
          [shield]: 2,
          [shieldedVexilla]: withShield,
          [shieldlessVexilla]: withoutShield,
        },
      };
      for (const id of [spear, shield]) {
        expect(drawnStats(unit, id).objectiveControl).toBe(
          (printed(unit, id).objectiveControl as number) + hasVexilla * banner
        );
      }
      expect(drawnStats(unit, shield).wounds).toBe(
        (printed(unit, shield).wounds as number) + plate
      );
      expect(drawnStats(unit, spear).wounds).toBe(printed(unit, spear).wounds);
      expect(drawnStats(unit, shieldedVexilla)).toEqual(printed(unit, shieldedVexilla));
      expect(drawnStats(unit, shieldlessVexilla)).toEqual(printed(unit, shieldlessVexilla));
    }
  });

  it('a command squad with its standard, and after giving it up', () => {
    const squad = createArmyUnit(realUnit('astra-militarum', 'cadian-command-squad'));
    const bearer = 'cadian-veteran-guardsman-w-regimental-standard';
    const banner = entryOf(squad, bearer, 'Regimental Standard');
    const groups = Object.keys(squad.modelGroups ?? {});
    const without = click(squad, bearer, banner.optionIds?.[0] as string, 'remove');

    for (const id of groups) {
      expect(drawnStats(squad, id).objectiveControl).toBe(
        (printed(squad, id).objectiveControl as number) + (banner.add?.objectiveControl as number)
      );
      expect(drawnStats(without, id).objectiveControl).toBe(printed(without, id).objectiveControl);
    }
  });

  it('Daemonettes with and without the icon', () => {
    const squad = createArmyUnit(realUnit('chaos-daemons', 'daemonettes'));
    const icon = entryOf(squad, '', 'Daemonic Icon');
    const carried = applyUnitGearChange(squad, icon.optionIds?.[0] as string, 'add');
    const groups = Object.keys(squad.modelGroups ?? {});

    expect(carried).not.toBe(squad);
    for (const id of groups) {
      expect(drawnStats(squad, id).leadership).toBe(printed(squad, id).leadership);
      expect(drawnStats(carried, id).leadership).toBe(icon.set?.leadership);
      expect(drawnStats(carried, id).leadership).not.toBe(printed(carried, id).leadership);
    }
  });

  it('Lychguard: no shields, some, all', () => {
    const datasheet = createArmyUnit(realUnit('necrons', 'lychguard'));
    const shield = firstOption(datasheet, 'lychguard', 'Dispersion Shield');
    const roll = entryOf(datasheet, 'lychguard', 'Dispersion Shield').set?.invulnerableSave;
    const some = click(datasheet, 'lychguard', shield, 'add');
    const all = click(some, 'lychguard', shield, 'add', 40);

    expect(drawItemEffects(datasheet).unit).toBe(datasheet);
    expect(noteCount(datasheet, 'lychguard')).toEqual([]);
    expect(drawnStats(some, 'lychguard').invulnerableSave).toBeUndefined();
    expect(noteCount(some, 'lychguard')).toHaveLength(1);
    expect(drawnStats(all, 'lychguard').invulnerableSave).toBe(roll);
    expect(noteCount(all, 'lychguard')).toEqual([]);
  });

  it.each<[string, string, string, string]>([
    ['aeldari', 'dire-avengers', 'dire-avenger-exarch', 'Shimmershield'],
    ['space-marines', 'lieutenant', 'lieutenant', 'Storm Shield'],
    ['agents-of-the-imperium', 'proteus-kill-team-legends', 'kill-team-veteran', 'Astartes shield'],
  ])('%s %s: the save shows once every %s takes %s', (file, id, groupId, name) => {
    const squad = createArmyUnit(realUnit(file, id));
    const roll = entryOf(squad, groupId, name).set?.invulnerableSave as string;
    const taken = click(squad, groupId, firstOption(squad, groupId, name), 'add', 40);

    expect(drawnStats(squad, groupId)).toEqual(printed(squad, groupId));
    expect(drawnStats(taken, groupId).invulnerableSave).toBe(roll);
    expect(noteCount(taken, groupId)).toEqual([]);
    const own = printed(taken, groupId).invulnerableSave;
    if (own !== undefined) expect(parseInt(roll, 10)).toBeLessThan(parseInt(String(own), 10));
  });

  it('a Command Squad [Legends] champion has the save from the start, veterans once taken', () => {
    const made = createArmyUnit(realUnit('space-marines', 'command-squad-legends'));
    const squad = { ...made, composition: { ...made.composition, 'company-veterans': 2 } };
    const roll = entryOf(squad, 'company-champion', 'Astartes Shield').set?.invulnerableSave;
    const option = firstOption(squad, 'company-veterans', 'Astartes Shield');
    const one = click(squad, 'company-veterans', option, 'add');

    expect(drawnStats(squad, 'company-champion').invulnerableSave).toBe(roll);
    expect(noteCount(squad, 'company-veterans')).toEqual([]);
    expect(drawnStats(one, 'company-veterans').invulnerableSave).toBeUndefined();
    expect(noteCount(one, 'company-veterans')).toEqual([1]);
  });

  it('a Big Mek on Warbike keeps the statline, with a note while leading', () => {
    const id = 'big-mek-on-warbike-legends';
    const mek = createArmyUnit(realUnit('orks', id));
    const taken = click(mek, id, firstOption(mek, id, 'Kustom Force Field'), 'add');

    expect(noteCount(mek, id)).toEqual([]);
    expect(drawnStats(taken, id)).toEqual(printed(taken, id));
    expect(Object.values(drawItemEffects(taken).notes).flat()).toMatchObject([
      { name: 'Kustom Force Field', against: 'ranged', when: 'leading' },
    ]);
  });

  it('Einhyr Hearthguard: the crest gives the whole unit its save', () => {
    const squad = createArmyUnit(realUnit('leagues-of-votann', 'einhyr-hearthguard'));
    const crest = entryOf(squad, 'hesyr', 'Weavefield crest');
    const groups = Object.keys(squad.modelGroups ?? {});

    expect(crest.wholeUnit).toBe(true);
    for (const id of groups) {
      expect(drawnStats(squad, id).invulnerableSave).toBe(crest.set?.invulnerableSave);
    }
  });

  it("a Wraithknight has the shield's save until it gives the shield up", () => {
    const knight = createArmyUnit(realUnit('aeldari', 'wraithknight'));
    const shield = firstOption(knight, 'wraithknight', 'Scattershield');
    const others = knight.modelGroups?.wraithknight.availableOptions.filter(
      (o) => o.id !== shield && o.groupId === 'left-arm'
    );
    const without = applyTypeWargearChange(
      knight,
      knight.modelGroups?.wraithknight.typeId as string,
      others?.[0].id as string,
      'select'
    );

    expect(drawnStats(knight, 'wraithknight').invulnerableSave).toBe(
      entryOf(knight, 'wraithknight', 'Scattershield').set?.invulnerableSave
    );
    expect(without).not.toBe(knight);
    expect(drawItemEffects(without).unit).toBe(without);
  });
});
