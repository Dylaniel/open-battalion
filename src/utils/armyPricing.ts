import type { Army, CopyPointBracket, Unit } from '../types/army';
import { CATEGORIES } from './armyDefinitions';
import { calculateUnitPoints, getSafeUnitPoints, getUnitPickerPrice } from './unitUtils';

/**
 * Army-context scaling duplicate-unit pricing (11th edition, task 28.40).
 *
 * Units with `copyPointTiers` change price based on which copy (1st, 2nd, ...) they are of their
 * datasheet in the army. Ordinals are assigned 1-based strictly in roster order (`CATEGORIES`
 * order, skipping `missingDatasheet` stubs) and are never auto-optimized (owner decision
 * 2026-12-21 Q7).
 *
 * Units without `copyPointTiers` (all 10th-edition units) are left untouched so their prices and
 * object references remain identical.
 */

/** Per-army copy ordinal lookup and total copy counts keyed by `getDatasheetCopyKey`. */
export interface ArmyCopyOrdinals {
  copyIndexById: Map<string, number>;
  copyCountByKey: Map<string, number>;
}

/** Stable datasheet identity key for counting copies across an army. */
export const getDatasheetCopyKey = (unit: Pick<Unit, 'id' | 'datasheetId'>): string =>
  unit.datasheetId ?? unit.id;

const hasCopyPointTiers = (unit: Unit): boolean =>
  Array.isArray(unit.copyPointTiers) && unit.copyPointTiers.length > 0;

/** Valid positive enhancement cost for a unit, else 0. */
export const getEnhancementPoints = (
  unit: Pick<Unit, 'enhancement' | 'missingDatasheet'>
): number => {
  if (unit.missingDatasheet === true) return 0;
  const pts = unit.enhancement?.points;
  return typeof pts === 'number' && Number.isFinite(pts) && pts > 0 ? pts : 0;
};

/**
 * Finds the `CopyPointBracket` matching `copyOrdinal` (1-based) in `unit.copyPointTiers`.
 * Supports bounded (`minCopy..maxCopy`) and unbounded (`minCopy+`) brackets across all MFM
 * patterns (`1st/2nd+`, `1st-2nd/3rd+`, `1st-3rd/4th+`).
 *
 * When all brackets are bounded and `copyOrdinal` exceeds every `maxCopy`, falls back to the
 * bracket with the largest `minCopy`. Returns `undefined` when `copyPointTiers` is absent/empty
 * or when no bracket matches (e.g. `copyOrdinal < 1` or an interior gap).
 */
export const getCopyPointBracket = (
  unit: Unit,
  copyOrdinal: number
): CopyPointBracket | undefined => {
  const brackets = unit.copyPointTiers;
  if (!Array.isArray(brackets) || brackets.length === 0) return undefined;
  if (!Number.isFinite(copyOrdinal)) return undefined;

  for (const bracket of brackets) {
    if (
      bracket.minCopy <= copyOrdinal &&
      (bracket.maxCopy === undefined || copyOrdinal <= bracket.maxCopy)
    ) {
      return bracket;
    }
  }

  let allBounded = true;
  let highestMin = brackets[0];
  for (const bracket of brackets) {
    if (bracket.maxCopy === undefined || copyOrdinal <= bracket.maxCopy) {
      allBounded = false;
      break;
    }
    if (bracket.minCopy > highestMin.minCopy) {
      highestMin = bracket;
    }
  }

  return allBounded ? highestMin : undefined;
};

/**
 * Assigns 1-based copy ordinals across `CATEGORIES` in roster order, skipping
 * `missingDatasheet === true` stubs.
 */
export const getUnitCopyOrdinals = (army: Army): ArmyCopyOrdinals => {
  const copyIndexById = new Map<string, number>();
  const copyCountByKey = new Map<string, number>();

  for (const category of CATEGORIES) {
    const units = army[category];
    if (!Array.isArray(units)) continue;
    for (const unit of units) {
      if (unit.missingDatasheet === true) continue;
      const key = getDatasheetCopyKey(unit);
      const copyOrdinal = (copyCountByKey.get(key) ?? 0) + 1;
      copyCountByKey.set(key, copyOrdinal);
      copyIndexById.set(unit.id, copyOrdinal);
    }
  }

  return { copyIndexById, copyCountByKey };
};

