/**
 * What a unit's wargear choices mean (task 6.9b): pure functions over a datasheet's model
 * groups, the unit's composition (models per ModelGroup id) and the stored picks. No React.
 * `wargearLimits.ts` (6.9c) says what the limits are; this module says what is carried, what
 * may change and what is wrong. The semantics, in one place:
 *
 * - **Stored picks** (`Unit.wargear`): per ModelGroup id, per option id, how many of the
 *   user's choices sit on that option, beyond the defaults. Zero counts are not kept.
 * - **Defaults are derived, never stored.** Each model of a choice group with a default carries
 *   one copy of each time an option is listed as a default (`defaultOptionIds`; an id listed twice
 *   is two copies). A single default listed once in a group with `min` above 1 is carried `min`
 *   times (BSData means that many copies; the data has no count: `defaultCopies`). The picks
 *   swapped in for a default (non-default options of that group) displace default copies, first
 *   default first. So defaults follow the model count by themselves. A group with no default
 *   (Battle Sisters' "Weapon") has none: its required slots stay unpicked.
 * - **A group its defaults fill** (`isFilledByDefaults`: it holds exactly what they come to,
 *   like every pick-one group with a default, and no rule can raise that) has no room for extra copies, so a stored pick of
 *   a default option takes a derived copy's place, its own first and then another default's.
 *   That keeps a pick saved before the option was a default at one copy, and lets one default be
 *   traded for another copy of the other (two different weapons, taken as two of one). Stored
 *   default picks past what the group holds are not counted. Groups with room beyond their
 *   defaults are not affected: there a default pick is an extra copy.
 * - **Derived defaults yield** (task 21.24). Where a rule has taken a defaulted group's `max` below
 *   its own (a two-handed weapon closing the slot it replaces), the derived copies are trimmed to
 *   the room the cap leaves after the stored picks, last default first, so they come back by
 *   themselves when the pick goes. Caps are read from the counts before trimming (two passes):
 *   no rule that caps a defaulted group reads a default that can itself be capped (a test over
 *   every unit holds that). Option caps don't trim.
 * - **A click clears what it closes** (task 21.24): where a click lowers a group or option cap of
 *   its ModelGroup, stored picks are taken off down to it (`trimToLoweredCaps`); an "add" or
 *   "select" never takes the option it was for. Not for a [Crucible] character
 *   (`dropImpossiblePicks` takes its picks off). The type layer names what went (`lostNames`).
 * - **Starting picks** (`startOptionIds`) are stored picks a new model is given, not defaults
 *   (`startingWargear`, `shiftStartPicks`).
 * - **Effective state** = derived defaults + stored picks, only for ModelGroups that currently
 *   have models (a group at 0 models counts nothing, but its stored picks stay for later). This
 *   is the `wargear` handed to `wargearLimits.ts`, so conditions count default picks too.
 * - **Counters respect every limit**: a "+" (or a select) is refused when the result would put
 *   the group over its effective `max` (per model, times the models; or, with `perModels`,
 *   `max` times the whole unit's models divided by `perModels`), the option over its own
 *   effective `max` (per model) or `unitMax` (whole unit, over every model group), judged in the
 *   state the click starts from, after the clearing above. A default cannot be removed, only
 *   swapped for another option.
 * - **Never block, warn**: counts that another change pushed over a limit are kept, and
 *   `collectFindings` (`typeFindings.ts`) finds them, with every required choice still unpicked.
 *
 * An option's own effective `min` is not enforced (the data has it only on Cthonian Beserks'
 * squad weapons, which their group's default and minimum already cover).
 */

import type {
  LimitModifier,
  ModelGroup,
  Unit,
  WargearChoiceGroup,
  WargearOption,
} from '@/types/army';
import { getItemPrice, itemKeyOf } from './itemPrice';
import { evaluateSharedLimits, growsSharedOver } from './sharedLimits';
import type { SharedLimitState } from './sharedLimits';
import { countValue, effectiveGroupBounds, effectiveOptionLimits, ownEntry } from './wargearLimits';
import type { LimitContext } from './wargearLimits';

/** Per ModelGroup id, per option id, how many models took the option. */
export type WargearCounts = Record<string, Record<string, number>>;

const isSafeWargearKey = (key: string): boolean =>
  key !== '__proto__' && key !== 'constructor' && key !== 'prototype';

/**
 * Keeps only valid stored wargear counts (`Record<string, Record<string, number>>` with safe
 * integer counts >= 1 and prototype-safe keys). Returns the same object when already valid, or
 * `undefined` when invalid or empty after dropping bad entries. Never throws on `null`, strings,
 * arrays, or malformed nested values.
 */
export const normalizeWargearCounts = (picks: unknown): WargearCounts | undefined => {
  if (picks === undefined) return undefined;
  if (picks === null || typeof picks !== 'object' || Array.isArray(picks)) return undefined;
  const record = picks as Record<string, unknown>;
  let changed = false;
  const result: WargearCounts = {};
  for (const groupId of Object.keys(record)) {
    const counts = record[groupId];
    if (
      !isSafeWargearKey(groupId) ||
      counts === null ||
      typeof counts !== 'object' ||
      Array.isArray(counts)
    ) {
      changed = true;
      continue;
    }
    const inner = counts as Record<string, unknown>;
    let innerChanged = false;
    const kept: Record<string, number> = {};
    for (const optionId of Object.keys(inner)) {
      const count = inner[optionId];
      if (!isSafeWargearKey(optionId) || !Number.isSafeInteger(count) || (count as number) < 1) {
        innerChanged = true;
        continue;
      }
      kept[optionId] = count as number;
    }
    if (Object.keys(kept).length > 0) {
      result[groupId] = innerChanged ? kept : (inner as Record<string, number>);
      if (innerChanged) changed = true;
    } else {
      changed = true;
    }
  }
  if (!changed) return picks as WargearCounts;
  return Object.keys(result).length > 0 ? result : undefined;
};

/** What the functions need of a unit: its datasheet's model groups and item prices. */
export type WargearSheet = Pick<Unit, 'modelGroups' | 'wargearPoints' | 'sharedLimits'>;

const groupEntries = (unit: Pick<Unit, 'modelGroups'>): [string, ModelGroup][] =>
  unit.modelGroups === undefined ? [] : Object.entries(unit.modelGroups);

/** Whole models in a ModelGroup (anything not a finite number at or above 0 counts as 0). */
export const modelsOf = (composition: Record<string, number>, modelGroupId: string): number =>
  Math.floor(countValue(ownEntry(composition, modelGroupId)));

export const totalModels = (
  unit: Pick<Unit, 'modelGroups'>,
  composition: Record<string, number>
): number => groupEntries(unit).reduce((sum, [id]) => sum + modelsOf(composition, id), 0);

