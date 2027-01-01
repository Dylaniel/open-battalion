import type { Unit } from '@/types/army';
import { findModelType, getModelTypeTotals } from './modelTypes';
import type { TypeItemView, TypeView } from './typeWargear';
import { getUnitMinModels, getUnitModelCeiling, normalizeModelGroupComposition } from './unitUtils';
import type { WargearGroupView, WargearOptionView } from './wargearSelection';

/**
 * Short reasons for the unit screen's disabled buttons (task 8.04, design section 6), worded from
 * what a type view says: a button is disabled exactly when its click would change nothing, and
 * these say why in the broadest true terms. Pure, no React. `fixed` and `default` items have
 * their own reasons in `WargearItemRow` (the owner's Q1 and Q2 answers).
 */

export interface HeaderReasons {
  /** Why the header "+" is disabled; absent when it is enabled. */
  increase?: string;
  /** Why the header "-" is disabled; absent when it is enabled. */
  decrease?: string;
}

const sumOf = (counts: Record<string, number>): number =>
  Object.values(counts).reduce((sum, n) => sum + n, 0);

/**
 * The reasons for every type's disabled header buttons, by type id. "+": the unit is at its most
 * models (the largest priced tier), or the type is at its most; otherwise the engine refused it
 * (a limit or a choice stands in the way, a shared limit by name). "-": the unit or the type is at
 * its fewest; otherwise there is no smaller legal squad (a shared limit by name). An enabled
 * button has no entry.
 */
export const getHeaderReasons = (unit: Unit, views: TypeView[]): Record<string, HeaderReasons> => {
  const result: Record<string, HeaderReasons> = {};
  const total = sumOf(normalizeModelGroupComposition(unit, unit.composition));
  const ceiling = getUnitModelCeiling(unit);
  const floor = getUnitMinModels(unit);
  views.forEach((view) => {
    const reasons: HeaderReasons = {};
    const type = findModelType(unit, view.id);
    const totals = type === undefined ? undefined : getModelTypeTotals(unit, type);
    if (!view.canIncrease) {
      if (ceiling !== undefined && total >= ceiling) {
        reasons.increase =
          totals !== undefined && view.models < totals.min
            ? 'Remove another model first'
            : 'At the most models for this unit';
      } else if (totals !== undefined && view.models >= totals.max) {
        reasons.increase = 'At the most models of this type';
      } else {
        reasons.increase = view.increaseBlockedBy ?? "Can't add more with the current choices";
      }
    }
    if (!view.canDecrease) {
      if (totals !== undefined && view.models > totals.max && total <= floor) {
        reasons.decrease = 'Add another model or remove a weapon first';
      } else if (total <= floor || (totals !== undefined && view.models <= totals.min)) {
        reasons.decrease = 'At the fewest models';
      } else if (view.decreaseBlockedBy !== undefined) {
        reasons.decrease = view.decreaseBlockedBy;
      } else {
        reasons.decrease = "Can't remove more with the current choices";
      }
    }
    if (reasons.increase !== undefined || reasons.decrease !== undefined) result[view.id] = reasons;
  });
  return result;
};

/**
 * The reason an `option` or `label` item's button, or a traded default's (`TypeItemView.traded`), is
 * disabled, or `undefined` when it is enabled, or when none is needed (a "-" at 0). `fixed` items
 * and other `default` items return `undefined` here.
 */
export const getItemReason = (item: TypeItemView, button: 'add' | 'remove'): string | undefined => {
  const { traded, heldBy, removeBlockedBy } = item;
  if (item.itemClass !== 'option' && item.itemClass !== 'label' && traded === undefined) {
    return undefined;
  }
  if (button === 'add') {
    if (item.canAdd) return undefined;
    if (heldBy === undefined) return 'At its limit';
    return heldBy.takeOff === undefined
      ? 'Every model it could go on holds another item'
      : `Press "-" on ${heldBy.takeOff} first`;
  }
  if (item.canRemove || item.count === 0) return undefined;
  if (traded?.insteadAdd !== undefined) return `Add 1 ${traded.insteadAdd} instead`;
  if (removeBlockedBy?.takeOff !== undefined) {
    return `Press "-" on ${removeBlockedBy.takeOff} first`;
  }
  if (removeBlockedBy?.addFirst) return 'Add another weapon first';
  return "Can't remove with the current choices";
};

/**
 * The reason a choice-group option's control is disabled, or `undefined` when enabled or when no
 * reason is needed (a "-" at 0). Used by `WargearGroupOptionRow` for radio/checkbox and counter
 * rows.
 */
export const getGroupOptionReason = (
  group: WargearGroupView,
  option: WargearOptionView,
  button: 'select' | 'add' | 'remove'
): string | undefined => {
  if (group.unavailable) return 'Not available with the current choices';
  if (button === 'select') {
    if (option.count > 0 || option.canAdd) return undefined;
    const alt = group.options.find((o) => o !== option && o.count === 0 && o.canAdd);
    return alt !== undefined ? `Select ${alt.name} first` : 'At its limit';
  }
  if (button === 'add') {
    return option.canAdd ? undefined : 'At its limit';
  }
  if (option.canRemove || option.count === 0) return undefined;
  const alt = group.options.find((o) => o !== option && o.canAdd);
  if (alt !== undefined) {
    return group.limit !== null && group.required >= group.limit
      ? `Add 1 ${alt.name} instead`
      : 'Add another option first';
  }
  return group.total <= group.required
    ? 'At the minimum required'
    : "Can't remove with the current choices";
};

/**
 * A type no click can ever bring a model of: no models, no item counted, and its header "+"
 * disabled (Talonstrike Kill Team's Heavy Intercessor). The screen shows it dimmed, by name only.
 */
export const isUnavailableType = (view: TypeView): boolean =>
  view.models === 0 &&
  !view.canIncrease &&
  !view.canDecrease &&
  view.items.every((item) => item.count === 0);
