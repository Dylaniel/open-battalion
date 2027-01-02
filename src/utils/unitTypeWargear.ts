import type { Unit } from '../types/army';
import { itemKeyOf } from './itemPrice';
import { findModelType } from './modelTypes';
import { isResolvedUnit } from './resolveUnit';
import { buildItems, isTradedDefault } from './typeItems';
import { copiesGone, lostNames, namesGone, onceEach, removalNames } from './typeRemoval';
import type { LostSkip } from './typeRemoval';
import { getTypeWarnings } from './typeWarnings';
import {
  changeTypeCount,
  changeTypeItem,
  changeTypeWargear,
  getTypeViews,
  removeTypeModel,
} from './typeWargear';
import type { TypeState, TypeView } from './typeWargear';
import { buildUnitGearView, changeUnitWargear } from './unitGear';
import type { UnitGearGroupView } from './unitGear';
import { calculateUnitPoints, normalizeModelGroupComposition } from './unitUtils';
import {
  dropImpossiblePicks,
  effectiveWargear,
  normalizeWargearCounts,
  sameWargear,
} from './wargearSelection';
import type { WargearAction, WargearCounts } from './wargearSelection';

/**
 * The type screen over an army unit (task 8.03): the unit's own (normalised) composition and
 * stored picks go in, a new unit comes out. Every function leaves a `missingDatasheet` stand-in
 * and a unit without `modelGroups` as it is (the same object, empty views). The semantics are in
 * `typeWargear.ts`.
 *
 * Every click says what it took away (task 21.93) through `onRemoved`: the chosen weapons that
 * left with a removed model, and the picks a limit took off (`lostNames`). Not named: what the
 * click itself takes or replaces, and a removed model's starting gear. On a [Crucible] character
 * a click also takes off the picks it made impossible (`dropImpossiblePicks`). No click function
 * takes a result of `resolveUnit`: it is for drawing only.
 */

const usable = (unit: Unit): boolean =>
  unit.missingDatasheet !== true && unit.modelGroups !== undefined;

/** Whether a click may write to the unit. */
const writable = (unit: Unit): boolean => usable(unit) && !isResolvedUnit(unit);

/** Exact copy counts removed by key (`itemKeyOf`), per bucket. */
export interface RemovalCounts {
  takenOff: Record<string, number>;
  withModel: Record<string, number>;
}

/**
 * Told what a click took away: the picks a limit took off, and the weapons that left with a
 * removed model. Not called when it took nothing.
 */
export type OnPicksRemoved = (
  takenOff: string[],
  withModel: string[],
  counts?: RemovalCounts
) => void;

/** What a click took away, as `OnPicksRemoved` told it. */
export interface RemovedPicks {
  takenOff: string[];
  withModel: string[];
  counts?: RemovalCounts;
}

export const NOTHING_REMOVED: RemovedPicks = { takenOff: [], withModel: [] };

/**
 * What the screen's line tells after a click: the click's own losses when it was accepted and took
 * something, else the standing ones, which stay until dismissed or the unit is left.
 */
export const nextRemovedPicks = (
  standing: RemovedPicks,
  said: RemovedPicks,
  accepted: boolean
): RemovedPicks =>
  accepted && (said.takenOff.length > 0 || said.withModel.length > 0) ? said : standing;

const accumulateCounts = (
  target: Map<string, { name: string; count: number }>,
  names: readonly string[],
  counts?: Readonly<Record<string, number>>
): void => {
  const seenOwned = new Set<string>();
  names.forEach((name) => {
    const key = itemKeyOf(name);
    let add = 1;
    if (counts !== undefined && Object.prototype.hasOwnProperty.call(counts, key)) {
      if (seenOwned.has(key)) return;
      seenOwned.add(key);
      const count = counts[key];
      if (!Number.isSafeInteger(count) || count <= 0) return;
      add = count;
    }
    const existing = target.get(key);
    if (existing !== undefined) existing.count += add;
    else target.set(key, { name, count: add });
  });
};

const formatList = (entries: Map<string, { name: string; count: number }>): string =>
  Array.from(entries.values())
    .map(({ name, count }) => (count > 1 ? `${name} (${count})` : name))
    .join(', ');

/** The line the unit screen shows for what a click took away, or `null` for nothing. */
export const describeRemovedPicks = (
  takenOff: readonly string[],
  withModel: readonly string[] = [],
  counts?: RemovalCounts
): string | null => {
  const modelMap = new Map<string, { name: string; count: number }>();
  const limitMap = new Map<string, { name: string; count: number }>();
  accumulateCounts(modelMap, withModel, counts?.withModel);
  accumulateCounts(limitMap, takenOff, counts?.takenOff);
  if (modelMap.size === 0 && limitMap.size === 0) return null;
  const overlaps = Array.from(modelMap.keys()).some((key) => limitMap.has(key));
  if (overlaps) {
    const combined = new Map<string, { name: string; count: number }>();
    modelMap.forEach((value, key) => combined.set(key, { ...value }));
    limitMap.forEach((value, key) => {
      const existing = combined.get(key);
      if (existing !== undefined) existing.count += value.count;
      else combined.set(key, { ...value });
    });
    return `Removed: ${formatList(combined)}.`;
  }
  const lines: string[] = [];
  if (modelMap.size > 0) lines.push(`Removed with the model: ${formatList(modelMap)}.`);
  if (limitMap.size > 0) lines.push(`Removed, no longer possible: ${formatList(limitMap)}.`);
  return lines.join(' ');
};

