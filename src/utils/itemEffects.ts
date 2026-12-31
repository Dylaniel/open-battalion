/**
 * What the items a unit holds change on its statlines (tasks 21.98 and 21.35; designs
 * `tasks/taskImplDesign/21.35-items-change-numbers.md` and `21.98-item-saves.md`). The data says
 * what each item does (`ModelGroup.itemEffects`, `Unit.itemEffects`); the statline `stats` do not
 * count it. Pure, no React; nothing here mutates its input.
 *
 * **The drawn unit is for drawing only and never goes into army state:** its statlines already
 * count the items, so drawing it again would add them twice.
 *
 * - A statline is a model type. Holdings come from the composition and the carried items,
 *   defaults included (`effectiveWargear`, `effectiveUnitWargear`); nothing is stored.
 * - A number changes only when every model of the statline certainly holds the same amount. The
 *   app keeps counts per model group, not per model, so where that is not certain the item gets a
 *   note under the statline and the number stays. A condition (`when`, `against`) never changes a
 *   number.
 * - A whole-unit item changes every statline, extra ones included, while any holder is there.
 * - A type with no models shows what its first model would have: the bearer items it always
 *   carries or starts with. It gives nothing to another statline, and a view with no statline
 *   leaves it out (`heldOnly`).
 * - `set` comes before `add`. Of invulnerable saves the best counts, and it replaces the
 *   statline's only when it is better than every roll there.
 */
import type { ModelGroup, Unit, UnitStats, WargearOption } from '../types/army';
import type { ItemDrawing, ItemEffect, ItemNote, ItemNoteValue } from '../types/itemEffect';
import { formatCharacteristic, type CharacteristicKind } from './characteristics';
import { againstPhrase, saveRuleName } from './invulnerableSave';
import { getBaseMember, getModelTypes, type ModelType } from './modelTypes';
import { effectiveUnitWargear } from './unitGear';
import { getStartingComposition, normalizeModelGroupComposition } from './unitUtils';
import { effectiveGroupBounds, effectiveOptionLimits, type LimitContext } from './wargearLimits';
import { countAt, effectiveWargear, shiftStartPicks, startingWargear } from './wargearSelection';

type Stat = keyof UnitStats;

/** The characteristics in statline order, with how each is shown. */
const ORDER: [Stat, CharacteristicKind][] = [
  ['movement', 'distance'],
  ['toughness', 'plain'],
  ['save', 'roll'],
  ['invulnerableSave', 'roll'],
  ['wounds', 'plain'],
  ['leadership', 'roll'],
  ['objectiveControl', 'plain'],
];

const SET_KEYS = ['movement', 'save', 'wounds', 'leadership'] as const;
const ADD_KEYS = ['toughness', 'wounds', 'objectiveControl', 'leadership'] as const;
const SAVE_KEYS: Stat[] = [
  'invulnerableSave',
  'invulnerableSaveAgainst',
  'invulnerableSaveBetter',
  'invulnerableSaveBetterAgainst',
  'invulnerableSaveSee',
  'invulnerableSaveCondition',
];

const WHEN_PHRASES: Record<NonNullable<ItemEffect['when']>, string> = {
  leading: 'while leading',
  objective: 'while in range of an objective you control',
};

/** What one model group holds of one item. */
interface Holding {
  models: number;
  /** Copies held. */
  copies: number;
  /** Models that certainly hold at least one. */
  sure: number;
  /** The most copies one model can hold. */
  cap: number;
}

/** One item on one statline. */
interface Held {
  effect: ItemEffect;
  /** Every model holds it (with `add`: the same number of copies). */
  all: boolean;
  /** Copies each model holds, for `add`; 1 where the amount is not known. */
  times: number;
  held: number;
  /** A model may hold more than one and it is not known which: `add` is told per copy. */
  each: boolean;
}

interface UnitState {
  unit: Unit;
  composition: Record<string, number>;
  ctx: LimitContext;
  unitGear: Record<string, number>;
}

