import type { Army, Unit, UnitEnhancement } from '../types/army';
import {
  countEnhancementsForCap,
  getAvailableEnhancementsFromMeta,
  getEnhancementKey,
  isCharacterUnit,
  isEpicHeroUnit,
} from './armyCompositionWarnings11e';
import type { AvailableEnhancement } from './armyCompositionWarnings11e';
import { CATEGORIES, getArmyUnits } from './armyDefinitions';
import { getArmyTotalPoints, getCeilingGrowthError } from './armyLimits';
import { calculateUnitPointsForCopy, getUnitCopyOrdinals, repriceArmyUnits } from './armyPricing';
import { resolveBattleSizeRules } from './battleSize';
import { getDetachmentMetaList } from './subFactions';
import { getAttachedGroupEnhancements } from './unitAttachment';

export type { AvailableEnhancement };
export { countEnhancementsForCap, isCharacterUnit, isEpicHeroUnit };

export interface CanAssignEnhancementResult {
  allowed: boolean;
  reason: string | null;
}

export interface AssignEnhancementResult {
  army: Army;
  error: string | null;
}

const toUnitEnhancement = (candidate: AvailableEnhancement): UnitEnhancement => {
  const points =
    typeof candidate.points === 'number' &&
    Number.isFinite(candidate.points) &&
    candidate.points > 0
      ? candidate.points
      : 0;
  return {
    detachment: candidate.detachment,
    id: candidate.id,
    name: candidate.name,
    points,
    ...(candidate.upgrade === true ? { upgrade: true } : {}),
    ...(Array.isArray(candidate.grantsLeader) && candidate.grantsLeader.length > 0
      ? { grantsLeader: [...candidate.grantsLeader] }
      : {}),
  };
};

/** Enhancements offered by `army`'s currently selected detachments. */
export const getAvailableEnhancements = (army: Army): AvailableEnhancement[] =>
  getAvailableEnhancementsFromMeta(
    army,
    getDetachmentMetaList(army.faction, army.subFaction, army.edition)
  );

const replaceUnitInArmy = (army: Army, unitId: string, replacement: Unit): Army => {
  for (const category of CATEGORIES) {
    const list = army[category];
    const index = list.findIndex((entry) => entry.id === unitId);
    if (index !== -1) {
      const nextList = list.slice();
      nextList[index] = replacement;
      return { ...army, [category]: nextList };
    }
  }
  return army;
};

/**
 * Checks whether `candidate` may be assigned to `unit` in `army` (owner decision 2026-12-24:
 * limits refuse). Enforces missing-stub, Epic Hero, Character (non-Upgrade), `eligibleUnitIds`,
 * already-has-another-enhancement, duplicate/3-copy `(Upgrade)` limit, and Battle Size cap with
 * 2nd/3rd `(Upgrade)` exemption.
 */
