import { TENTH_COPY_LIMITS } from '../editions/tenthCopyLimits';
import { TENTH_ARMY_RULES } from '../editions/tenthWarlordRules';
import type { AllyRules, ArmyRules, CopyLimits } from '../editions/types';
import { Army, Unit } from '../types/army';
import { getAllyBreaches } from './allyLimits';
import { getArmyUnits } from './armyDefinitions';
import { getExclusionBreaches, getWarlordBreach } from './armyRules';
import { itemKeyOf } from './itemPrice';
import { countUnitItems } from './typeItems';
import {
  countUnitCopies,
  getUnitCopyKey,
  getWarlordBattlelineKeys,
  joinNames,
} from './unitCopyLimits';
import { getWarlordStatus, normalizeModelGroupComposition, WarlordStatus } from './unitUtils';
import { effectiveWargear } from './wargearSelection';

export const MAX_CRUCIBLE_UNITS = 3;

export const CRUCIBLE_LIMIT_MESSAGE = 'An army can have no more than three [Crucible] units.';

export type ArmyCompositionWarningKind =
  | 'no-characters'
  | 'no-warlord-designated'
  | 'warlord-rule'
  | 'excluded-together'
  | 'ally-limit'
  | 'no-battleline'
  | 'datasheet-limit'
  | 'crucible-limit'
  | 'army-item-limit'
  | 'faction-keyword'
  | 'detachment-dp-limit'
  | 'detachment-duplicate'
  | 'detachment-unique'
  | 'enhancement-limit'
  | 'enhancement-rule'
  | 'attachment-rule'
  | 'ally-rule'
  /** Added by `factionChange.ts`, which needs the loaded roster. */
  | 'wrong-roster';

export interface ArmyCompositionWarning {
  kind: ArmyCompositionWarningKind;
  message: string;
  datasheetName?: string;
  count?: number;
  limit?: number;
}

export interface ArmyItemLimit {
  max: number;
  displayName: string;
}

/** Number of [Crucible] units currently in `army`. */
export const countCrucibleUnits = (army: Army): number =>
  getArmyUnits(army).filter(
    (unit) => unit !== null && typeof unit === 'object' && unit.crucible === true
  ).length;

/**
 * Counts every item carried across `units` by normalised item key (`countUnitItems`), including
 * fixed/default gear and picked options. Skips units without `modelGroups` or missing datasheets.
 */
export const countArmyItems = (units: readonly Unit[]): Map<string, number> => {
  const totals = new Map<string, number>();
  for (const unit of units) {
    if (!unit || typeof unit !== 'object') continue;
    if (unit.missingDatasheet === true || unit.modelGroups === undefined) continue;
    const composition = normalizeModelGroupComposition(unit, unit.composition);
    const effective = effectiveWargear(unit, composition, unit.wargear);
    countUnitItems(unit, composition, effective).forEach((count, key) => {
      totals.set(key, (totals.get(key) ?? 0) + count);
    });
  }
  return totals;
};

/** Tightest `armyMax` limit per item key across `units`. */
export const collectArmyItemLimits = (units: readonly Unit[]): Map<string, ArmyItemLimit> => {
  const limits = new Map<string, ArmyItemLimit>();
  for (const unit of units) {
    if (!unit || typeof unit !== 'object') continue;
    if (unit.missingDatasheet === true || unit.modelGroups === undefined) continue;
    Object.values(unit.modelGroups).forEach((group) => {
      group.availableOptions.forEach((option) => {
        if (
          option.armyMax === undefined ||
          !Number.isFinite(option.armyMax) ||
          option.armyMax < 0
        ) {
          return;
        }
        const displayName = option.name ?? option.description;
        const key = itemKeyOf(displayName);
        const existing = limits.get(key);
        if (existing === undefined) {
          limits.set(key, { max: option.armyMax, displayName });
        } else if (option.armyMax < existing.max) {
          limits.set(key, { max: option.armyMax, displayName: existing.displayName });
        }
      });
    });
  }
  return limits;
};

/**
 * Pure, non-blocking 10th edition army composition checks:
 * - Warlord designation (delegates to `getWarlordStatus`), who must or can't be Warlord, and
 *   units that can't be together (`armyRules.ts`)
 * - Allied units over their limits (`allyLimits.ts`)
 * - Battleline presence
 * - Copies of a datasheet: 3, 6 for Battleline / Dedicated Transport, 1 for a unique one
 * Never mutates `army`. These lines never block; adding a copy over a limit is refused by
 * `armyLimits.ts`, from the same counts (`unitCopyLimits.ts`).
 */