/** Everything that tells two entries of one item apart; where it is held does not. */
const effectKey = (e: ItemEffect): string =>
  JSON.stringify([e.name, e.set, e.add, e.wholeUnit, e.against, e.when]);

/** The larger of a data cap and what the rules make of it now; `null` is no cap. */
const largestCap = (base: number | null | undefined, now: number | null | undefined): number =>
  base === null || now === null ? Infinity : Math.max(base ?? 0, now ?? 0);

/** The most copies of a choice group's options, and of one of them, a model can hold. */
interface ChoiceCaps {
  /** `undefined` for an option with no choice group, which has no cap but its own. */
  group: number | undefined;
  option: (option: WargearOption) => number;
}

/**
 * The caps of one choice group per model. A cap the data no longer offers (0) still counts what is
 * held: the group's, never below 1. A group nested under an option a model can take twice
 * (`parentOptionId`) has its caps once per copy of that option.
 */
const capsOf = (
  state: UnitState,
  groupId: string,
  group: ModelGroup,
  choiceId: string | undefined,
  seen: ReadonlySet<string> = new Set()
): ChoiceCaps => {
  const { unit, ctx } = state;
  const choice = group.wargearGroups?.find((g) => g.id === choiceId);
  const bounds =
    choice === undefined ? undefined : effectiveGroupBounds(unit, groupId, choice.id, ctx);
  const base =
    choice === undefined
      ? undefined
      : Math.max(1, largestCap(choice.max, bounds === undefined ? 0 : bounds.max));
  const parent = group.availableOptions.find((o) => o.id === choice?.parentOptionId);
  const carriers =
    parent === undefined || seen.has(parent.id)
      ? 1
      : capsOf(
          state,
          groupId,
          group,
          parent.groupId,
          new Set(Array.from(seen).concat(parent.id))
        ).option(parent);
  return {
    group: base === undefined ? undefined : base * carriers,
    option: (option) => {
      const own = Math.max(
        option.max ?? 0,
        effectiveOptionLimits(unit, groupId, option.id, ctx)?.max ?? 0
      );
      return (own > 0 ? own : (base ?? 1)) * carriers;
    },
  };
};

/**
 * The most copies of one choice group's listed options a model can hold, and the models that
 * certainly hold one.
 */
const choiceHolding = (
  state: UnitState,
  groupId: string,
  group: ModelGroup,
  options: WargearOption[]
): { copies: number; sure: number; cap: number } => {
  const caps = capsOf(state, groupId, group, options[0].groupId);
  let copies = 0;
  let sure = 0;
  let ownCaps = 0;
  options.forEach((option) => {
    const cap = caps.option(option);
    const count = countAt(state.ctx.wargear, groupId, option.id);
    copies += count;
    ownCaps += cap;
    if (count > 0) sure = Math.max(sure, 1, Math.ceil(count / cap));
  });
  const cap = Math.min(caps.group ?? Infinity, ownCaps);
  if (copies > 0) sure = Math.max(sure, 1, Math.ceil(copies / cap));
  return { copies, sure, cap };
};

const holdingOf = (state: UnitState, groupId: string, effect: ItemEffect): Holding => {
  const group = (state.unit.modelGroups as Record<string, ModelGroup>)[groupId];
  const models = state.composition[groupId] ?? 0;
  if (effect.optionIds === undefined) return { models, copies: models, sure: models, cap: 1 };
  const byChoice = new Map<string, WargearOption[]>();
  group.availableOptions
    .filter((option) => effect.optionIds?.includes(option.id))
    .forEach((option) => {
      const key = option.groupId ?? option.id;
      byChoice.set(key, [...(byChoice.get(key) ?? []), option]);
    });
  const holding: Holding = { models, copies: 0, sure: 0, cap: 0 };
  byChoice.forEach((options) => {
    const choice = choiceHolding(state, groupId, group, options);
    holding.copies += choice.copies;
    // Another choice group's pick may be on the same model, so these don't add up.
    holding.sure = Math.max(holding.sure, Math.min(models, choice.sure));
    holding.cap += choice.cap;
  });
  return holding;
};

