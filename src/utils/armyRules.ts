/**
 * Which units must be the Warlord, can't be, or can't be in an army together. The refusals, the
 * warnings and the automatic Warlord mark all come from here, so they can't disagree. The names
 * come from the edition (`ArmyRules`), matched as `unitCopyLimits.ts` matches them; a stub counts,
 * because it keeps its name. A unit both barred and bound to be Warlord counts as barred. An allied
 * unit (`Unit.allyGroup`) is barred without being named.
 */
import type { ArmyRules } from '../editions/types';
import type { Army, Unit } from '../types/army';
import { getArmyUnits } from './armyDefinitions';
import { joinNames, normalizeName } from './unitCopyLimits';

export interface ExclusionBreach {
  /** The pair, however its units are spelt. */
  key: string;
  names: [string, string];
  /** Units of either name in the army. */
  count: number;
  message: string;
}

const nameOf = (unit: Unit): string => (typeof unit?.name === 'string' ? unit.name.trim() : '');

const has = (names: readonly string[], unit: Unit): boolean => {
  const own = normalizeName(nameOf(unit));
  return names.some((name) => normalizeName(name) === own);
};

const charactersOf = (army: Army): Unit[] =>
  Array.isArray(army.characters) ? army.characters.filter((unit) => Boolean(unit)) : [];