export const getArmyCompositionWarnings = (
  army: Army,
  allyRules: AllyRules | null = null,
  copyLimits: CopyLimits | null = army.edition === '11th' ? null : TENTH_COPY_LIMITS,
  armyRules: ArmyRules | null = army.edition === '11th' ? null : TENTH_ARMY_RULES
): ArmyCompositionWarning[] => {
  const warnings: ArmyCompositionWarning[] = [];

  const armyForWarlord: Army = Array.isArray(army.characters) ? army : { ...army, characters: [] };
  const warlordStatus: WarlordStatus = getWarlordStatus(armyForWarlord);

  const breach =
    armyRules === null
      ? { barred: [] as string[], forced: null, allBarred: false }
      : getWarlordBreach(army, armyRules);
  for (const name of breach.barred) {
    warnings.push({ kind: 'warlord-rule', message: `${name} can't be your Warlord.` });
  }
  if (breach.forced !== null) {
    warnings.push({ kind: 'warlord-rule', message: breach.forced });
  }
  if (breach.allBarred) {
    warnings.push({
      kind: 'warlord-rule',
      message: 'None of your Characters can be your Warlord. Add another Character.',
    });
  }

  if (warlordStatus.state === 'no-characters') {
    warnings.push({
      kind: 'no-characters',
      message:
        'No Warlord designated. Add a Character unit to the Characters section — one of them will need to be your Warlord.',
    });
  } else if (
    warlordStatus.state === 'no-warlord-designated' &&
    breach.forced === null &&
    !breach.allBarred
  ) {
    warnings.push({
      kind: 'no-warlord-designated',
      message:
        'No Warlord designated. Open a Character unit’s ⋮ menu and select "Make Warlord (HQ)" to designate one.',
    });
  }

  if (armyRules !== null) {
    for (const { message } of getExclusionBreaches(army, armyRules)) {
      warnings.push({ kind: 'excluded-together', message });
    }
  }

  if (allyRules !== null) {
    for (const { message } of getAllyBreaches(army, allyRules)) {
      warnings.push({ kind: 'ally-limit', message });
    }
  }

  const allUnits = getArmyUnits(army);
  if (copyLimits !== null) {
    const hasBattleline = (): boolean => {
      if (Array.isArray(army.battleline) && army.battleline.length > 0) return true;
      const grantedKeys = getWarlordBattlelineKeys(army, copyLimits);
      for (const name of copyLimits.selfBattleline ?? []) {
        grantedKeys.add(getUnitCopyKey(name, copyLimits));
      }
      if (grantedKeys.size === 0) return false;
      return allUnits.some(
        (unit) =>
          unit !== null &&
          typeof unit === 'object' &&
          typeof unit.name === 'string' &&
          unit.name.trim() !== '' &&
          grantedKeys.has(getUnitCopyKey(unit.name, copyLimits))
      );
    };

    if (!hasBattleline()) {
      warnings.push({
        kind: 'no-battleline',
        message: 'No Battleline units in this army.',
      });
    }

    countUnitCopies(army, copyLimits).forEach(({ names, count, limit }) => {
      if (count > limit) {
        const datasheetName = joinNames(names);
        warnings.push({
          kind: 'datasheet-limit',
          datasheetName,
          count,
          limit,
          message: `${datasheetName}: ${count} copies in army (10th ed limit is ${limit}).`,
        });
      }
    });
  }

  const crucibleCount = countCrucibleUnits(army);
  if (crucibleCount > MAX_CRUCIBLE_UNITS) {
    warnings.push({
      kind: 'crucible-limit',
      count: crucibleCount,
      limit: MAX_CRUCIBLE_UNITS,
      message: CRUCIBLE_LIMIT_MESSAGE,
    });
  }

  const itemLimits = collectArmyItemLimits(allUnits);
  if (itemLimits.size > 0) {
    const itemCounts = countArmyItems(allUnits);
    itemLimits.forEach(({ max, displayName }, key) => {
      const count = itemCounts.get(key) ?? 0;
      if (count > max) {
        warnings.push({
          kind: 'army-item-limit',
          datasheetName: displayName,
          count,
          limit: max,
          message: `${displayName}: ${count} copies in army (limit is ${max}).`,
        });
      }
    });
  }

  return warnings;
};