/** The copies every model of the group certainly holds, or `undefined` where that isn't known. */
const amountOf = ({ models, copies, sure, cap }: Holding): number | undefined => {
  if (copies === 0) return 0;
  if (models === 1) return copies;
  if (copies === models * cap) return cap;
  return cap === 1 && sure === models ? 1 : undefined;
};

/**
 * Two entries of one item on one group, told apart only by their options, as one: the options of
 * both, and every model where either names none.
 */
const joined = (one: ItemEffect, other: ItemEffect): ItemEffect => {
  if (one.optionIds === undefined) return one;
  if (other.optionIds === undefined) return other;
  return { ...one, optionIds: Array.from(new Set([...one.optionIds, ...other.optionIds])) };
};

/** The items of the type's model groups that only their holders get. */
const bearerItems = (state: UnitState, type: ModelType): Held[] => {
  const found = new Map<string, { effect: ItemEffect; groups: Map<string, ItemEffect> }>();
  type.members.forEach((member) =>
    (member.itemEffects ?? [])
      .filter((effect) => effect.wholeUnit !== true)
      .forEach((effect) => {
        const key = effectKey(effect);
        const entry = found.get(key) ?? { effect, groups: new Map<string, ItemEffect>() };
        const own = entry.groups.get(member.id);
        entry.groups.set(member.id, own === undefined ? effect : joined(own, effect));
        found.set(key, entry);
      })
  );
  return Array.from(found.values()).flatMap(({ effect, groups }) => {
    const holdings = type.members
      .map((member) => {
        const own = groups.get(member.id);
        const models = state.composition[member.id] ?? 0;
        return own === undefined
          ? { models, copies: 0, sure: 0, cap: 0 }
          : holdingOf(state, member.id, own);
      })
      .filter((holding) => holding.models > 0);
    const held = holdings.reduce((sum, holding) => sum + holding.copies, 0);
    if (held === 0) return [];
    let all = holdings.every((holding) => holding.sure === holding.models);
    let times = 1;
    if (effect.add !== undefined) {
      const amounts = holdings.map(amountOf);
      const first = amounts[0];
      all = first !== undefined && first > 0 && amounts.every((amount) => amount === first);
      if (all) times = first as number;
    }
    const cap = Math.max(...holdings.map((holding) => holding.cap));
    return [{ effect, all, times, held, each: !all && cap > 1 }];
  });
};

/**
 * The state with the first model of an empty type added: the base member, with its defaults and
 * starting picks, whatever picks are still stored for it.
 */
const withFirstModel = (state: UnitState, type: ModelType): UnitState => {
  const member = getBaseMember(state.unit, type);
  const composition = { ...state.composition, [member.id]: 1 };
  const start = shiftStartPicks(member, 1, undefined, 1)?.[member.id] ?? {};
  const picks = { ...state.unit.wargear, [member.id]: start };
  const wargear = effectiveWargear(state.unit, composition, picks);
  return { ...state, composition, ctx: { composition, wargear } };
};

/** `bearerItems` of a type; of an empty one, those of its first model, which nobody holds yet. */
const statlineItems = (state: UnitState, type: ModelType, heldOnly: boolean): Held[] =>
  heldOnly || type.members.some((member) => (state.composition[member.id] ?? 0) > 0)
    ? bearerItems(state, type)
    : bearerItems(withFirstModel(state, type), type).map((h) => ({ ...h, held: 0 }));

/** The whole-unit items someone holds, each once, with the copies held. */
const wholeUnitItems = (state: UnitState): Held[] => {
  const found = new Map<string, Held>();
  const count = (effect: ItemEffect, copies: number): void => {
    if (copies <= 0) return;
    const key = effectKey({ ...effect, wholeUnit: true });
    const entry = found.get(key);
    if (entry === undefined) {
      found.set(key, { effect, all: true, times: 1, held: copies, each: false });
    } else entry.held += copies;
  };
  Object.entries(state.unit.modelGroups ?? {}).forEach(([groupId, group]) =>
    (group.itemEffects ?? [])
      .filter((effect) => effect.wholeUnit === true)
      .forEach((effect) => count(effect, holdingOf(state, groupId, effect).copies))
  );
  (state.unit.itemEffects ?? []).forEach((effect) =>
    count(
      effect,
      effect.optionIds === undefined
        ? 1
        : effect.optionIds.reduce((sum, id) => sum + (state.unitGear[id] ?? 0), 0)
    )
  );
  return Array.from(found.values());
};