export const canAssignEnhancement = (
  army: Army,
  unit: Unit,
  candidate: AvailableEnhancement
): CanAssignEnhancementResult => {
  if (unit.missingDatasheet === true) {
    return { allowed: false, reason: 'Datasheet is unavailable.' };
  }
  if (isEpicHeroUnit(unit)) {
    return { allowed: false, reason: 'Epic Heroes cannot take enhancements.' };
  }
  if (unit.cannotTakeEnhancements === true) {
    return { allowed: false, reason: `${unit.name} cannot take enhancements.` };
  }
  if (candidate.upgrade !== true && !isCharacterUnit(unit, army)) {
    return { allowed: false, reason: 'Only Characters can take this enhancement.' };
  }
  const otherGroupEnhancement = getAttachedGroupEnhancements(army, unit.id).find(
    (member) => member.id !== unit.id
  );
  if (otherGroupEnhancement !== undefined) {
    return {
      allowed: false,
      reason: `Attached units can have at most 1 enhancement (${otherGroupEnhancement.name} already has ${otherGroupEnhancement.enhancement?.name}).`,
    };
  }
  if (Array.isArray(candidate.eligibleUnitIds) && candidate.eligibleUnitIds.length > 0) {
    const unitKey = unit.datasheetId ?? unit.id;
    const eligible = candidate.eligibleUnitIds.some((id) => id === unitKey || id === unit.id);
    if (!eligible) {
      return { allowed: false, reason: `${unit.name} is not eligible for ${candidate.name}.` };
    }
  }

  const candidateKey = getEnhancementKey(candidate.detachment, candidate.id);
  const currentEnh = unit.enhancement;
  if (currentEnh !== undefined) {
    const currentKey = getEnhancementKey(currentEnh.detachment, currentEnh.id);
    if (currentKey !== candidateKey) {
      return {
        allowed: false,
        reason: `${unit.name} already has ${currentEnh.name}. Remove it first.`,
      };
    }
  }

  let otherCopies = 0;
  for (const other of getArmyUnits(army)) {
    if (!other || other.id === unit.id || other.missingDatasheet === true) continue;
    if (other.enhancement === undefined) continue;
    if (getEnhancementKey(other.enhancement.detachment, other.enhancement.id) === candidateKey) {
      otherCopies += 1;
    }
  }

  if (candidate.upgrade === true) {
    const maxCopies =
      candidate.copies !== undefined && Number.isFinite(candidate.copies) && candidate.copies > 0
        ? Math.min(3, candidate.copies)
        : 3;
    if (otherCopies >= maxCopies) {
      return {
        allowed: false,
        reason: `An army can have at most ${maxCopies} copies of ${candidate.name}.`,
      };
    }
  } else if (otherCopies >= 1) {
    return {
      allowed: false,
      reason: `${candidate.name} is already assigned to another unit.`,
    };
  }

  const rules = resolveBattleSizeRules(army.battleSize, army.points);
  if (rules.enhancementLimit !== null) {
    const candidateArmy = replaceUnitInArmy(army, unit.id, {
      ...unit,
      enhancement: toUnitEnhancement(candidate),
    });
    const nextCount = countEnhancementsForCap(candidateArmy);
    if (nextCount > rules.enhancementLimit) {
      return {
        allowed: false,
        reason: `Enhancement limit reached (${rules.enhancementLimit} for ${rules.label}).`,
      };
    }
  }

  return { allowed: true, reason: null };
};

/**
 * Assigns (`candidate`) or removes (`null`) an enhancement on `unitId`, validates via
 * `canAssignEnhancement`, reprices via `repriceArmyUnits`, and enforces the 4,000-point ceiling.
 */
export const assignEnhancement = (
  army: Army,
  unitId: string,
  candidate: AvailableEnhancement | null
): AssignEnhancementResult => {
  let targetUnit: Unit | undefined;
  for (const category of CATEGORIES) {
    const found = army[category].find((entry) => entry.id === unitId);
    if (found !== undefined) {
      targetUnit = found;
      break;
    }
  }
  if (targetUnit === undefined) {
    return { army, error: 'Unit not found.' };
  }

  if (candidate === null) {
    if (targetUnit.enhancement === undefined) {
      return { army, error: null };
    }
    const stripped: Unit = { ...targetUnit };
    delete stripped.enhancement;
    const { copyIndexById } = getUnitCopyOrdinals(army);
    const ordinal = copyIndexById.get(unitId) ?? 1;
    stripped.totalPoints = calculateUnitPointsForCopy(stripped, ordinal);
    const nextArmy = repriceArmyUnits(replaceUnitInArmy(army, unitId, stripped));
    return { army: nextArmy, error: null };
  }

  const check = canAssignEnhancement(army, targetUnit, candidate);
  if (!check.allowed) {
    return { army, error: check.reason };
  }

  const updatedUnit: Unit = {
    ...targetUnit,
    enhancement: toUnitEnhancement(candidate),
  };
  const nextArmy = repriceArmyUnits(replaceUnitInArmy(army, unitId, updatedUnit));
  const ceilingError = getCeilingGrowthError(
    getArmyTotalPoints(army),
    getArmyTotalPoints(nextArmy)
  );
  if (ceilingError !== null) {
    return { army, error: ceilingError };
  }
  return { army: nextArmy, error: null };
};
