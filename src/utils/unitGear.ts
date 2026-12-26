/**
 * Unit-level wargear and keyword choices (`Unit.unitWargearGroups`, `Unit.unitWargearOptions`,
 * `Unit.unitWargear`; task 21.22). Pure functions over unit-scoped options whose bounds and caps
 * apply once per unit rather than per model. Never imports `unitUtils.ts` so pricing and findings
 * can share this module without cycles.
 */

import type { Unit, WargearChoiceGroup, WargearOption } from '@/types/army';
import { getItemPrice, itemKeyOf } from './itemPrice';
import {
  countValue,
  effectiveUnitGroupBounds,
  effectiveUnitOptionLimits,
  ownEntry,
} from './wargearLimits';
import type { LimitContext } from './wargearLimits';
import { defaultCopies } from './wargearSelection';
import type {
  WargearAction,
  WargearCounts,
  WargearGroupView,
  WargearOptionView,
} from './wargearSelection';

export type UnitGearSheet = Pick<
  Unit,
  'modelGroups' | 'unitWargearGroups' | 'unitWargearOptions' | 'wargearPoints'
>;

export interface UnitGearGroupView extends WargearGroupView {
  choiceKind?: 'gear' | 'keyword';
}

export type UnitGearFinding =
  | { kind: 'unitGearChoose'; choiceGroupId: string; missing: number }
  | { kind: 'unitGearGroupOver'; choiceGroupId: string; total: number; limit: number }
  | { kind: 'unitGearOptionOver'; optionId: string; count: number; limit: number };

const unitGroupsOf = (unit: UnitGearSheet): WargearChoiceGroup[] => unit.unitWargearGroups ?? [];
const unitOptionsListOf = (unit: UnitGearSheet): WargearOption[] => unit.unitWargearOptions ?? [];
const optionsOfGroup = (unit: UnitGearSheet, group: WargearChoiceGroup): WargearOption[] =>
  unitOptionsListOf(unit).filter((option) => option.groupId === group.id);
const optionLabel = (option: WargearOption): string => option.name ?? option.description;

/** Stored count for one unit-level option id (0 when absent or invalid). */
export const unitGearCountAt = (
  picks: Record<string, number> | undefined,
  optionId: string
): number => Math.floor(countValue(ownEntry(picks, optionId)));

