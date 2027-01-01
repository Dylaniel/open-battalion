/**
 * How many copies of a datasheet an army holds and may hold. The composition warnings and the
 * refusal of an add or duplicate (`getCopyLimitError`, `armyLimits.ts`) both read these counts, so
 * they can't disagree. The numbers and names come from the edition (`CopyLimits`).
 */
import type { CopyLimits } from '../editions/types';
import type { Army, Unit } from '../types/army';
import { CATEGORIES } from './armyDefinitions';
import type { UnitCategory } from './armyDefinitions';

export interface UnitCopyCount {
  /** The distinct names the units go by in this army, first one first. */
  names: string[];
  count: number;
  limit: number;
}

/** A name as units are matched: case, apostrophes and the [Legends] tag don't count. */
export const normalizeName = (name: string): string =>
  name
    .trim()
    .replace(/[‘’]/g, "'")
    .replace(/\s*\[Legends\]$/i, '')
    .toLowerCase();

interface CopyLookup {
  /** A name in a `sameNames` group to the key its group counts under. */
  groupKeys: ReadonlyMap<string, string>;
  uniqueKeys: ReadonlySet<string>;
}

// The warnings count on every drawing of the army screen, and normalising every listed name each
// time costs milliseconds.
const lookups = new WeakMap<CopyLimits, CopyLookup>();

const getLookup = (limits: CopyLimits): CopyLookup => {
  const built = lookups.get(limits);
  if (built !== undefined) return built;

  const groupKeys = new Map<string, string>();
  for (const names of limits.sameNames) {
    for (const name of names) groupKeys.set(normalizeName(name), normalizeName(names[0]));
  }
  const uniqueKeys = new Set(
    limits.uniqueNames.map((name) => {
      const own = normalizeName(name);
      return groupKeys.get(own) ?? own;
    })
  );
  const lookup = { groupKeys, uniqueKeys };
  lookups.set(limits, lookup);
  return lookup;
};

/** What units of one datasheet have in common. `[Crucible]` stays part of a name. */
export const getUnitCopyKey = (name: string, limits: CopyLimits): string => {
  const own = normalizeName(name);
  return getLookup(limits).groupKeys.get(own) ?? own;
};

const isBattlelineOrTransport = (category: UnitCategory, unit: Unit): boolean =>
  category === 'battleline' ||
  category === 'dedicatedTransports' ||
  unit.role === 'TROOPS' ||
  unit.role === 'DEDICATED_TRANSPORT';

/** The keys of the datasheets the army's Warlord makes Battleline. */
export const getWarlordBattlelineKeys = (army: Army, limits: CopyLimits): Set<string> => {
  const characters = Array.isArray(army.characters) ? army.characters : [];
  const warlords = new Set(
    characters
      .filter((unit) => unit?.isWarlord === true && typeof unit.name === 'string')
      .map((unit) => getUnitCopyKey(unit.name, limits))
  );
  return new Set(
    limits.warlordBattleline
      .filter(({ warlord }) => warlords.has(getUnitCopyKey(warlord, limits)))
      .flatMap(({ datasheets }) => datasheets.map((name) => getUnitCopyKey(name, limits)))
  );
};

/** Every datasheet in `army`, stubs included, with its count and its limit, by copy key. */
export const countUnitCopies = (army: Army, limits: CopyLimits): Map<string, UnitCopyCount> => {
  const { uniqueKeys } = getLookup(limits);
  const warlordBattleline = getWarlordBattlelineKeys(army, limits);
  const counts = new Map<string, UnitCopyCount>();

  for (const category of CATEGORIES) {
    const list = army[category];
    if (!Array.isArray(list)) continue;

    for (const unit of list) {
      if (!unit || typeof unit !== 'object') continue;

      const rawName = typeof unit.name === 'string' ? unit.name.trim() : '';
      // Copies are counted by name; a unit with a blank one by its datasheet. The unit's own
      // `id` says nothing about which datasheet it is.
      const fallbackId =
        typeof unit.datasheetId === 'string' ? unit.datasheetId.trim().toLowerCase() : '';
      const key = rawName !== '' ? getUnitCopyKey(rawName, limits) : fallbackId;
      if (key === '') continue;

      const name = rawName || fallbackId;
      const entry = counts.get(key) ?? {
        names: [],
        count: 0,
        limit: uniqueKeys.has(key) ? limits.unique : limits.datasheet,
      };
      const lower = name.toLowerCase();
      if (!entry.names.some((n) => n.toLowerCase() === lower)) entry.names.push(name);
      entry.count += 1;
      if (
        !uniqueKeys.has(key) &&
        (warlordBattleline.has(key) || isBattlelineOrTransport(category, unit))
      ) {
        entry.limit = limits.battlelineOrTransport;
      }
      counts.set(key, entry);
    }
  }

  return counts;
};

/** "A", "A and B", "A, B and C". */
export const joinNames = (names: readonly string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** Why another copy is refused, naming the unit (or the units that count together) and the number. */
export const formatCopyRefusal = ({ names, limit }: UnitCopyCount): string => {
  const who = joinNames(names);
  if (limit === 1) {
    return `An army can have only one ${names.length > 1 ? 'of ' : ''}${who}.`;
  }
  return names.length > 1
    ? `An army can have no more than ${limit} units of ${who} in total.`
    : `An army can have no more than ${limit} ${who} units.`;
};

/**
 * The first datasheet `next` takes over its limit, or further over it, as a message; else null.
 * Further over means more units, or the same units against a limit a Warlord change lowered.
 */
export const getCopyGrowthError = (
  current: Army,
  next: Army,
  limits: CopyLimits
): string | null => {
  const before = countUnitCopies(current, limits);
  const grown = Array.from(countUnitCopies(next, limits)).find(([key, { count, limit }]) => {
    const prev = before.get(key);
    const excess = prev === undefined ? 0 : Math.max(0, prev.count - prev.limit);
    return count > limit && (count > (prev?.count ?? 0) || count - limit > excess);
  });
  return grown === undefined ? null : formatCopyRefusal(grown[1]);
};