/**
 * Computes the 1-based ordinal and matching bracket that adding one more copy of `unit` to
 * `army` would receive.
 */
export const getNextCopyBracket = (
  unit: Unit,
  army: Army
): { nextCopy: number; bracket: CopyPointBracket | undefined } => {
  const { copyCountByKey } = getUnitCopyOrdinals(army);
  const nextCopy = (copyCountByKey.get(getDatasheetCopyKey(unit)) ?? 0) + 1;
  return { nextCopy, bracket: getCopyPointBracket(unit, nextCopy) };
};

/**
 * Calculates a unit's points for a specific 1-based `copyOrdinal`, substituting the matching
 * bracket's `pointTiers` when present while preserving model-group composition, paid wargear,
 * weapon steps, and selected options. Missing-datasheet stubs always cost `0`.
 */
export const calculateUnitPointsForCopy = (
  unit: Unit,
  copyOrdinal: number,
  selectedOptionIds?: string[]
): number => {
  if (unit.missingDatasheet === true) return 0;
  const options = selectedOptionIds ?? unit.selectedOptions ?? [];
  const bracket = getCopyPointBracket(unit, copyOrdinal);
  const basePoints = bracket
    ? calculateUnitPoints({ ...unit, pointTiers: bracket.pointTiers }, options)
    : calculateUnitPoints(unit, options);
  return basePoints + getEnhancementPoints(unit);
};

/**
 * Walks `CATEGORIES` in roster order and recomputes `totalPoints` for non-missing units with
 * `copyPointTiers` or an assigned `enhancement`. Units without either are untouched, and the
 * original unit, category array, and army references are preserved when nothing changes.
 */
export const repriceArmyUnits = (army: Army): Army => {
  const copyCountByKey = new Map<string, number>();
  let updatedArmy: Army | null = null;

  for (const category of CATEGORIES) {
    const units = army[category];
    if (!Array.isArray(units)) continue;

    let updatedUnits: Unit[] | null = null;
    for (let i = 0; i < units.length; i += 1) {
      const unit = units[i];
      if (unit.missingDatasheet === true) continue;

      const key = getDatasheetCopyKey(unit);
      const copyOrdinal = (copyCountByKey.get(key) ?? 0) + 1;
      copyCountByKey.set(key, copyOrdinal);

      if (!hasCopyPointTiers(unit) && unit.enhancement === undefined) continue;

      const nextPoints = calculateUnitPointsForCopy(unit, copyOrdinal);
      if (unit.totalPoints !== nextPoints) {
        if (updatedUnits === null) updatedUnits = units.slice();
        updatedUnits[i] = { ...unit, totalPoints: nextPoints };
      }
    }

    if (updatedUnits !== null) {
      if (updatedArmy === null) updatedArmy = { ...army };
      updatedArmy[category] = updatedUnits;
    }
  }

  return updatedArmy ?? army;
};

/**
 * Totals an army's points across all categories in roster order. Non-missing units with
 * `copyPointTiers` or an assigned `enhancement` are priced via `calculateUnitPointsForCopy`;
 * all other units use `getSafeUnitPoints` (matching `sumArmyUnitPoints`).
 */
export const calculateScaledArmyPoints = (army: Army): number => {
  const copyCountByKey = new Map<string, number>();
  let total = 0;

  for (const category of CATEGORIES) {
    const units = army[category];
    if (!Array.isArray(units)) continue;

    for (const unit of units) {
      if (unit.missingDatasheet === true) {
        total += getSafeUnitPoints(unit);
        continue;
      }

      const key = getDatasheetCopyKey(unit);
      const copyOrdinal = (copyCountByKey.get(key) ?? 0) + 1;
      copyCountByKey.set(key, copyOrdinal);

      total +=
        hasCopyPointTiers(unit) || unit.enhancement !== undefined
          ? calculateUnitPointsForCopy(unit, copyOrdinal)
          : getSafeUnitPoints(unit);
    }
  }

  return total;
};

/**
 * Picker price for adding `unit` to `army` as the next copy of its datasheet.
 */
export const getArmyPickerPrice = (unit: Unit, army: Army): number => {
  const { bracket } = getNextCopyBracket(unit, army);
  return getUnitPickerPrice(bracket ? { ...unit, pointTiers: bracket.pointTiers } : unit);
};