/** A roll as its number ("9+" is 9), a number as it is; anything else has none. */
const numberOf = (value: unknown): number | undefined => {
  if (typeof value === 'number') return value;
  const roll = typeof value === 'string' ? /^(\d+)\+$/.exec(value) : null;
  return roll === null ? undefined : Number(roll[1]);
};

/** The value raised by `by`, written as it was; `undefined` where it is no number. */
const raised = (value: unknown, by: number): number | string | undefined => {
  const number = numberOf(value);
  if (number === undefined) return undefined;
  return typeof value === 'number' ? number + by : `${number + by}+`;
};

/**
 * The item's save that goes into the statline: the best one that all hold with no condition, if it
 * is better than every roll the statline has.
 */
const statlineSave = (stats: UnitStats, applied: Held[]): Held | undefined => {
  const saves = applied
    .filter((h) => h.effect.against === undefined)
    .flatMap((h) => {
      const roll = numberOf(h.effect.set?.invulnerableSave);
      return roll === undefined ? [] : [{ h, roll }];
    })
    .sort((a, b) => a.roll - b.roll);
  const own = [numberOf(stats.invulnerableSave), numberOf(stats.invulnerableSaveBetter)];
  const best = saves[0];
  return best !== undefined && own.every((roll) => roll === undefined || best.roll < roll)
    ? best.h
    : undefined;
};

/** Whether the statline's own save, with no limit, is as good as the roll or better. */
const covers = (stats: UnitStats, value: unknown): boolean => {
  const own = numberOf(stats.invulnerableSave);
  const roll = numberOf(value);
  if (stats.invulnerableSaveAgainst !== undefined) return false;
  if (stats.invulnerableSaveCondition !== undefined) return false;
  return own !== undefined && roll !== undefined && own <= roll;
};

/** The line one item still needs under the drawn statline, or `undefined`. */
const noteOf = (
  drawn: UnitStats,
  h: Held,
  applied: boolean,
  saveInStatline: boolean
): ItemNote | undefined => {
  const { set, add } = h.effect;
  const values: ItemNoteValue[] = ORDER.flatMap(([stat, kind]): ItemNoteValue[] => {
    const replaced = (set as Partial<UnitStats> | undefined)?.[stat];
    if (stat === 'invulnerableSave') {
      if (replaced === undefined || saveInStatline || covers(drawn, replaced)) return [];
      return [{ stat, value: formatCharacteristic(replaced, kind) }];
    }
    const by = (add as Partial<Record<Stat, number>> | undefined)?.[stat];
    if (applied || (replaced === undefined && by === undefined)) return [];
    if (h.each && replaced === undefined && by !== undefined) {
      return [{ stat, value: by > 0 ? `+${by}` : String(by), each: true }];
    }
    const from = replaced ?? drawn[stat];
    const value = by === undefined ? from : raised(from, by * h.times);
    if (value === undefined) return [];
    const shown = formatCharacteristic(value, kind);
    return shown === formatCharacteristic(drawn[stat], kind) ? [] : [{ stat, value: shown }];
  });
  if (values.length === 0) return undefined;
  const limited = values.some((v) => v.stat === 'invulnerableSave');
  return {
    name: h.effect.name,
    values,
    held: h.held,
    ...(h.all ? { all: true } : {}),
    ...(h.effect.wholeUnit === true ? { wholeUnit: true } : {}),
    ...(limited && h.effect.against !== undefined ? { against: h.effect.against } : {}),
    ...(h.effect.when === undefined ? {} : { when: h.effect.when }),
  };
};