/** `table[key]` only when the table itself holds it: faction and detachment are stored text. */
const entryOf = <T>(table: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;

const isLifted = (army: Army, unit: Unit, rules: ArmyRules): boolean => {
  const byDetachment = entryOf(rules.warlordBarLiftedBy, army.faction);
  return has((byDetachment && entryOf(byDetachment, army.detachment)) ?? [], unit);
};

export const isBarredFromWarlord = (army: Army, unit: Unit, rules: ArmyRules): boolean =>
  unit.allyGroup !== undefined ||
  (has(rules.neverWarlord, unit) && !isLifted(army, unit, rules)) ||
  has(entryOf(rules.neverWarlordIn, army.faction) ?? [], unit);

/** The army's Characters that must be Warlord (one of them, when there are several). */
export const getForcedWarlords = (army: Army, rules: ArmyRules): Unit[] =>
  charactersOf(army).filter(
    (unit) => has(rules.mustBeWarlord, unit) && !isBarredFromWarlord(army, unit, rules)
  );

const distinctNames = (units: readonly Unit[]): string[] => Array.from(new Set(units.map(nameOf)));

/** One entry per pair of units present that can't be together. */
export const getExclusionBreaches = (army: Army, rules: ArmyRules): ExclusionBreach[] => {
  const present = new Map<string, { name: string; count: number }>();
  for (const unit of getArmyUnits(army)) {
    if (!unit || nameOf(unit) === '') continue;
    const key = normalizeName(nameOf(unit));
    const entry = present.get(key) ?? { name: nameOf(unit), count: 0 };
    entry.count += 1;
    present.set(key, entry);
  }

  const breaches = new Map<string, ExclusionBreach>();
  for (const { units, excludes } of rules.exclusions) {
    for (const unitName of units) {
      const unit = present.get(normalizeName(unitName));
      if (unit === undefined) continue;
      for (const excludedName of excludes) {
        const excluded = present.get(normalizeName(excludedName));
        if (excluded === undefined) continue;
        const key = `${normalizeName(unitName)}|${normalizeName(excludedName)}`;
        breaches.set(key, {
          key,
          names: [unit.name, excluded.name],
          count: unit.count + excluded.count,
          message: `${unit.name} and ${excluded.name} can't be in the same army.`,
        });
      }
    }
  }
  return Array.from(breaches.values());
};

/** The first pair `next` adds, or adds a unit to, as a message; else null. */
export const getExclusionGrowthError = (
  current: Army,
  next: Army,
  rules: ArmyRules
): string | null => {
  const before = new Map(getExclusionBreaches(current, rules).map((b) => [b.key, b.count]));
  const grown = getExclusionBreaches(next, rules).find((b) => b.count > (before.get(b.key) ?? 0));
  return grown === undefined ? null : grown.message;
};

/** Why `unit` can't be the army's Warlord, or null when it can. */
export const getWarlordRefusal = (army: Army, unit: Unit, rules: ArmyRules): string | null => {
  if (isBarredFromWarlord(army, unit, rules)) return `${nameOf(unit)} can't be your Warlord.`;
  const forced = getForcedWarlords(army, rules);
  if (forced.length === 0 || has(rules.mustBeWarlord, unit)) return null;
  const names = distinctNames(forced);
  const verb = names.length > 1 ? 'are' : 'is';
  return `${nameOf(unit)} can't be your Warlord while ${joinNames(names)} ${verb} in the army.`;
};

export interface WarlordBreach {
  /** Warlords that are barred. */
  barred: string[];
  /** What the player must do about a unit that must be Warlord and isn't, else null. */
  forced: string | null;
  /** The army has Characters and every one is barred. */
  allBarred: boolean;
}

/** What is wrong with the army's Warlord. */
export const getWarlordBreach = (army: Army, rules: ArmyRules): WarlordBreach => {
  const characters = charactersOf(army);
  const warlords = characters.filter((unit) => unit.isWarlord === true);
  const forcedUnits = getForcedWarlords(army, rules);
  const names = distinctNames(forcedUnits);

  let forced: string | null = null;
  if (forcedUnits.length > 0 && !forcedUnits.some((unit) => unit.isWarlord === true)) {
    forced =
      names.length === 1
        ? `${names[0]} must be your Warlord.`
        : `Choose your Warlord: ${names.slice(0, -1).join(', ')} or ${names.at(-1)}.`;
  }

  return {
    barred: distinctNames(warlords.filter((unit) => isBarredFromWarlord(army, unit, rules))),
    forced,
    allBarred:
      characters.length > 0 && characters.every((unit) => isBarredFromWarlord(army, unit, rules)),
  };
};

export interface WarlordAssignment {
  army: Army;
  /** What to tell the player when the mark was set, else null. */
  notice: string | null;
}

/** `army` with the mark on the Character `id`, and a line saying so. */
const markWarlord = (army: Army, id: string): WarlordAssignment => {
  const characters = charactersOf(army);
  const unit = characters.find((u) => u.id === id);
  if (unit === undefined) return { army, notice: null };
  const name = nameOf(unit);
  const lost = distinctNames(characters.filter((u) => u.isWarlord === true && u.id !== id));
  return {
    army: { ...army, characters: characters.map((u) => ({ ...u, isWarlord: u.id === id })) },
    notice:
      lost.length > 0
        ? `${name} must be your Warlord. The Warlord mark has moved from ${joinNames(lost)} to ${name}.`
        : `${name} must be your Warlord. ${name} is now marked as Warlord.`,
  };
};

/**
 * After the unit `addedId` was appended: it takes the mark when it must be Warlord and no unit
 * that must be already holds it.
 */
export const assignForcedWarlord = (
  army: Army,
  addedId: string,
  rules: ArmyRules
): WarlordAssignment => {
  const forced = getForcedWarlords(army, rules);
  const isForced = forced.some((unit) => unit.id === addedId);
  return isForced && !forced.some((unit) => unit.isWarlord === true)
    ? markWarlord(army, addedId)
    : { army, notice: null };
};

/** After the Warlord was deleted: the one unit left that must be Warlord takes the mark. */
export const reassignForcedWarlord = (army: Army, rules: ArmyRules): WarlordAssignment => {
  const forced = getForcedWarlords(army, rules);
  return forced.length === 1 && !forced.some((unit) => unit.isWarlord === true)
    ? markWarlord(army, forced[0].id)
    : { army, notice: null };
};
