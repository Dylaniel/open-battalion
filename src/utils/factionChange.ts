/**
 * Changing an army's faction or chapter (task 21.96): the change is refused while the army holds a
 * datasheet the new roster doesn't have, and an army that already holds one gets a warning line.
 *
 * A unit belongs when the whole roster (`loadRoster`) has a datasheet of its name, whether or not
 * the unit picker offers it: the limit is about the wrong faction, so one the picker hides
 * (`inPlayOnly`) still belongs. By name, not id: an id can be renamed or doubled between rosters,
 * the same reason a saved unit falls back to its name (`storedArmyHydration.ts`). The name is
 * compared without case or apostrophe style, but with its "[Legends]" tag, which tells two
 * datasheets of one roster apart. A datasheet of the same name whose content differs between the
 * two rosters counts as the same one; after the change the unit takes the new roster's version
 * (`rosterConversion.ts`).
 */
import type { Army, Unit } from '../types/army';
import type { ArmyCompositionWarning } from './armyCompositionWarnings';
import { getArmyUnits } from './armyDefinitions';
import { createLatestRequest } from './latestRequest';
import { formatRosterName, loadRoster } from './rosterLoader';
import type { RosterLoader, RosterRef } from './rosterLoader';
import { getRosterName } from './subFactions';
import type { FactionSelection } from './subFactions';
import { joinNames } from './unitCopyLimits';

/** The most datasheets a refusal names before it says how many more. */
export const MAX_NAMED_IN_REFUSAL = 3;

/** What two datasheets that count as the same one have in common. */
export const datasheetKey = (name: string): string =>
  name.trim().replace(/[‘’]/g, "'").toLowerCase();

/** The army's units that `roster` (all its units) has no datasheet for. Stubs never count. */
export const findForeignUnits = (army: Army, roster: readonly Unit[]): Unit[] => {
  const keys = new Set(roster.map((unit) => datasheetKey(unit.name)));
  return getArmyUnits(army).filter(
    (unit) => unit.missingDatasheet !== true && !keys.has(datasheetKey(unit.name))
  );
};

/** Each datasheet's name once, in army order. */
const datasheetNames = (units: readonly Unit[]): string[] => {
  const names = new Map<string, string>();
  for (const unit of units) {
    const key = datasheetKey(unit.name);
    if (!names.has(key)) names.set(key, unit.name);
  }
  return Array.from(names.values());
};

/** Why the change to `target` is refused: it can't take `foreign` (at least one unit). */
export const formatFactionChangeRefusal = (target: RosterRef, foreign: readonly Unit[]): string => {
  const names = datasheetNames(foreign);
  const more = names.length - MAX_NAMED_IN_REFUSAL;
  const list =
    more > 0
      ? `${names.slice(0, MAX_NAMED_IN_REFUSAL).join(', ')} and ${more} more`
      : joinNames(names);
  const them = foreign.length === 1 ? 'it' : 'them';
  return `${formatRosterName(target)} can't take ${list}. Delete ${them} from the army first, or keep the current faction or chapter.`;
};

export const formatRosterLoadRefusal = (target: RosterRef): string =>
  `Could not load the units of ${formatRosterName(target)}, so nothing was saved. Try again.`;

/** The roster `selection` would give the army, or null when it is the one it has. */
export const getChangedRoster = (army: Army, selection: FactionSelection): RosterRef | null => {
  const roster = getRosterName(selection.faction, selection.subFaction, army.edition);
  return roster === getRosterName(army.faction, army.subFaction, army.edition)
    ? null
    : { edition: army.edition, roster };
};

/**
 * The warning line for an army that already holds units its roster doesn't have: every one is
 * named. `picker` is what `useFactionUnits` gives for the army: nothing is said while it is
 * loading, or when the roster couldn't be loaded.
 */
export const getForeignUnitWarnings = (
  army: Army,
  picker: { rosterUnits: readonly Unit[]; loading: boolean; failed?: boolean }
): ArmyCompositionWarning[] => {
  const roster = getRosterName(army.faction, army.subFaction, army.edition);
  if (picker.loading || picker.failed === true || roster === '') return [];
  const names = datasheetNames(findForeignUnits(army, picker.rosterUnits));
  if (names.length === 0) return [];
  const who = formatRosterName({ edition: army.edition, roster });
  return [{ kind: 'wrong-roster', message: `${who} can't take ${joinNames(names)}.` }];
};

export interface FactionChangeRequest {
  /** The army as it is now: read again once the new roster has loaded. */
  getArmy: () => Army;
  selection: FactionSelection;
  /** `rosterUnits` is the new roster, all of it, or null when the roster stays the same. */
  save: (rosterUnits: readonly Unit[] | null) => void;
  refuse: (message: string) => void;
}

export interface FactionChangeGate {
  /**
   * Saves at once when the roster stays the same, else once the new one has loaded and takes every
   * unit; otherwise refuses. A call while a check is waiting does nothing.
   */
  submit: (request: FactionChangeRequest) => Promise<void>;
  /** Drops a waiting check: its result neither saves nor refuses. */
  cancel: () => void;
}

/** One form's check. `setChecking` says when a roster is being loaded for it. */
export const createFactionChangeGate = (
  setChecking: (checking: boolean) => void,
  load: RosterLoader['loadRoster'] = loadRoster
): FactionChangeGate => {
  const latest = createLatestRequest();
  let waiting = false;
  const setWaiting = (next: boolean): void => {
    waiting = next;
    setChecking(next);
  };

  return {
    cancel: (): void => {
      latest.cancel();
      setWaiting(false);
    },
    submit: async ({ getArmy, selection, save, refuse }): Promise<void> => {
      if (waiting) return;
      const target = getChangedRoster(getArmy(), selection);
      if (target === null) return save(null);

      const request = latest.next();
      setWaiting(true);
      // A failed load is neither an empty roster nor one that takes everything.
      let rosterUnits: Unit[] | null = null;
      try {
        rosterUnits = await load(target.roster, target.edition);
      } catch (error) {
        console.warn(`Could not load ${formatRosterName(target)} to check the change:`, error);
      }
      if (!latest.isLatest(request)) return;
      setWaiting(false);
      if (rosterUnits === null) return refuse(formatRosterLoadRefusal(target));

      // The army may have changed while the roster loaded.
      const army = getArmy();
      if (getChangedRoster(army, selection) === null) return save(null);
      const foreign = findForeignUnits(army, rosterUnits);
      if (foreign.length > 0) return refuse(formatFactionChangeRefusal(target, foreign));
      save(rosterUnits);
    },
  };
};