const stateOf = (unit: Unit): TypeState => ({
  composition: normalizeModelGroupComposition(unit, unit.composition),
  wargear: normalizeWargearCounts(unit.wargear),
});

/** Whether normalized `a` matches raw stored `b` (rejecting `null`, strings, and arrays as unequal to `undefined`). */
const sameStoredWargear = (a: WargearCounts | undefined, b: unknown): boolean =>
  a === b ||
  (b !== null && typeof b === 'object' && !Array.isArray(b) && sameWargear(a, b as WargearCounts));

/** The unit screen by model type (`getTypeViews`); empty for a stand-in or a unit without model groups. */
export const getUnitTypeView = (unit: Unit, typeId?: string): TypeView[] => {
  if (!usable(unit)) return [];
  const state = stateOf(unit);
  return getTypeViews(unit, state.composition, state.wargear, typeId);
};

/** What is over a limit or still to choose, in sentences that name the type (`getTypeWarnings`). */
export const getUnitTypeWarnings = (unit: Unit): string[] => {
  if (!usable(unit)) return [];
  const state = stateOf(unit);
  return getTypeWarnings(unit, state.composition, state.wargear);
};

/** What a click took away, by the state it led to. */
interface Lost {
  /** The model type the click was on: what the others lose is named whatever the unit's total. */
  typeId: string;
  takenOff: (after: TypeState) => string[];
  /** A header "-": the state with only the leaving model and its gear gone (`removalNames`). */
  left?: TypeState;
}

/**
 * The unit after the click, or the same object when the click changed nothing. `wargear` and
 * `unitWargear` are left off the unit when nothing is stored. Every changed unit is repriced
 * (`calculateUnitPoints`): the tier follows the composition, and paid wargear follows what the
 * unit now carries.
 */
const withState = (
  unit: Unit,
  before: TypeState,
  after: TypeState,
  lost: Lost,
  onRemoved?: OnPicksRemoved
): Unit => {
  if (after === before) return unit;
  const { picks, removed } = dropImpossiblePicks(
    unit,
    after.composition,
    before.wargear,
    after.wargear
  );
  const updated: Unit = { ...unit, composition: after.composition };
  if (picks === undefined) delete updated.wargear;
  else updated.wargear = picks;
  const gear = after.unitWargear;
  if (gear !== undefined) {
    if (Object.keys(gear).length === 0) delete updated.unitWargear;
    else updated.unitWargear = gear;
  }
  if (
    gear === undefined &&
    sameStoredWargear(picks, unit.wargear) &&
    sameComposition(unit, after)
  ) {
    return unit;
  }
  updated.totalPoints = calculateUnitPoints(updated, updated.selectedOptions);
  if (onRemoved !== undefined) {
    const had = { ...unit, composition: before.composition };
    const told = (): RemovedPicks => {
      if (lost.left !== undefined) {
        const names = removalNames(had, lost.left, updated, lost.typeId);
        const leftUnit: Unit = {
          ...had,
          composition: lost.left.composition,
          wargear: lost.left.wargear,
          ...(lost.left.unitWargear === undefined ? {} : { unitWargear: lost.left.unitWargear }),
        };
        const modelCounts = copiesGone(names.withModel, had, leftUnit);
        const limitCounts = copiesGone(names.takenOff, leftUnit, updated);
        return {
          ...names,
          counts: {
            withModel: Object.fromEntries(
              names.withModel.map((name, i) => [itemKeyOf(name), modelCounts[i]])
            ),
            takenOff: Object.fromEntries(
              names.takenOff.map((name, i) => [itemKeyOf(name), limitCounts[i]])
            ),
          },
        };
      }
      const final = { ...after, wargear: picks };
      const elsewhere = lostNames(unit, before, final, { typeId: lost.typeId });
      const names = onceEach(lost.takenOff(after).concat(removed));
      const takenOff = namesGone(names, had, updated, elsewhere);
      const limitCounts = copiesGone(takenOff, had, updated);
      return {
        withModel: [],
        takenOff,
        counts: {
          withModel: {},
          takenOff: Object.fromEntries(
            takenOff.map((name, i) => [itemKeyOf(name), limitCounts[i]])
          ),
        },
      };
    };
    const { takenOff, withModel, counts } = told();
    if (takenOff.length > 0 || withModel.length > 0) onRemoved(takenOff, withModel, counts);
  }
  return updated;
};

const sameComposition = (unit: Unit, after: TypeState): boolean =>
  JSON.stringify(normalizeModelGroupComposition(unit, unit.composition)) ===
  JSON.stringify(after.composition);