const defaultsPerUnit = (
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

const isFilledByUnitDefaults = (group: WargearChoiceGroup, options: WargearOption[]): boolean => {
  if (group.defaultOptionIds.length === 0 || group.perModels !== undefined) return false;
  if ((group.limitModifiers ?? []).some((m) => m.field === 'max')) return false;
  let held = 0;
  defaultsPerUnit(group, options).forEach((n) => (held += n));
  return group.max === held;
};

interface DefaultSlot {
  id: string;
  derived: number;
  picked: number;
}

const defaultSlots = (
  group: WargearChoiceGroup,
  options: WargearOption[],
  picks: Record<string, number> | undefined
): DefaultSlot[] => {
  const slots: DefaultSlot[] = [];
  defaultsPerUnit(group, options).forEach((each, id) => {
    slots.push({ id, derived: each, picked: unitGearCountAt(picks, id) });
  });
  let displaced = options
    .filter((option) => !group.defaultOptionIds.includes(option.id))
    .reduce((sum, option) => sum + unitGearCountAt(picks, option.id), 0);
  const filled = isFilledByUnitDefaults(group, options);
  if (filled) {
    let free = Math.max(0, (group.max ?? 0) - displaced);
    slots.forEach((slot) => {
      slot.picked = Math.min(slot.picked, free);
      free -= slot.picked;
    });
  }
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

const choiceCounts = (
  group: WargearChoiceGroup,
  options: WargearOption[],
  picks: Record<string, number> | undefined
): Map<string, number> => {
  const counts = new Map<string, number>();
  options.forEach((option) => counts.set(option.id, unitGearCountAt(picks, option.id)));
  defaultSlots(group, options, picks).forEach((slot) =>
    counts.set(slot.id, slot.derived + slot.picked)
  );
  return counts;
};

/** Effective unit-level gear counts: derived defaults plus stored picks, per option id. */
export const effectiveUnitWargear = (
  unit: UnitGearSheet,
  picks: Record<string, number> | undefined
): Record<string, number> => {
  const counts: Record<string, number> = {};
  const seen = new Set<string>();
  unitGroupsOf(unit).forEach((group) => {
    const options = optionsOfGroup(unit, group);
    choiceCounts(group, options, picks).forEach((count, optionId) => {
      seen.add(optionId);
      if (count > 0) counts[optionId] = count;
    });
  });
  unitOptionsListOf(unit).forEach((option) => {
    if (seen.has(option.id)) return;
    const count = unitGearCountAt(picks, option.id);
    if (count > 0) counts[option.id] = count;
  });
  return counts;
};

const withUnitCount = (
  picks: Record<string, number> | undefined,
  optionId: string,
  count: number
): Record<string, number> | undefined => {
  const next: Record<string, number> = picks === undefined ? {} : { ...picks };
  const whole = Math.floor(countValue(count));
  if (whole <= 0) delete next[optionId];
  else next[optionId] = whole;
  return Object.keys(next).length > 0 ? next : undefined;
};

const sameUnitGear = (
  a: Record<string, number> | undefined,
  b: Record<string, number> | undefined
): boolean => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

const sameChoice = (a: Map<string, number>, b: Map<string, number>): boolean =>
  a.size === b.size && Array.from(a).every(([id, count]) => b.get(id) === count);

const leanUnitDefaults = (
  group: WargearChoiceGroup,
  options: WargearOption[],
  picks: Record<string, number> | undefined
): Record<string, number> | undefined => {
  let result = picks;
  const target = choiceCounts(group, options, picks);
  const defaults = defaultsPerUnit(group, options);
  const byId = new Map<string, number>();
  defaults.forEach((n, id) => byId.set(id, n));
  defaults.forEach((_, id) => {
    result = withUnitCount(result, id, 0);
  });
  const base = choiceCounts(group, options, result);
  defaults.forEach((_, id) => {
    const need = (target.get(id) ?? 0) - (base.get(id) ?? 0);
    if (need > 0) result = withUnitCount(result, id, need);
  });
  const after = choiceCounts(group, options, result);
  if (sameChoice(target, after)) return result;
  defaults.forEach((_, id) => {
    const diff = (target.get(id) ?? 0) - (after.get(id) ?? 0);
    if (diff > 0) {
      result = withUnitCount(result, id, unitGearCountAt(result, id) + diff);
    }
  });
  return result;
};

const raiseDefault = (
  group: WargearChoiceGroup,
  options: WargearOption[],
  picks: Record<string, number> | undefined,
  optionId: string
): Record<string, number> | undefined => {
  const before = choiceCounts(group, options, picks);
  const next = options
    .filter((option) => option.id !== optionId && unitGearCountAt(picks, option.id) > 0)
    .reduce<
      Record<string, number> | undefined
    >((acc, option) => withUnitCount(acc, option.id, unitGearCountAt(acc, option.id) - 1), picks);
  const after = choiceCounts(group, options, next);
  if ((after.get(optionId) ?? 0) > (before.get(optionId) ?? 0)) return next;
  return withUnitCount(picks, optionId, unitGearCountAt(picks, optionId) + 1);
};

/** Drops stored picks on filled-by-default unit groups that merely repeat the defaults. */
export const stripRedundantUnitDefaults = (
  unit: UnitGearSheet,
  picks: Record<string, number> | undefined
): Record<string, number> | undefined => {
  if (picks === undefined) return undefined;
  let result: Record<string, number> | undefined = picks;
  unitGroupsOf(unit).forEach((group) => {
    const options = optionsOfGroup(unit, group);
    if (isFilledByUnitDefaults(group, options)) {
      result = leanUnitDefaults(group, options, result);
    }
  });
  return result;
};

const groupTotal = (effective: Record<string, number>, options: WargearOption[]): number =>
  options.reduce((sum, option) => sum + countValue(ownEntry(effective, option.id)), 0);

const optionCombinedCap = (
  unit: UnitGearSheet,
  optionId: string,
  ctx: LimitContext
): number | null => {
  const limits = effectiveUnitOptionLimits(unit, optionId, ctx);
  if (limits === undefined) return null;
  if (limits.max !== null && limits.unitMax !== null) return Math.min(limits.max, limits.unitMax);
  return limits.max ?? limits.unitMax;
};

/**
 * Applies one unit-level click (`add`, `remove`, `select`). Returns `picks` (`===`) when refused.
 */
export const changeUnitWargear = (
  unit: UnitGearSheet,
  composition: Record<string, number>,
  picks: Record<string, number> | undefined,
  optionId: string,
  action: WargearAction,
  modelWargear: WargearCounts = {}
): Record<string, number> | undefined => {
  const option = unitOptionsListOf(unit).find((o) => o.id === optionId);
  if (option === undefined) return picks;
  const stored = unitGearCountAt(picks, optionId);
  const group = unitGroupsOf(unit).find((g) => g.id === option.groupId);
  const options = group === undefined ? [] : optionsOfGroup(unit, group);
  const filled = group !== undefined && isFilledByUnitDefaults(group, options);

  let next: Record<string, number> | undefined;
  if (action === 'remove') {
    if (stored <= 0) return picks;
    next = withUnitCount(picks, optionId, stored - 1);
  } else if (action === 'select' && group !== undefined) {
    let cleared = picks;
    options.forEach((o) => {
      cleared = withUnitCount(cleared, o.id, 0);
    });
    next = group.defaultOptionIds.includes(optionId)
      ? cleared
      : withUnitCount(cleared, optionId, 1);
  } else if (action === 'select') {
    next = stored > 0 ? picks : withUnitCount(picks, optionId, 1);
  } else {
    next = withUnitCount(picks, optionId, stored + 1);
    if (filled && group !== undefined && group.defaultOptionIds.includes(optionId)) {
      const count = (p: Record<string, number> | undefined): number =>
        choiceCounts(group, options, p).get(optionId) ?? 0;
      if (count(next) <= count(picks)) {
        next = raiseDefault(group, options, picks, optionId);
      }
    }
  }
  if (sameUnitGear(next, picks)) return picks;
  if (
    filled &&
    group !== undefined &&
    sameChoice(choiceCounts(group, options, picks), choiceCounts(group, options, next))
  ) {
    return picks;
  }
  const result = (): Record<string, number> | undefined =>
    filled && group !== undefined ? leanUnitDefaults(group, options, next) : next;
  if (action === 'remove') return result();

  const ctx: LimitContext = { composition, wargear: modelWargear };
  const after = effectiveUnitWargear(unit, next);
  if (group !== undefined) {
    const cap = effectiveUnitGroupBounds(unit, group.id, ctx)?.max ?? null;
    if (cap !== null && groupTotal(after, options) > cap) return picks;
  }
  const ownCap = optionCombinedCap(unit, optionId, ctx);
  if (ownCap !== null && countValue(ownEntry(after, optionId)) > ownCap) return picks;
  return result();
};

/** View models for `unitWargearGroups` in the current composition and state. */
export const buildUnitGearView = (
  unit: UnitGearSheet & Pick<Unit, 'unitWargear'>,
  composition: Record<string, number>,
  modelWargear: WargearCounts = {}
): UnitGearGroupView[] => {
  const picks = unit.unitWargear;
  const effective = effectiveUnitWargear(unit, picks);
  const ctx: LimitContext = { composition, wargear: modelWargear };
  const views: UnitGearGroupView[] = [];
  unitGroupsOf(unit).forEach((group) => {
    const options = optionsOfGroup(unit, group);
    if (options.length === 0) return;
    const total = groupTotal(effective, options);
    const bounds = effectiveUnitGroupBounds(unit, group.id, ctx);
    const limit = bounds === undefined ? group.max : bounds.max;
    const required = bounds === undefined ? group.min : bounds.min;
    if (limit === 0 && total === 0 && group.max === 0) return;

    const activeOptions = options.filter((option) => {
      const cap = optionCombinedCap(unit, option.id, ctx);
      const count = countValue(ownEntry(effective, option.id));
      return cap !== 0 || count > 0 || options.length === 1;
    });
    if (activeOptions.length === 0) return;

    const kind: 'select' | 'counter' =
      (limit !== null && limit > 1) || group.max === null || group.max > 1 ? 'counter' : 'select';
    const optionViews: WargearOptionView[] = activeOptions.map((option) => {
      const can = (action: WargearAction): boolean =>
        !sameUnitGear(
          changeUnitWargear(unit, composition, picks, option.id, action, modelWargear),
          picks
        );
      const price = getItemPrice(unit, itemKeyOf(optionLabel(option)));
      return {
        id: option.id,
        name: optionLabel(option),
        count: countValue(ownEntry(effective, option.id)),
        canAdd: can(kind === 'select' ? 'select' : 'add'),
        canRemove: can('remove'),
        ...(price === undefined ? {} : { points: price }),
      };
    });
    const allBlocked = activeOptions.every(
      (option) =>
        optionCombinedCap(unit, option.id, ctx) === 0 &&
        countValue(ownEntry(effective, option.id)) === 0
    );
    views.push({
      id: group.id,
      name: group.name,
      kind,
      options: optionViews,
      total,
      limit,
      required,
      unavailable: (limit === 0 || allBlocked) && total === 0,
      ...(group.choiceKind === undefined ? {} : { choiceKind: group.choiceKind }),
    });
  });
  return views;
};

/** Collects unit-level gear findings (`unitGearChoose`, `unitGearGroupOver`, `unitGearOptionOver`). */
export const collectUnitGearFindings = (
  unit: UnitGearSheet,
  composition: Record<string, number>,
  modelWargear: WargearCounts,
  unitPicks: Record<string, number> | undefined
): UnitGearFinding[] => {
  if (unitGroupsOf(unit).length === 0 && unitOptionsListOf(unit).length === 0) return [];
  const effective = effectiveUnitWargear(unit, unitPicks);
  const ctx: LimitContext = { composition, wargear: modelWargear };
  const findings: UnitGearFinding[] = [];
  unitGroupsOf(unit).forEach((group) => {
    const options = optionsOfGroup(unit, group);
    const total = groupTotal(effective, options);
    const bounds = effectiveUnitGroupBounds(unit, group.id, ctx);
    const required = bounds === undefined ? group.min : bounds.min;
    const limit = bounds === undefined ? group.max : bounds.max;
    if (total < required) {
      findings.push({
        kind: 'unitGearChoose',
        choiceGroupId: group.id,
        missing: required - total,
      });
    }
    if (limit !== null && total > limit) {
      findings.push({
        kind: 'unitGearGroupOver',
        choiceGroupId: group.id,
        total,
        limit,
      });
    }
  });
  unitOptionsListOf(unit).forEach((option) => {
    const count = countValue(ownEntry(effective, option.id));
    if (count === 0) return;
    const cap = optionCombinedCap(unit, option.id, ctx);
    if (cap !== null && count > cap) {
      findings.push({
        kind: 'unitGearOptionOver',
        optionId: option.id,
        count,
        limit: cap,
      });
    }
  });
  return findings;
};

const chooseLabel = (groupName: string): string => {
  const lower = groupName.trim().toLowerCase();
  if (/^[aeiou]/.test(lower) && !lower.endsWith('s')) return `an ${lower}`;
  return lower.endsWith('s') ? lower : `a ${lower}`;
};

/** Formats one unit-level gear finding as a warning sentence matching `print-walks.mjs`. */
export const formatUnitGearWarning = (unit: UnitGearSheet, finding: UnitGearFinding): string => {
  switch (finding.kind) {
    case 'unitGearChoose': {
      const group = unitGroupsOf(unit).find((g) => g.id === finding.choiceGroupId);
      const label =
        group?.choiceKind === 'keyword' || group?.id === 'allegiance'
          ? 'an allegiance'
          : chooseLabel(group?.name ?? finding.choiceGroupId);
      return finding.missing > 1 ? `Choose ${label} (${finding.missing} more)` : `Choose ${label}`;
    }
    case 'unitGearGroupOver': {
      const group = unitGroupsOf(unit).find((g) => g.id === finding.choiceGroupId);
      return `Unit: ${group?.name ?? finding.choiceGroupId} has ${finding.total} chosen, over its limit of ${finding.limit}`;
    }
    case 'unitGearOptionOver': {
      const option = unitOptionsListOf(unit).find((o) => o.id === finding.optionId);
      return `Unit: ${option === undefined ? finding.optionId : optionLabel(option)} ${finding.count}, over its limit of ${finding.limit}`;
    }
  }
};

/** Returns unit-level gear warnings for `unit` given an optional normalised `composition`. */
export const getUnitGearWarnings = (
  unit: UnitGearSheet & Pick<Unit, 'composition' | 'unitWargear' | 'missingDatasheet'>,
  composition: Record<string, number> = unit.composition ?? {},
  modelWargear: WargearCounts = {}
): string[] => {
  if (unit.missingDatasheet === true) return [];
  return collectUnitGearFindings(unit, composition, modelWargear, unit.unitWargear).map((f) =>
    formatUnitGearWarning(unit, f)
  );
};
