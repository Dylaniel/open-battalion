import type { AlliedOption, Unit } from '../types/army';
import { getUnitPickerPrice } from './unitUtils';

/**
 * Pure MFM-verified allied unit helpers (11th edition, aligned with
 * `warhammerEditionData/11th/rules/*.json` `allies` metadata). Leaf module: never imports
 * `editions/registry.ts`.
 */

/** Canonical allied rule ids verified against `warhammerEditionData/11th/rules/*.json`. */
export const MFM_ALLY_RULES = {
  AGENTS_OF_THE_IMPERIUM: 'agents-of-the-imperium-allies',
  WORLD_EATERS_BLOOD_LEGIONS: 'world-eaters-khorne-daemons',
  AELDARI_HARLEQUINS: 'aeldari-harlequins',
  AELDARI_YNNARI: 'aeldari-ynnari',
  DEATHWATCH_SUPPORT: 'adeptus-astartes-allies-deathwatch-support',
} as const;

const normalize = (value: string): string => value.trim().toLowerCase();

/** True when `unit` carries 11th-edition allied metadata (`alliedRule` or `alliedPoints`). */
export const isEleventhAlliedUnit = (unit: Unit): boolean =>
  unit.alliedRule !== undefined || unit.alliedPoints !== undefined;

/**
 * Price for an allied unit: returns `unit.alliedPoints` when `isAllied` is true and the value is
 * a valid non-negative finite number (e.g. `EVERY MODEL HAS THE IMPERIUM KEYWORD` higher points),
 * else falls back to `getUnitPickerPrice(unit)`.
 */
export const getAlliedUnitPrice = (unit: Unit, isAllied: boolean): number => {
  if (
    isAllied &&
    typeof unit.alliedPoints === 'number' &&
    Number.isFinite(unit.alliedPoints) &&
    unit.alliedPoints >= 0
  ) {
    return unit.alliedPoints;
  }
  return getUnitPickerPrice(unit);
};

/** True when an allied unit is permitted to be designated Warlord. */
export const isAlliedWarlordAllowed = (unit: Unit): boolean => unit.cannotBeWarlord !== true;

/** True when an allied unit is permitted to take enhancements. */
export const isAlliedEnhancementAllowed = (unit: Unit): boolean =>
  unit.cannotTakeEnhancements !== true;

const unitMatchesAlliedOption = (unit: Unit, option: AlliedOption): boolean => {
  if (typeof unit.alliedRule === 'string' && normalize(unit.alliedRule) === normalize(option.id)) {
    return true;
  }
  const unitKey = normalize(unit.datasheetId ?? unit.id);
  return option.units.some((ref) => normalize(ref.targetId) === unitKey);
};

const hasMatchingDetachment = (
  option: AlliedOption,
  selectedDetachments?: readonly string[]
): boolean => {
  if (option.detachments.length === 0) return true;
  if (selectedDetachments === undefined) return false;
  const required = new Set(option.detachments.map(normalize));
  return selectedDetachments.some((det) => required.has(normalize(det)));
};

/**
 * Checks whether `unit` is allowed as an allied unit for `faction`.
 * When `allyOptions` is supplied (from `EditionDefinition.allyOptions11e`), matches against the
 * faction's declared options and any detachment requirements (`Deathwatch Support`, `BLOOD LEGIONS`,
 * `YNNARI`). Otherwise evaluates MFM-verified `alliedRule` metadata directly.
 */
export const isAlliedUnitAllowed = (
  unit: Unit,
  faction: string,
  allyOptions?: readonly AlliedOption[],
  selectedDetachments?: readonly string[]
): boolean => {
  if (unit.allyGroup !== undefined) return true;
  if (Array.isArray(allyOptions) && allyOptions.length > 0) {
    return allyOptions.some(
      (option) =>
        unitMatchesAlliedOption(unit, option) && hasMatchingDetachment(option, selectedDetachments)
    );
  }
  if (!isEleventhAlliedUnit(unit)) return false;

  const factionKey = normalize(faction);
  const ruleKey = typeof unit.alliedRule === 'string' ? normalize(unit.alliedRule) : '';
  if (ruleKey === MFM_ALLY_RULES.WORLD_EATERS_BLOOD_LEGIONS) {
    return factionKey === 'world eaters' || factionKey === 'world-eaters';
  }
  if (ruleKey === MFM_ALLY_RULES.AELDARI_HARLEQUINS || ruleKey === MFM_ALLY_RULES.AELDARI_YNNARI) {
    return factionKey === 'aeldari';
  }
  if (ruleKey === MFM_ALLY_RULES.AGENTS_OF_THE_IMPERIUM) {
    return factionKey !== '';
  }
  if (ruleKey === MFM_ALLY_RULES.DEATHWATCH_SUPPORT) {
    return factionKey !== '';
  }
  return true;
};
