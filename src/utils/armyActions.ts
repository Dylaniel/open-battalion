/**
 * What adding, deleting and Make Warlord do to an army (tasks 21.91 and 21.94). The army screen
 * runs each once to say what happens and again inside its state update, so both see the same
 * army. A refused change returns the army it was given.
 */
import { getEdition } from '../editions/registry';
import type { Army, Unit } from '../types/army';
import { appendUnitToCategory } from './armyCategories';
import { CATEGORIES } from './armyDefinitions';
import { getArmyChangeError, getCopyLimitError } from './armyLimits';
import { repriceArmyUnits } from './armyPricing';
import { assignForcedWarlord, getWarlordRefusal, reassignForcedWarlord } from './armyRules';
import { detachOrphansOnDelete } from './unitAttachment';
import { joinNames } from './unitCopyLimits';

export interface ArmyAction {
  army: Army;
  /** Why nothing changed, else null. */
  error: string | null;
  /** What else changed, else null. */
  notice: string | null;
}

const refuse = (army: Army, error: string): ArmyAction => ({ army, error, notice: null });

/** The names of the Warlords `next` no longer marks. */
const lostWarlords = (prev: Army, next: Army): string =>
  joinNames(
    (prev.characters || [])
      .filter((u) => u.isWarlord && !next.characters.some((n) => n.id === u.id && n.isWarlord))
      .map((u) => u.name)
  );

/** Adds `unit`, which takes the Warlord mark when it must be Warlord. */
export const addUnit = (prev: Army, category: string, unit: Unit): ArmyAction => {
  const appended = repriceArmyUnits(appendUnitToCategory(prev, category, unit));
  const { armyRules } = getEdition(prev.edition);
  const { army, notice } =
    armyRules === null
      ? { army: appended, notice: null }
      : assignForcedWarlord(appended, unit.id, armyRules);

  const error = getArmyChangeError(prev, army);
  if (error === null) return { army, error, notice };
  // Refused only because the mark moves: say what moved it.
  if (getCopyLimitError(prev, appended) === null && getCopyLimitError(prev, army) === error) {
    return refuse(
      prev,
      `${unit.name} must be your Warlord, which takes the mark off ${lostWarlords(prev, army)}. ${error}`
    );
  }
  return refuse(prev, error);
};

/** Adds `copy` (`copyArmyUnit`, which is never the Warlord). Refuses `inPlayOnly` units. */
export const duplicateUnit = (prev: Army, category: string, copy: Unit): ArmyAction => {
  if (copy.inPlayOnly === true) {
    return refuse(prev, `${copy.name} can't be duplicated because it is no longer offered.`);
  }
  const army = repriceArmyUnits(appendUnitToCategory(prev, category, copy));
  const error = getArmyChangeError(prev, army);
  return error === null ? { army, error, notice: null } : refuse(prev, error);
};

export const makeWarlord = (prev: Army, unitId: string): ArmyAction => {
  const unit = (prev.characters || []).find((u) => u.id === unitId);
  if (unit === undefined) return { army: prev, error: null, notice: null };

  const { armyRules } = getEdition(prev.edition);
  const refusal = armyRules === null ? null : getWarlordRefusal(prev, unit, armyRules);
  if (refusal !== null) return refuse(prev, refusal);

  const army: Army = {
    ...prev,
    characters: prev.characters.map((u) => ({ ...u, isWarlord: u.id === unitId })),
  };
  const error = getArmyChangeError(prev, army);
  if (error === null) return { army, error, notice: null };
  return refuse(prev, `The Warlord mark can't move off ${lostWarlords(prev, army)}. ${error}`);
};

/** Removes a unit; never refused. A deleted Warlord's mark goes to the one unit that must have it. */
export const deleteUnit = (prev: Army, unitId: string): ArmyAction => {
  const next: Army = { ...prev };
  let wasWarlord = false;
  for (const category of CATEGORIES) {
    const list = prev[category];
    if (!list?.some((u) => u.id === unitId)) continue;
    wasWarlord ||= list.some((u) => u.id === unitId && u.isWarlord === true);
    next[category] = list.filter((u) => u.id !== unitId);
  }
  const army = repriceArmyUnits(detachOrphansOnDelete(next, unitId));

  const { armyRules } = getEdition(prev.edition);
  if (!wasWarlord || armyRules === null) return { army, error: null, notice: null };
  return { ...reassignForcedWarlord(army, armyRules), error: null };
};