export const optionsOf = (modelGroup: ModelGroup, group: WargearChoiceGroup): WargearOption[] =>
  modelGroup.availableOptions.filter((option) => option.groupId === group.id);

/** Choice groups ordered topologically: top-level (`parentOptionId === undefined`) first, then children by depth. */
export const orderedGroups = (modelGroup: ModelGroup): WargearChoiceGroup[] => {
  const groups = modelGroup.wargearGroups ?? [];
  if (!groups.some((g) => g.parentOptionId !== undefined)) return groups;
  const optToGroup = new Map<string, string>();
  modelGroup.availableOptions.forEach((o) => {
    if (o.groupId !== undefined) optToGroup.set(o.id, o.groupId);
  });
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const depthOf = new Map<string, number>();
  const getDepth = (g: WargearChoiceGroup, visiting: Set<string>): number => {
    const cached = depthOf.get(g.id);
    if (cached !== undefined) return cached;
    if (g.parentOptionId === undefined || visiting.has(g.id)) {
      depthOf.set(g.id, 0);
      return 0;
    }
    const parentGroupId = optToGroup.get(g.parentOptionId);
    const parent = parentGroupId === undefined ? undefined : groupById.get(parentGroupId);
    if (parent === undefined) {
      depthOf.set(g.id, 0);
      return 0;
    }
    visiting.add(g.id);
    const d = getDepth(parent, visiting) + 1;
    visiting.delete(g.id);
    depthOf.set(g.id, d);
    return d;
  };
  return groups
    .map((g, i) => ({ g, i, d: getDepth(g, new Set()) }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .map(({ g }) => g);
};

/**
 * How many models carry `group`: the model group's count for top-level groups, or the effective
 * count of its `parentOptionId` for child groups inside a bundle.
 */
const carrierCount = (
  group: WargearChoiceGroup,
  models: number,
  effective: WargearCounts,
  modelGroupId: string
): number =>
  group.parentOptionId === undefined
    ? models
    : countAt(effective, modelGroupId, group.parentOptionId);

const optionName = (option: WargearOption): string => option.name ?? option.description;

/** The count stored under a ModelGroup and option id (0 for anything that is not a count). */
export const countAt = (
  counts: WargearCounts | undefined,
  modelGroupId: string,
  optionId: string
): number => Math.floor(countValue(ownEntry(ownEntry(counts, modelGroupId), optionId)));

/**
 * How many copies of its default one model of the group carries: `min` when the group has a
 * single default and `min` is above 1 (Wraithlord "Arm Weapons" 2/2), otherwise 1. A default
 * whose option has its own `max` carries no more than that (Boss Nob's smash hammer is 1 in a
 * 2/2 group): the rest of the minimum is a choice the data doesn't name, so it stays unpicked
 * and is warned about.
 */
export const defaultCopies = (group: WargearChoiceGroup, options: WargearOption[]): number => {
  if (group.defaultOptionIds.length !== 1 || group.min <= 1) return 1;
  const option = options.find((o) => o.id === group.defaultOptionIds[0]);
  const optionMax = option?.max;
  return typeof optionMax === 'number' && optionMax >= 1
    ? Math.min(group.min, optionMax)
    : group.min;
};

/** Copies of each distinct default one model of the group carries, in data order. */
const defaultsPerModel = (
  group: WargearChoiceGroup,
  options: WargearOption[]
): Map<string, number> => {
  const each = defaultCopies(group, options);
  const result = new Map<string, number>();
  group.defaultOptionIds.forEach((id) => {
    if (options.some((option) => option.id === id)) result.set(id, (result.get(id) ?? 0) + each);
  });
  return result;
};

/** Whether a rule can take the group's `max` above its own: a `set` above it, or an `add` above 0. */
export const canRaiseMax = (group: WargearChoiceGroup): boolean =>
  (group.limitModifiers ?? []).some(
    (m) => m.field === 'max' && (m.op === 'add' ? m.value > 0 : m.value > (group.max ?? Infinity))
  );

/**
 * Whether the group's defaults fill it: it holds exactly what they come to per model, so there
 * is no room for a copy that doesn't take a default's place. Never with `perModels`, or where a
 * rule can raise its `max` (`canRaiseMax`). A rule that only lowers the `max` leaves it filled:
 * the derived copies yield to the lower cap.
 */
export const isFilledByDefaults = (
  group: WargearChoiceGroup,
  options: WargearOption[]
): boolean => {
  if (group.defaultOptionIds.length === 0 || group.perModels !== undefined) return false;
  if (canRaiseMax(group)) return false;
  let held = 0;
  defaultsPerModel(group, options).forEach((n) => (held += n));
  return group.max === held;
};

/** One default option of a group: its derived copies, and the stored picks on it that count. */
interface DefaultSlot {
  id: string;
  derived: number;
  picked: number;
}

/** The defaults of one choice group of a ModelGroup with `carriers` carrying models, after the stored picks. */
const defaultSlots = (
  group: WargearChoiceGroup,
  options: WargearOption[],
  carriers: number,
  picks: WargearCounts | undefined,
  modelGroupId: string
): DefaultSlot[] => {
  if (carriers <= 0) return [];
  const slots: DefaultSlot[] = [];
  defaultsPerModel(group, options).forEach((each, id) => {
    slots.push({ id, derived: each * carriers, picked: countAt(picks, modelGroupId, id) });
  });
  // Picks swapped in for the defaults: every stored pick of the group that is not a default.
  let displaced = options
    .filter((option) => !group.defaultOptionIds.includes(option.id))
    .reduce((sum, option) => sum + countAt(picks, modelGroupId, option.id), 0);
  const filled = isFilledByDefaults(group, options);
  if (filled) {
    let free = Math.max(0, (group.max ?? 0) * carriers - displaced);
    slots.forEach((slot) => {
      slot.picked = Math.min(slot.picked, free);
      free -= slot.picked;
    });
  }
  /** Takes up to `n` derived copies from the slot; returns what is left of `n`. */
  const take = (slot: DefaultSlot, n: number): number => {
    const taken = Math.min(slot.derived, n);
    slot.derived -= taken;
    return n - taken;
  };
  slots.forEach((slot) => (displaced = take(slot, displaced)));
  if (filled) {
    let extra = 0;
    slots.forEach((slot) => (extra += take(slot, slot.picked)));
    slots.forEach((slot) => (extra = take(slot, extra)));
  }
  return slots;
};

/** Whether a rule can change the `max`: only such a cap can end up below the one in the data. */
const hasMaxModifier = (limitModifiers: LimitModifier[] | undefined): boolean =>
  limitModifiers !== undefined && limitModifiers.some((m) => m.field === 'max');

/** Whether the group's derived defaults can have to yield to a lowered cap (task 21.24). */
const canYield = (group: WargearChoiceGroup): boolean =>
  group.defaultOptionIds.length > 0 && hasMaxModifier(group.limitModifiers);

/** The most derived copies a choice group with `carriers` models may hold (`null`: as many as it has). */
type DerivedRoom = (group: WargearChoiceGroup, carriers: number) => number | null;

/** Takes derived copies off, last default first, until no more than `room` are left. */
const trimSlots = (slots: DefaultSlot[], room: number): void => {
  let over = slots.reduce((sum, slot) => sum + slot.derived, 0) - room;
  for (let i = slots.length - 1; i >= 0 && over > 0; i -= 1) {
    const taken = Math.min(slots[i].derived, over);
    slots[i].derived -= taken;
    over -= taken;
  }
};

/** Effective copies of each option of one choice group, by option id. */
const choiceCounts = (
  group: WargearChoiceGroup,
  options: WargearOption[],
  models: number,
  picks: WargearCounts | undefined,
  modelGroupId: string
): Map<string, number> => {
  const counts = new Map<string, number>();
  options.forEach((option) => counts.set(option.id, countAt(picks, modelGroupId, option.id)));
  defaultSlots(group, options, models, picks, modelGroupId).forEach((slot) =>
    counts.set(slot.id, slot.derived + slot.picked)
  );
  return counts;
};

const computeModelGroupWargear = (
  modelGroup: ModelGroup,
  modelGroupId: string,
  models: number,
  picks: WargearCounts | undefined,
  derivedRoom?: DerivedRoom
): { defaults: Record<string, number>; effective: Record<string, number> } => {
  const defaults: Record<string, number> = {};
  const effective: Record<string, number> = {};
  const groupedOptionIds = new Set<string>();
  orderedGroups(modelGroup).forEach((group) => {
    const options = optionsOf(modelGroup, group);
    options.forEach((o) => groupedOptionIds.add(o.id));
    const carriers =
      group.parentOptionId === undefined
        ? models
        : Math.floor(countValue(ownEntry(effective, group.parentOptionId)));
    const picked = new Map<string, number>();
    if (carriers > 0) {
      const slots = defaultSlots(group, options, carriers, picks, modelGroupId);
      const room = derivedRoom === undefined ? null : derivedRoom(group, carriers);
      if (room !== null) trimSlots(slots, room);
      slots.forEach((slot) => {
        if (slot.derived > 0) defaults[slot.id] = (defaults[slot.id] ?? 0) + slot.derived;
        picked.set(slot.id, slot.picked);
      });
    }
    options.forEach((option) => {
      const derived = defaults[option.id] ?? 0;
      const stored =
        carriers > 0
          ? (picked.get(option.id) ?? countAt(picks, modelGroupId, option.id))
          : countAt(picks, modelGroupId, option.id);
      const total = derived + stored;
      if (total > 0) effective[option.id] = total;
    });
  });
  modelGroup.availableOptions.forEach((option) => {
    if (groupedOptionIds.has(option.id)) return;
    const stored = countAt(picks, modelGroupId, option.id);
    if (stored > 0) effective[option.id] = stored;
  });
  return { defaults, effective };
};

/**
 * The room a lowered cap leaves the derived defaults of one ModelGroup: the cap, read in `ctx`,
 * less the group's stored picks. `null` for a group no rule has taken below its own `max`.
 */
const roomUnderCaps =
  (
    unit: WargearSheet,
    modelGroupId: string,
    modelGroup: ModelGroup,
    picks: WargearCounts | undefined,
    ctx: LimitContext
  ): DerivedRoom =>
  (group, carriers) => {
    if (!canYield(group)) return null;
    const bounds = effectiveGroupBounds(unit, modelGroupId, group.id, ctx);
    if (bounds === undefined || bounds.max === null) return null;
    if (group.max !== null && bounds.max >= group.max) return null;
    const blocks =
      typeof group.perModels === 'number' && group.perModels > 0
        ? Math.floor(totalModels(unit, ctx.composition) / group.perModels)
        : carriers;
    const stored = groupTotal(picks ?? {}, modelGroupId, optionsOf(modelGroup, group));
    return Math.max(0, bounds.max * blocks - stored);
  };

interface ModelGroupWargear {
  modelGroupId: string;
  modelGroup: ModelGroup;
  models: number;
  defaults: Record<string, number>;
  effective: Record<string, number>;
}

/**
 * The defaults and effective counts of every ModelGroup with models. A second pass, only where a
 * group can have to yield, reads the caps in the first pass's counts and trims the derived copies.
 */
const computeUnitWargear = (
  unit: WargearSheet,
  composition: Record<string, number>,
  rawPicks: WargearCounts | undefined
): ModelGroupWargear[] => {
  const picks = normalizeWargearCounts(rawPicks);
  const first: ModelGroupWargear[] = [];
  let yields = false;
  groupEntries(unit).forEach(([modelGroupId, modelGroup]) => {
    const models = modelsOf(composition, modelGroupId);
    if (models <= 0) return;
    if (!yields && modelGroup.wargearGroups?.some(canYield) === true) yields = true;
    first.push({
      modelGroupId,
      modelGroup,
      models,
      ...computeModelGroupWargear(modelGroup, modelGroupId, models, picks),
    });
  });
  if (!yields) return first;
  const counts: WargearCounts = {};
  first.forEach((m) => (counts[m.modelGroupId] = m.effective));
  const ctx = ctxOf(composition, counts);
  return first.map((m) =>
    m.modelGroup.wargearGroups?.some(canYield) !== true
      ? m
      : {
          ...m,
          ...computeModelGroupWargear(
            m.modelGroup,
            m.modelGroupId,
            m.models,
            picks,
            roomUnderCaps(unit, m.modelGroupId, m.modelGroup, picks, ctx)
          ),
        }
  );
};

/** Copies of each default of each choice group: the carried loadout of the models now in the unit. */
export const derivedDefaults = (
  unit: WargearSheet,
  composition: Record<string, number>,
  picks: WargearCounts | undefined
): WargearCounts => {
  const result: WargearCounts = {};
  computeUnitWargear(unit, composition, picks).forEach(({ modelGroupId, defaults }) => {
    if (Object.keys(defaults).length > 0) result[modelGroupId] = defaults;
  });
  return result;
};

/** Derived defaults plus the stored picks, for the ModelGroups that have models. The state limits read. */
export const effectiveWargear = (
  unit: WargearSheet,
  composition: Record<string, number>,
  picks: WargearCounts | undefined
): WargearCounts => {
  const result: WargearCounts = {};
  computeUnitWargear(unit, composition, picks).forEach(({ modelGroupId, effective }) => {
    if (Object.keys(effective).length > 0) result[modelGroupId] = effective;
  });
  return result;
};

// ---------------------------------------------------------------------------
// Limits, in model counts. The one copy of this arithmetic: clicks here and the findings the
// screen shows (`typeFindings.ts`) read the same helpers.
// ---------------------------------------------------------------------------

const ctxOf = (composition: Record<string, number>, effective: WargearCounts): LimitContext => ({
  composition,
  wargear: effective,
});

export const groupTotal = (
  effective: WargearCounts,
  modelGroupId: string,
  options: WargearOption[]
): number => options.reduce((sum, option) => sum + countAt(effective, modelGroupId, option.id), 0);

/** The most picks the group allows now (`null`: no cap): `max` per carrier, or per block with `perModels`. */
export const groupCap = (
  unit: Pick<Unit, 'modelGroups'>,
  modelGroupId: string,
  group: WargearChoiceGroup,
  ctx: LimitContext
): number | null => {
  const bounds = effectiveGroupBounds(unit, modelGroupId, group.id, ctx);
  if (bounds === undefined || bounds.max === null) return null;
  if (typeof group.perModels === 'number' && group.perModels > 0) {
    return bounds.max * Math.floor(totalModels(unit, ctx.composition) / group.perModels);
  }
  return (
    bounds.max *
    carrierCount(group, modelsOf(ctx.composition, modelGroupId), ctx.wargear, modelGroupId)
  );
};

/** The picks the group requires now: its effective `min` per carrier. */
export const groupRequired = (
  unit: Pick<Unit, 'modelGroups'>,
  modelGroupId: string,
  group: WargearChoiceGroup,
  ctx: LimitContext
): number => {
  const bounds = effectiveGroupBounds(unit, modelGroupId, group.id, ctx);
  return bounds === undefined
    ? 0
    : bounds.min *
        carrierCount(group, modelsOf(ctx.composition, modelGroupId), ctx.wargear, modelGroupId);
};

/** The option's own cap now (`null`: none beyond its group's): its effective `max` per carrier. */
export const optionCap = (
  unit: Pick<Unit, 'modelGroups'>,
  modelGroupId: string,
  option: WargearOption,
  ctx: LimitContext
): number | null => {
  const limits = effectiveOptionLimits(unit, modelGroupId, option.id, ctx);
  if (limits === undefined || limits.max === null) return null;
  const modelGroup = ownEntry(unit.modelGroups, modelGroupId);
  const group = modelGroup?.wargearGroups?.find((g) => g.id === option.groupId);
  const models = modelsOf(ctx.composition, modelGroupId);
  const carriers =
    group === undefined ? models : carrierCount(group, models, ctx.wargear, modelGroupId);
  return limits.max * carriers;
};

export const optionUnitMax = (
  unit: Pick<Unit, 'modelGroups'>,
  modelGroupId: string,
  option: WargearOption,
  ctx: LimitContext
): number | null => effectiveOptionLimits(unit, modelGroupId, option.id, ctx)?.unitMax ?? null;

/** Copies of an option id over every ModelGroup (the scope of `unitMax`). */
export const unitTotal = (
  unit: Pick<Unit, 'modelGroups'>,
  effective: WargearCounts,
  optionId: string
): number => groupEntries(unit).reduce((sum, [id]) => sum + countAt(effective, id, optionId), 0);

// ---------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------

/** `picks` without zero counts or empty ModelGroups; `undefined` when nothing is left. */
const pruned = (picks: WargearCounts): WargearCounts | undefined => {
  const result: WargearCounts = {};
  Object.entries(picks).forEach(([modelGroupId, counts]) => {
    const kept: Record<string, number> = {};
    Object.entries(counts).forEach(([optionId, count]) => {
      if (Number.isSafeInteger(count) && count >= 1) kept[optionId] = count;
    });
    if (Object.keys(kept).length > 0) result[modelGroupId] = kept;
  });
  return Object.keys(result).length > 0 ? result : undefined;
};

/** A copy of `picks` with one count replaced. */
const withCount = (
  picks: WargearCounts | undefined,
  modelGroupId: string,
  optionId: string,
  count: number
): WargearCounts | undefined => {
  const next: WargearCounts = {};
  Object.entries(picks ?? {}).forEach(([id, counts]) => {
    next[id] = { ...counts };
  });
  next[modelGroupId] = { ...ownEntry(next, modelGroupId), [optionId]: count };
  return pruned(next);
};

/**
 * In a group its defaults fill, `picks` with "one more of the default `optionId`" when adding
 * to its stored count alone changes nothing: the option is stored at what it should come to, and
 * the other defaults' stored picks give up the room, last default first.
 */
const raiseDefault = (
  group: WargearChoiceGroup,
  options: WargearOption[],
  models: number,
  picks: WargearCounts | undefined,
  modelGroupId: string,
  optionId: string
): WargearCounts | undefined => {
  const target = (choiceCounts(group, options, models, picks, modelGroupId).get(optionId) ?? 0) + 1;
  let next = withCount(picks, modelGroupId, optionId, target);
  let room = (group.max ?? 0) * models - target;
  options.forEach((option) => {
    if (!group.defaultOptionIds.includes(option.id)) {
      room -= countAt(picks, modelGroupId, option.id);
    }
  });
  Array.from(defaultsPerModel(group, options).keys()).forEach((id) => {
    if (id === optionId) return;
    const kept = Math.max(0, Math.min(countAt(picks, modelGroupId, id), room));
    next = withCount(next, modelGroupId, id, kept);
    room -= kept;
  });
  return next;
};

/** Whether the group's effective counts are the same in both states. */
const sameChoice = (a: Map<string, number>, b: Map<string, number>): boolean =>
  Array.from(a).every(([id, n]) => b.get(id) === n);

/**
 * `picks` with each stored default pick of a filled group lowered to the smallest count that
 * leaves the group as it is, so a change never leaves behind picks that only repeat a default.
 */
const leanDefaults = (
  group: WargearChoiceGroup,
  options: WargearOption[],
  models: number,
  picks: WargearCounts | undefined,
  modelGroupId: string
): WargearCounts | undefined => {
  const wanted = choiceCounts(group, options, models, picks, modelGroupId);
  let result = picks;
  let lowered = true;
  while (lowered) {
    lowered = false;
    defaultsPerModel(group, options).forEach((_, id) => {
      const stored = countAt(result, modelGroupId, id);
      if (stored <= 0) return;
      const matches = (n: number): boolean =>
        sameChoice(
          wanted,
          choiceCounts(group, options, models, withCount(result, modelGroupId, id, n), modelGroupId)
        );
      let found: number | undefined;
      if (matches(0)) {
        found = 0;
      } else if (matches(stored - 1)) {
        let low = 0;
        let high = stored - 1;
        while (high - low > 1) {
          const middle = Math.floor((low + high) / 2);
          if (matches(middle)) high = middle;
          else low = middle;
        }
        found = high;
      }
      if (found !== undefined) {
        result = withCount(result, modelGroupId, id, found);
        lowered = true;
      }
    });
  }
  return result;
};

/**
 * `picks` with redundant stored default picks on filled choice groups stripped via `leanDefaults`,
 * for ModelGroups that currently have models (`models > 0`). Unknown options and 0-model groups
 * are left untouched.
 */
export const stripRedundantDefaults = (
  unit: WargearSheet,
  composition: Record<string, number>,
  rawPicks: WargearCounts | undefined
): WargearCounts | undefined => {
  const picks = normalizeWargearCounts(rawPicks);
  if (picks === undefined) return undefined;
  let result: WargearCounts | undefined = picks;
  groupEntries(unit).forEach(([modelGroupId, modelGroup]) => {
    const models = modelsOf(composition, modelGroupId);
    if (models <= 0 || modelGroup.wargearGroups === undefined) return;
    orderedGroups(modelGroup).forEach((group) => {
      const options = optionsOf(modelGroup, group);
      if (!isFilledByDefaults(group, options)) return;
      const carriers = carrierCount(
        group,
        models,
        effectiveWargear(unit, composition, result),
        modelGroupId
      );
      if (carriers > 0) {
        result = leanDefaults(group, options, carriers, result, modelGroupId);
      }
    });
  });
  return result;
};

/** Whether two stored picks are the same counts. */
export const sameWargear = (a: WargearCounts | undefined, b: WargearCounts | undefined): boolean =>
  JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

/**
 * The picks a new unit starts with (task 21.24): for each choice group with `startOptionIds`, one
 * copy of each per model. Ordinary stored picks: `createArmyUnit` stores them and the user can
 * take them off.
 */
export const startingWargear = (
  unit: WargearSheet,
  composition: Record<string, number>
): WargearCounts | undefined => {
  const result: WargearCounts = {};
  groupEntries(unit).forEach(([modelGroupId, modelGroup]) => {
    const models = modelsOf(composition, modelGroupId);
    (modelGroup.wargearGroups ?? []).forEach((group) => {
      const options = optionsOf(modelGroup, group);
      (group.startOptionIds ?? []).forEach((id) => {
        if (!options.some((option) => option.id === id)) return;
        result[modelGroupId] = { ...ownEntry(result, modelGroupId), [id]: models };
      });
    });
  });
  return pruned(result);
};

/**
 * `picks` after one model was added to `modelGroup` or removed from it, which now has `models`:
 * an added model brings its starting picks; a removal lowers one only when more are stored than
 * models are left.
 */
export const shiftStartPicks = (
  modelGroup: ModelGroup,
  models: number,
  picks: WargearCounts | undefined,
  delta: 1 | -1
): WargearCounts | undefined => {
  let result = picks;
  (modelGroup.wargearGroups ?? []).forEach((group) => {
    const options = optionsOf(modelGroup, group);
    (group.startOptionIds ?? []).forEach((id) => {
      if (!options.some((option) => option.id === id)) return;
      const stored = countAt(result, modelGroup.id, id);
      if (delta > 0 || stored > models) {
        result = withCount(result, modelGroup.id, id, stored + delta);
      }
    });
  });
  return result;
};

export type WargearAction =
  /** One more copy of the option (a counter's "+"). */
  | 'add'
  /** One fewer stored copy (a counter's "-", or unticking a choice). Defaults cannot be removed. */
  | 'remove'
  /** Make this the one choice of its pick-one group, replacing the others (a radio or checkbox). */
  | 'select';

/**
 * After a change inside `modelGroup`, trims stored picks in any child group (`parentOptionId !== undefined`)
 * whose effective cap dropped below what it was before the click (last option in data order first), down
 * to the new cap. Child groups whose cap did not drop are left alone so unrelated over-limit saves keep.
 */
const trimDescendantPicks = (
  unit: WargearSheet,
  modelGroup: ModelGroup,
  modelGroupId: string,
  composition: Record<string, number>,
  picks: WargearCounts | undefined,
  oldCtx: LimitContext
): WargearCounts | undefined => {
  if (picks === undefined || modelGroup.wargearGroups === undefined) return picks;
  let result: WargearCounts | undefined = picks;
  for (const child of orderedGroups(modelGroup)) {
    if (child.parentOptionId === undefined) continue;
    const oldCap = groupCap(unit, modelGroupId, child, oldCtx);
    const curEffective = effectiveWargear(unit, composition, result);
    const curCtx = ctxOf(composition, curEffective);
    const newCap = groupCap(unit, modelGroupId, child, curCtx);
    if (newCap === null || (oldCap !== null && newCap >= oldCap)) continue;
    const childOptions = optionsOf(modelGroup, child);
    let over = groupTotal(curEffective, modelGroupId, childOptions) - newCap;
    if (over <= 0) continue;
    for (let i = childOptions.length - 1; i >= 0 && over > 0; i -= 1) {
      const optId = childOptions[i].id;
      const storedCount = countAt(result, modelGroupId, optId);
      if (storedCount <= 0) continue;
      const take = Math.min(storedCount, over);
      result = withCount(result, modelGroupId, optId, storedCount - take);
      over -= take;
    }
  }
  return result;
};

/**
 * `picks` (the state a click would give) without the stored picks it pushed over a cap it lowered:
 * every group and option cap of `modelGroup` that is lower than in `before` takes picks off, last
 * in data order first, never the `kept` option (the one an "add" or "select" was for), and no more
 * than the excess the click made (an excess `before` already had stays). A [Crucible] character is
 * left alone (`dropImpossiblePicks`).
 */
const trimToLoweredCaps = (
  unit: WargearSheet & Pick<Unit, 'crucible'>,
  modelGroup: ModelGroup,
  modelGroupId: string,
  composition: Record<string, number>,
  picks: WargearCounts | undefined,
  before: LimitContext,
  kept: string | undefined
): WargearCounts | undefined => {
  if (unit.crucible === true) return picks;
  const limits: {
    cap: (ctx: LimitContext) => number | null;
    options: WargearOption[];
  }[] = [];
  (modelGroup.wargearGroups ?? []).forEach((group) => {
    if (!hasMaxModifier(group.limitModifiers)) return;
    limits.push({
      cap: (ctx) => groupCap(unit, modelGroupId, group, ctx),
      options: optionsOf(modelGroup, group),
    });
  });
  modelGroup.availableOptions.forEach((option) => {
    if (!hasMaxModifier(option.limitModifiers)) return;
    limits.push({
      cap: (ctx) => optionCap(unit, modelGroupId, option, ctx),
      options: [option],
    });
  });
  let result = picks;
  limits.forEach(({ cap, options }) => {
    const was = cap(before);
    const overBefore =
      was === null ? 0 : Math.max(0, groupTotal(before.wargear, modelGroupId, options) - was);
    // Each turn takes off at once the stored copies that change nothing, or as many as keep the
    // cap and total moving together. Neither may go one copy at a time: an imported count has no
    // bound.
    for (;;) {
      const effective = effectiveWargear(unit, composition, result);
      const now = cap(ctxOf(composition, effective));
      if (now === null || (was !== null && now >= was)) return;
      const total = groupTotal(effective, modelGroupId, options);
      const over = total - now - overBefore;
      if (over <= 0) return;
      const last = [...options]
        .reverse()
        .find((o) => o.id !== kept && countAt(result, modelGroupId, o.id) > 0);
      if (last === undefined) return;
      const stored = countAt(result, modelGroupId, last.id);
      /** Whether taking `n` copies off leaves the cap as it is and lowers the total by `fall`. */
      const leaves = (n: number, fall: number): boolean => {
        const next = withCount(result, modelGroupId, last.id, stored - n);
        const nextEff = effectiveWargear(unit, composition, next);
        return (
          cap(ctxOf(composition, nextEff)) === now &&
          groupTotal(nextEff, modelGroupId, options) === total - fall
        );
      };
      /** The most copies up to `high` that `fits` holds for, where it holds for 1. */
      const most = (high: number, fits: (n: number) => boolean): number => {
        if (high <= 1 || fits(high)) return high;
        let low = 1;
        let upper = high;
        while (upper - low > 1) {
          const middle = Math.floor((low + upper) / 2);
          if (fits(middle)) low = middle;
          else upper = middle;
        }
        return low;
      };
      // Copies past what the group counts (a default pick of a group its defaults fill): each
      // would come off alone in its own turn, the refilled total never falling.
      const unchanged = (n: number): boolean => leaves(n, 0);
      const take = unchanged(1)
        ? most(stored, unchanged)
        : most(Math.min(stored, over), (n) => leaves(n, n));
      result = withCount(result, modelGroupId, last.id, stored - take);
    }
  });
  return result;
};

/**
 * The stored picks after one change, or `picks` itself when the change is not possible (an
 * unknown id, no models in the group, nothing stored to remove, or a limit it would break; the
 * limits are those of the state the click starts from). Any change also takes off the picks it
 * closed (`trimToLoweredCaps`). A change whose result is further over a shared limit is refused
 * too (`sharedLimits.ts`); `judgeShared: false` leaves that to a caller that judges the whole
 * click it is one step of (`typeWargear.ts`). Never throws.
 */
export const changeWargear = (
  unit: WargearSheet & Pick<Unit, 'crucible'>,
  composition: Record<string, number>,
  rawPicks: WargearCounts | undefined,
  modelGroupId: string,
  optionId: string,
  action: WargearAction,
  judgeShared = true
): WargearCounts | undefined => {
  const picks = normalizeWargearCounts(rawPicks);
  const modelGroup = ownEntry(unit.modelGroups, modelGroupId);
  const option = modelGroup?.availableOptions.find((o) => o.id === optionId);
  if (modelGroup === undefined || option === undefined) return picks;
  const models = modelsOf(composition, modelGroupId);
  if (models <= 0) return picks;
  const stored = countAt(picks, modelGroupId, optionId);
  const group = modelGroup.wargearGroups?.find((g) => g.id === option.groupId);

  const ctx = ctxOf(composition, effectiveWargear(unit, composition, picks));
  const carriers =
    group === undefined ? models : carrierCount(group, models, ctx.wargear, modelGroupId);
  const options = group === undefined ? [] : optionsOf(modelGroup, group);
  const filled = group !== undefined && carriers > 0 && isFilledByDefaults(group, options);

  let next: WargearCounts | undefined;
  if (action === 'remove') {
    if (stored <= 0) return picks;
    next = withCount(picks, modelGroupId, optionId, stored - 1);
  } else if (action === 'select' && group !== undefined) {
    let cleared = picks;
    options.forEach((o) => {
      cleared = withCount(cleared, modelGroupId, o.id, 0);
    });
    next = group.defaultOptionIds.includes(optionId)
      ? cleared
      : withCount(cleared, modelGroupId, optionId, 1);
  } else if (action === 'select') {
    next = stored > 0 ? picks : withCount(picks, modelGroupId, optionId, 1);
  } else {
    next = withCount(picks, modelGroupId, optionId, stored + 1);
    if (filled && group !== undefined && group.defaultOptionIds.includes(optionId)) {
      const count = (p: WargearCounts | undefined): number =>
        choiceCounts(group, options, carriers, p, modelGroupId).get(optionId) ?? 0;
      if (count(next) <= count(picks)) {
        next = raiseDefault(group, options, carriers, picks, modelGroupId, optionId);
      }
    }
  }
  if (sameWargear(next, picks)) return picks;
  // A filled group: a click that would change nothing carried is refused. Carried is read after a
  // lowered cap, so a saved default pick a closed group still holds can be taken off.
  if (filled) {
    const carried = effectiveWargear(unit, composition, next);
    const same = options.every(
      (o) => countAt(carried, modelGroupId, o.id) === countAt(ctx.wargear, modelGroupId, o.id)
    );
    if (same) return picks;
  }
  const finalize = (candidate: WargearCounts | undefined): WargearCounts | undefined => {
    const leaned =
      filled && group !== undefined
        ? leanDefaults(group, options, carriers, candidate, modelGroupId)
        : candidate;
    return trimDescendantPicks(unit, modelGroup, modelGroupId, composition, leaned, ctx);
  };
  /** The result, or `picks` when it is further over a shared limit (task 21.11). */
  const judged = (result: WargearCounts | undefined): WargearCounts | undefined =>
    judgeShared &&
    unit.sharedLimits !== undefined &&
    growsSharedOver(unit, ctx, ctxOf(composition, effectiveWargear(unit, composition, result)))
      ? picks
      : result;
  const kept = action === 'remove' ? undefined : optionId;
  next = trimToLoweredCaps(unit, modelGroup, modelGroupId, composition, next, ctx, kept);
  if (action === 'remove') return judged(finalize(next));

  const after = effectiveWargear(unit, composition, next);
  if (group !== undefined) {
    const cap = groupCap(unit, modelGroupId, group, ctx);
    if (cap !== null && groupTotal(after, modelGroupId, options) > cap) {
      return picks;
    }
  }
  const own = optionCap(unit, modelGroupId, option, ctx);
  if (own !== null && countAt(after, modelGroupId, optionId) > own) return picks;
  const unitCap = optionUnitMax(unit, modelGroupId, option, ctx);
  if (unitCap !== null && unitTotal(unit, after, optionId) > unitCap) return picks;
  return judged(finalize(next));
};

// ---------------------------------------------------------------------------
// Picks a click has made impossible ([Crucible], task 20.20)
// ---------------------------------------------------------------------------

export interface PickRemoval {
  /** The stored picks without the impossible ones; `after` itself when none is. */
  picks: WargearCounts | undefined;
  /** The names of the options taken off, each once. */
  removed: string[];
}

/** One limit on an option: the most allowed in a state (`null`: no cap) and what counts to it. */
interface PickLimit {
  cap: (ctx: LimitContext) => number | null;
  total: (effective: WargearCounts) => number;
}

const limitsOn = (
  unit: WargearSheet,
  modelGroupId: string,
  modelGroup: ModelGroup,
  option: WargearOption
): PickLimit[] => {
  const limits: PickLimit[] = [
    {
      cap: (ctx) => optionCap(unit, modelGroupId, option, ctx),
      total: (effective) => countAt(effective, modelGroupId, option.id),
    },
    {
      cap: (ctx) => optionUnitMax(unit, modelGroupId, option, ctx),
      total: (effective) => unitTotal(unit, effective, option.id),
    },
  ];
  const group = modelGroup.wargearGroups?.find((g) => g.id === option.groupId);
  if (group !== undefined) {
    const options = optionsOf(modelGroup, group);
    limits.push({
      cap: (ctx) => groupCap(unit, modelGroupId, group, ctx),
      total: (effective) => groupTotal(effective, modelGroupId, options),
    });
  }
  return limits;
};

/**
 * After a click on a [Crucible] character (`before` and `after`: the stored picks around it):
 * takes off, one option at a time and until none is left, every pick a limit of which is now 0,
 * then the copies over a limit the click has lowered, last in data order first. It never takes a
 * pick the same click made, nor copies that were over a limit before the click (a saved army),
 * unless that limit is now 0. Nothing is refilled. Other units are left alone.
 */
export const dropImpossiblePicks = (
  unit: WargearSheet & Pick<Unit, 'crucible'>,
  composition: Record<string, number>,
  rawBefore: WargearCounts | undefined,
  rawAfter: WargearCounts | undefined
): PickRemoval => {
  const before = normalizeWargearCounts(rawBefore);
  const after = normalizeWargearCounts(rawAfter);
  if (unit.crucible !== true) return { picks: after, removed: [] };
  const effectiveBefore = effectiveWargear(unit, composition, before);
  const ctxBefore = ctxOf(composition, effectiveBefore);
  const lastFirst = groupEntries(unit)
    .filter(([modelGroupId]) => modelsOf(composition, modelGroupId) > 0)
    .flatMap(([modelGroupId, modelGroup]) =>
      modelGroup.availableOptions.map((option) => ({ modelGroupId, modelGroup, option }))
    )
    .reverse();

  /** The first option to take copies off in this state, and how many. */
  const next = (
    picks: WargearCounts | undefined,
    onlyDead: boolean
  ): { modelGroupId: string; option: WargearOption; count: number } | undefined => {
    const effective = effectiveWargear(unit, composition, picks);
    const ctx = ctxOf(composition, effective);
    for (const { modelGroupId, modelGroup, option } of lastFirst) {
      const made = Math.max(
        0,
        countAt(after, modelGroupId, option.id) - countAt(before, modelGroupId, option.id)
      );
      const removable = countAt(picks, modelGroupId, option.id) - made;
      if (removable <= 0) continue;
      for (const limit of limitsOn(unit, modelGroupId, modelGroup, option)) {
        const cap = limit.cap(ctx);
        if (cap === null) continue;
        if (cap === 0) return { modelGroupId, option, count: removable };
        if (onlyDead) continue;
        const was = limit.cap(ctxBefore);
        if (was !== null && cap >= was) continue;
        const overBefore = was === null ? 0 : Math.max(0, limit.total(effectiveBefore) - was);
        const over = limit.total(effective) - cap - overBefore;
        if (over > 0) return { modelGroupId, option, count: Math.min(over, removable) };
      }
    }
    return undefined;
  };

  let picks = after;
  const removed = new Set<string>();
  // Each turn lowers a stored count, so this ends.
  for (;;) {
    const found = next(picks, true) ?? next(picks, false);
    if (found === undefined) break;
    const { modelGroupId, option, count } = found;
    const left = countAt(picks, modelGroupId, option.id) - count;
    picks = withCount(picks, modelGroupId, option.id, left);
    removed.add(optionName(option));
  }
  return { picks, removed: Array.from(removed) };
};

// ---------------------------------------------------------------------------
// What the screen shows
// ---------------------------------------------------------------------------

export interface WargearOptionView {
  id: string;
  name: string;
  /** Effective copies: derived defaults plus stored picks. */
  count: number;
  canAdd: boolean;
  canRemove: boolean;
  /** Another option in the same group whose `add` reduces this option's count. */
  removeInsteadAdd?: string;
  /** Another option in the same `select` group whose `select` makes this option selectable. */
  selectFirst?: string;
  /** The price of one copy; only on a paid item. */
  points?: number;
}

export interface WargearSharedLimitView {
  name: string;
  count: number;
  max: number;
  /** Copies used outside this choice group toward the shared cap. */
  otherCount: number;
  /** Names of other choice groups in the same model group sharing this cap. */
  otherGroups: string[];
}

export interface WargearGroupView {
  id: string;
  name: string;
  /** `select`: a pick-one group on a single model (radio, or a checkbox for one option). `counter`: every other group. */
  kind: 'select' | 'counter';
  options: WargearOptionView[];
  /** Picks now, and the most the group allows now (`null`: no cap) and the fewest it requires. */
  total: number;
  limit: number | null;
  required: number;
  /** The group could be chosen from but its effective `max` is 0 now (a limit rule switched it off). */
  unavailable: boolean;
  /** Parent option id in the same ModelGroup when this group is nested inside a bundle option (task 21.23). */
  parentOptionId?: string;
  /** Shared cap spanning this choice group and at least one other group/option. */
  sharedLimit?: WargearSharedLimitView;
}

interface ModelGroupWargearView {
  id: string;
  name: string;
  models: number;
  /** The carried loadout, without the items a choice group stands in for (`replaces`). */
  defaultWargear: string[];
  groups: WargearGroupView[];
}

/** Copies of an equipped id one model of the group carries (`equippedCounts`, else 1). */
export const equippedCopies = (modelGroup: ModelGroup, id: string): number => {
  const n = ownEntry(modelGroup.equippedCounts, id);
  return n !== undefined && Number.isSafeInteger(n) && n >= 2 ? n : 1;
};

const loadoutNames = (modelGroup: ModelGroup): string[] => {
  const replaced = new Set<string>();
  (modelGroup.wargearGroups ?? []).forEach((group) =>
    (group.replaces ?? []).forEach((id) => replaced.add(id))
  );
  return modelGroup.equippedWargear
    .filter((id) => !replaced.has(id))
    .map((id) => {
      const name = ownEntry(modelGroup.wargearNames, id) ?? id.replace(/-/g, ' ');
      const copies = equippedCopies(modelGroup, id);
      return copies > 1 ? `${copies}x ${name}` : name;
    });
};

const sharedLimitFor = (
  unit: WargearSheet,
  modelGroupId: string,
  group: WargearChoiceGroup,
  options: WargearOption[],
  ctx: LimitContext,
  states: SharedLimitState[]
): WargearSharedLimitView | undefined => {
  if (unit.sharedLimits === undefined || unit.sharedLimits.length === 0) return undefined;
  const optionIds = new Set(options.map((o) => o.id));
  const modelGroup = ownEntry(unit.modelGroups, modelGroupId);
  for (let i = 0; i < unit.sharedLimits.length; i += 1) {
    const shared = unit.sharedLimits[i];
    const state = states[i];
    if (state === undefined || state.max === null) continue;
    const refs = shared.count.flatMap((c) => (c.kind === 'option' ? c.refs : []));
    const inThis = refs.filter((r) => r.modelGroupId === modelGroupId && optionIds.has(r.optionId));
    if (inThis.length === 0) continue;
    const others = refs.filter(
      (r) => r.modelGroupId !== modelGroupId || !optionIds.has(r.optionId)
    );
    if (others.length === 0 && !shared.count.some((c) => c.kind !== 'option')) continue;
    const thisCount = inThis.reduce(
      (sum, r) => sum + countAt(ctx.wargear, r.modelGroupId, r.optionId),
      0
    );
    const otherGroups = new Set<string>();
    others.forEach((r) => {
      if (r.modelGroupId !== modelGroupId) return;
      const opt = modelGroup?.availableOptions.find((o) => o.id === r.optionId);
      const otherGroup = modelGroup?.wargearGroups?.find((g) => g.id === opt?.groupId);
      if (otherGroup !== undefined && otherGroup.id !== group.id) {
        otherGroups.add(otherGroup.name);
      }
    });
    return {
      name: shared.name,
      count: state.count,
      max: state.max,
      otherCount: Math.max(0, state.count - thisCount),
      otherGroups: Array.from(otherGroups),
    };
  }
  return undefined;
};

/**
 * The wargear section as data: per ModelGroup that has models and has something to choose (a
 * ModelGroup with no choice groups and no options shows nothing). A choice group that can never
 * be chosen from (base `max` 0 and still 0) is left out; one a rule switched off is kept, marked
 * `unavailable`, so the user sees why it went. An option nobody can take (`max` 0 now, none
 * carried) is left out.
 */
export const getWargearView = (
  unit: WargearSheet,
  composition: Record<string, number>,
  rawPicks: WargearCounts | undefined
): ModelGroupWargearView[] => {
  const picks = normalizeWargearCounts(rawPicks);
  const effective = effectiveWargear(unit, composition, picks);
  const ctx = ctxOf(composition, effective);
  const sharedStates = evaluateSharedLimits(unit, ctx);
  const views: ModelGroupWargearView[] = [];
  groupEntries(unit).forEach(([modelGroupId, modelGroup]) => {
    const models = modelsOf(composition, modelGroupId);
    const choiceGroups = modelGroup.wargearGroups ?? [];
    if (models <= 0 || (choiceGroups.length === 0 && modelGroup.availableOptions.length === 0))
      return;
    const groups: WargearGroupView[] = [];
    choiceGroups.forEach((group) => {
      const options = optionsOf(modelGroup, group);
      const total = groupTotal(effective, modelGroupId, options);
      const limit = groupCap(unit, modelGroupId, group, ctx);
      const carriers = carrierCount(group, models, effective, modelGroupId);
      if (
        options.length === 0 ||
        (group.parentOptionId !== undefined && carriers === 0 && total === 0) ||
        (limit === 0 && total === 0 && group.max === 0)
      ) {
        return;
      }
      const selecting = group.max === 1 && carriers === 1;
      const views = options
        .filter(
          (option) =>
            optionCap(unit, modelGroupId, option, ctx) !== 0 ||
            countAt(effective, modelGroupId, option.id) > 0
        )
        .map((option): WargearOptionView => {
          const count = countAt(effective, modelGroupId, option.id);
          const change = (action: WargearAction): boolean =>
            !sameWargear(
              changeWargear(unit, composition, picks, modelGroupId, option.id, action),
              picks
            );
          const canAdd = change(selecting ? 'select' : 'add');
          const canRemove = change('remove');
          let removeInsteadAdd: string | undefined;
          if (!selecting && count > 0 && !canRemove) {
            for (const other of options) {
              if (other.id === option.id) continue;
              const next = changeWargear(unit, composition, picks, modelGroupId, other.id, 'add');
              if (
                !sameWargear(next, picks) &&
                countAt(effectiveWargear(unit, composition, next), modelGroupId, option.id) < count
              ) {
                removeInsteadAdd = optionName(other);
                break;
              }
            }
          }
          let selectFirst: string | undefined;
          if (selecting && count === 0 && !canAdd) {
            for (const other of options) {
              if (other.id === option.id) continue;
              const next = changeWargear(
                unit,
                composition,
                picks,
                modelGroupId,
                other.id,
                'select'
              );
              if (
                !sameWargear(next, picks) &&
                !sameWargear(
                  changeWargear(unit, composition, next, modelGroupId, option.id, 'select'),
                  next
                )
              ) {
                selectFirst = optionName(other);
                break;
              }
            }
          }
          const price = getItemPrice(unit, itemKeyOf(optionName(option)));
          return {
            id: option.id,
            name: optionName(option),
            count,
            canAdd,
            canRemove,
            ...(removeInsteadAdd === undefined ? {} : { removeInsteadAdd }),
            ...(selectFirst === undefined ? {} : { selectFirst }),
            ...(price === undefined ? {} : { points: price }),
          };
        });
      if (views.length === 0) return;
      const sharedLimit = sharedLimitFor(unit, modelGroupId, group, options, ctx, sharedStates);
      groups.push({
        id: group.id,
        name: group.name,
        kind: selecting ? 'select' : 'counter',
        options: views,
        total,
        limit,
        required: groupRequired(unit, modelGroupId, group, ctx),
        unavailable: limit === 0 && total === 0,
        ...(group.parentOptionId === undefined ? {} : { parentOptionId: group.parentOptionId }),
        ...(sharedLimit === undefined ? {} : { sharedLimit }),
      });
    });
    if (groups.length === 0) return;
    views.push({
      id: modelGroupId,
      name: modelGroup.name,
      models,
      defaultWargear: loadoutNames(modelGroup),
      groups,
    });
  });
  return views;
};