interface StatlineDrawing {
  /** The values that differ from the datasheet's. */
  patch: Partial<UnitStats>;
  /** An item's save replaced the statline's, with all its conditions. */
  newSave: boolean;
  notes: ItemNote[];
  changed: Stat[];
  changedBy: string[];
}

const drawStatline = (stats: UnitStats, items: Held[]): StatlineDrawing => {
  const applied = items.filter((h) => h.all && h.effect.when === undefined);
  const next: UnitStats = { ...stats };
  const write = next as unknown as Record<string, unknown>;
  applied.forEach((h) =>
    SET_KEYS.forEach((key) => {
      const value = h.effect.set?.[key];
      if (value !== undefined) write[key] = value;
    })
  );
  applied.forEach((h) =>
    ADD_KEYS.forEach((key) => {
      const by = h.effect.add?.[key];
      const value = by === undefined ? undefined : raised(next[key], by * h.times);
      if (value !== undefined) write[key] = value;
    })
  );
  const save = statlineSave(stats, applied);
  if (save !== undefined) {
    SAVE_KEYS.forEach((key) => delete next[key]);
    next.invulnerableSave = save.effect.set?.invulnerableSave;
  }
  // The invulnerable save is shown unmarked (task 21.98).
  const changed = ORDER.map(([stat]) => stat).filter(
    (stat) => stat !== 'invulnerableSave' && next[stat] !== stats[stat]
  );
  const touches = ({ set, add }: ItemEffect): boolean =>
    changed.some((stat) => stat in (set ?? {}) || stat in (add ?? {}));
  const patch: Record<string, unknown> = {};
  changed.forEach((stat) => (patch[stat] = next[stat]));
  if (save !== undefined) patch.invulnerableSave = next.invulnerableSave;
  return {
    patch,
    newSave: save !== undefined,
    notes: items.flatMap((h) => noteOf(next, h, applied.includes(h), h === save) ?? []),
    changed,
    changedBy: Array.from(
      new Set(applied.filter((h) => touches(h.effect)).map((h) => h.effect.name))
    ),
  };
};

const patched = (stats: UnitStats, { patch, newSave }: StatlineDrawing): UnitStats => {
  const next: UnitStats = { ...stats };
  if (newSave) SAVE_KEYS.forEach((key) => delete next[key]);
  return { ...next, ...patch };
};

/** Whether the data says any item of this unit changes a statline. */
export const hasItemEffects = (unit: Pick<Unit, 'modelGroups' | 'itemEffects'>): boolean =>
  (unit.itemEffects?.length ?? 0) > 0 ||
  Object.values(unit.modelGroups ?? {}).some((group) => (group.itemEffects?.length ?? 0) > 0);

/**
 * The unit's statlines as its held items make them, with the notes and marks to show. A unit with
 * no item effects, a stand-in and one without model groups come back as they are. `heldOnly`
 * leaves a type with no models as its datasheet has it.
 */