/**
 * What an item click is for, and so is not named: the item itself and, on a traded default, the
 * defaults it is traded with.
 */
const itemSkip = (unit: Unit, typeId: string, itemKey: string): LostSkip => {
  const type = findModelType(unit, typeId);
  const items = type === undefined ? [] : buildItems(unit, type);
  const clicked = items.find((item) => item.key === itemKey);
  const traded =
    clicked !== undefined && isTradedDefault(clicked) ? items.filter(isTradedDefault) : [];
  return { typeId, keys: new Set([itemKey, ...traded.map((item) => item.key)]) };
};

/**
 * What a pick on a one-model type is for, and so is not named: the option clicked and, when a
 * pick replaces the others (a radio choice, or a full counter group), its whole choice group.
 */
const optionSkip = (
  unit: Unit,
  typeId: string,
  optionId: string,
  action: WargearAction
): LostSkip => {
  const member = findModelType(unit, typeId)?.members[0];
  const clicked = member?.availableOptions.find((o) => o.id === optionId);
  if (member === undefined || clicked === undefined) return {};
  const replaced =
    action === 'remove' || clicked.groupId === undefined
      ? [clicked]
      : member.availableOptions.filter((o) => o.groupId === clicked.groupId);
  return { typeId, keys: new Set(replaced.map((o) => itemKeyOf(o.name ?? o.description))) };
};

/** One item "+" or "-" on a multi-model type (`changeTypeItem`): moves a model, never changes the model count. */
export const applyTypeItemChange = (
  unit: Unit,
  typeId: string,
  itemKey: string,
  action: 'add' | 'remove',
  onRemoved?: OnPicksRemoved
): Unit => {
  if (!writable(unit)) return unit;
  const before = stateOf(unit);
  const after = changeTypeItem(unit, before, typeId, itemKey, action);
  const takenOff = (to: TypeState): string[] =>
    lostNames(unit, before, to, itemSkip(unit, typeId, itemKey));
  return withState(unit, before, after, { typeId, takenOff }, onRemoved);
};

/** The header "+" (1) or "-" (-1) of a type (`changeTypeCount`): the only click that changes the model count. */
export const applyTypeCountChange = (
  unit: Unit,
  typeId: string,
  delta: number,
  onRemoved?: OnPicksRemoved
): Unit => {
  if (!writable(unit)) return unit;
  const before = stateOf(unit);
  if (delta !== -1) {
    const after = changeTypeCount(unit, before, typeId, delta);
    // A "+" that swapped make-ups (`Unit.modelSwap`) takes models away too: what they held went
    // with them, as on a "-".
    const swapped = Object.entries(before.composition).some(
      ([groupId, n]) => (after.composition[groupId] ?? 0) < n
    );
    return withState(
      unit,
      before,
      after,
      {
        typeId,
        takenOff: (to) => lostNames(unit, before, to),
        ...(swapped ? { left: after } : {}),
      },
      onRemoved
    );
  }
  const removal = removeTypeModel(unit, before, typeId);
  if (removal === undefined) return unit;
  const lost: Lost = { typeId, left: removal.left, takenOff: () => [] };
  return withState(unit, before, removal.state, lost, onRemoved);
};

/** A pick on a one-model type (`changeTypeWargear`: `add`, `remove` or `select`). */
export const applyTypeWargearChange = (
  unit: Unit,
  typeId: string,
  optionId: string,
  action: WargearAction,
  onRemoved?: OnPicksRemoved
): Unit => {
  if (!writable(unit)) return unit;
  const before = stateOf(unit);
  const after = changeTypeWargear(unit, before, typeId, optionId, action);
  const takenOff = (to: TypeState): string[] =>
    lostNames(unit, before, to, optionSkip(unit, typeId, optionId, action));
  return withState(unit, before, after, { typeId, takenOff }, onRemoved);
};

/** Unit-level gear and keyword choice views (`buildUnitGearView`); empty for a stand-in or unit without modelGroups. */
export const getUnitGearView = (unit: Unit): UnitGearGroupView[] => {
  if (!usable(unit)) return [];
  const state = stateOf(unit);
  return buildUnitGearView(
    unit,
    state.composition,
    effectiveWargear(unit, state.composition, state.wargear)
  );
};

/** Applies one unit-level gear or keyword pick (`changeUnitWargear`), repricing `totalPoints`. */
export const applyUnitGearChange = (unit: Unit, optionId: string, action: WargearAction): Unit => {
  if (!writable(unit)) return unit;
  const state = stateOf(unit);
  const modelWargear = effectiveWargear(unit, state.composition, state.wargear);
  const next = changeUnitWargear(
    unit,
    state.composition,
    unit.unitWargear,
    optionId,
    action,
    modelWargear
  );
  if (next === unit.unitWargear) return unit;
  const updated: Unit = { ...unit };
  if (next === undefined) delete updated.unitWargear;
  else updated.unitWargear = next;
  updated.totalPoints = calculateUnitPoints(updated, updated.selectedOptions);
  return updated;
};