export const drawItemEffects = (
  unit: Unit,
  { heldOnly = false }: { heldOnly?: boolean } = {}
): ItemDrawing => {
  const drawing: ItemDrawing = { unit, notes: {}, changed: {}, changedBy: {} };
  const { modelGroups } = unit;
  if (modelGroups === undefined || unit.missingDatasheet === true || !hasItemEffects(unit)) {
    return drawing;
  }
  const composition = normalizeModelGroupComposition(unit, unit.composition);
  const state: UnitState = {
    unit,
    composition,
    ctx: { composition, wargear: effectiveWargear(unit, composition, unit.wargear) },
    unitGear: effectiveUnitWargear(unit, unit.unitWargear),
  };
  const whole = wholeUnitItems(state);
  let changed = false;
  const keep = (key: string, drawn: StatlineDrawing): void => {
    if (drawn.notes.length > 0) drawing.notes[key] = drawn.notes;
    if (drawn.changed.length > 0) drawing.changed[key] = drawn.changed;
    if (drawn.changedBy.length > 0) drawing.changedBy[key] = drawn.changedBy;
    if (drawn.changed.length > 0 || drawn.newSave) changed = true;
  };

  const groups = { ...modelGroups };
  getModelTypes(unit).forEach((type) => {
    const counted = new Set(
      type.members.flatMap((member) =>
        (member.itemEffects ?? []).filter((e) => e.inStatline === true).map((e) => e.name)
      )
    );
    const drawn = drawStatline(type.members[0].stats, [
      ...statlineItems(state, type, heldOnly),
      ...whole.filter((h) => !counted.has(h.effect.name)),
    ]);
    keep(type.id, drawn);
    type.members.forEach((member) => {
      groups[member.id] = { ...member, stats: patched(member.stats, drawn) };
    });
  });
  const extras = unit.extraProfiles?.map((profile) => {
    const drawn = drawStatline(profile.stats, whole);
    keep(profile.name, drawn);
    return { ...profile, stats: patched(profile.stats, drawn) };
  });

  if (changed) {
    drawing.unit = {
      ...unit,
      modelGroups: groups,
      ...(extras === undefined ? {} : { extraProfiles: extras }),
    };
  }
  return drawing;
};

/**
 * `drawItemEffects` over a datasheet as the picker previews it: the default squad, with the picks
 * a new unit starts with.
 */
export const drawPickerItemEffects = (datasheet: Unit): ItemDrawing => {
  if (!hasItemEffects(datasheet)) return drawItemEffects(datasheet);
  const composition = getStartingComposition(datasheet);
  const wargear = startingWargear(datasheet, composition);
  return drawItemEffects(
    wargear === undefined ? datasheet : { ...datasheet, composition, wargear }
  );
};

const LABELS: Partial<Record<Stat, string>> = {
  movement: 'M',
  toughness: 'T',
  save: 'SV',
  invulnerableSave: 'INV',
  wounds: 'W',
  leadership: 'LD',
  objectiveControl: 'OC',
};

const conditions = ({ when, against }: ItemNote): string[] => [
  ...(when === undefined ? [] : [WHEN_PHRASES[when]]),
  ...(against === undefined ? [] : [againstPhrase(against)]),
];

const itemPhrase = (name: string, held: number, all: boolean): string =>
  all ? name : `${name} ×${held}`;

/** "W 9: Slabshield ×2" and the like. */
export const itemNoteLine = (note: ItemNote): string => {
  const values = note.values
    .map(({ stat, value, each }) => `${LABELS[stat]} ${value}${each ? ' each' : ''}`)
    .join(', ');
  const said = conditions(note);
  const condition = said.length > 0 ? ` (${said.join(', ')})` : '';
  return `${values}: ${itemPhrase(note.name, note.held, note.all === true)}${condition}`;
};

/** Every note of the drawing as a line, each once: the picker shows one statline. */
export const pickerItemNoteLines = ({ notes }: ItemDrawing): string[] =>
  Array.from(new Set(Object.values(notes).flat().map(itemNoteLine)));

/**
 * Battle Mode's cards for the saves that are told in a note: one per item and roll, the copies
 * added up over the statlines that don't all hold it.
 */
export const itemSaveRuleNames = ({ notes }: ItemDrawing): string[] => {
  const cards = new Map<string, { note: ItemNote; roll: string; held: number; all: boolean }>();
  Object.values(notes)
    .flat()
    .forEach((note) => {
      const roll = note.values.find((v) => v.stat === 'invulnerableSave')?.value;
      if (roll === undefined) return;
      const key = JSON.stringify([note.name, roll, note.against, note.when]);
      const card = cards.get(key);
      const all = note.all === true;
      if (card === undefined) cards.set(key, { note, roll, held: note.held, all });
      else if (note.wholeUnit !== true) {
        card.held += note.held;
        card.all = card.all && all;
      }
    });
  return Array.from(cards.values()).map(({ note, roll, held, all }) =>
    saveRuleName(roll, [itemPhrase(note.name, held, all), ...conditions(note)].join(', '))
  );
};
