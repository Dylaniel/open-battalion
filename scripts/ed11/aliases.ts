// `11th/aliases.json` in the data repo: names a source spells differently from the official
// site, or a printed sentence differently from the unit's data, each confirmed by hand and
// given a reason. 40kdc units are matched by id, so take no unit alias.

import { asObject, asRecords, parseJson, requireString } from './json';
import { looseKey } from './unit/notation';

export interface Alias {
  /** Official faction slug. */
  faction: string;
  source: 'faction-pack' | 'gdc' | 'wahapedia';
  /** The name on the official site. */
  official: string;
  /** The name the source uses. */
  sourceName: string;
  reason: string;
}

/** A rule name (detachment, enhancement, or stratagem) confirmed to refer to an official id. */
export interface RuleName {
  /** Enhancement official id, detachment official id, or `"core"` for core stratagems. */
  officialId: string;
  source: 'kdc' | 'gdc' | 'wahapedia';
  sourceName: string;
  reason: string;
}

/** The optional `ruleNames` list of `aliases.json`. */
export function parseRuleNames(text: string, file: string): RuleName[] {
  const { ruleNames } = asObject(parseJson(text, file), file);
  if (ruleNames === undefined) return [];
  const seenTriples = new Set<string>();
  const seenPairs = new Set<string>();
  return asRecords(ruleNames, file).map((row) => {
    const source = requireString(row, 'source', file);
    if (source !== 'kdc' && source !== 'gdc' && source !== 'wahapedia')
      throw new Error(`${file}: unknown ruleNames source "${source}"`);
    const entry: RuleName = {
      officialId: requireString(row, 'officialId', file),
      source,
      sourceName: requireString(row, 'sourceName', file),
      reason: requireString(row, 'reason', file),
    };
    const tripleKey = `${entry.officialId}\0${entry.source}\0${entry.sourceName}`;
    if (seenTriples.has(tripleKey)) {
      throw new Error(
        `${file}: duplicate ruleNames entry for (${entry.officialId}, ${entry.source}, ${entry.sourceName})`
      );
    }
    seenTriples.add(tripleKey);
    const pairKey = `${entry.officialId}\0${entry.source}`;
    if (seenPairs.has(pairKey)) {
      throw new Error(
        `${file}: duplicate ruleNames entry for (${entry.officialId}, ${entry.source})`
      );
    }
    seenPairs.add(pairKey);
    return entry;
  });
}

/** A weapon name a unit's source uses for a weapon another source names differently. */
export interface WeaponName {
  /** Official unit id. */
  unit: string;
  /** The name as the aliased source has it (after `- Ranged` / `- Melee` stripping). */
  alias: string;
  /** The canonical weapon name. */
  name: string;
  reason: string;
}

/** The optional `weaponNames` list of `aliases.json`. */
export function parseWeaponNames(text: string, file: string): WeaponName[] {
  const { weaponNames } = asObject(parseJson(text, file), file);
  if (weaponNames === undefined) return [];
  const seen = new Set<string>();
  return asRecords(weaponNames, file).map((row) => {
    const entry: WeaponName = {
      unit: requireString(row, 'unit', file),
      alias: requireString(row, 'alias', file),
      name: requireString(row, 'name', file),
      reason: requireString(row, 'reason', file),
    };
    const key = `${entry.unit} ${looseKey(entry.alias)}`;
    if (seen.has(key)) throw new Error(`${file}: two weapon names for ${key}`);
    seen.add(key);
    return entry;
  });
}

/** A wargear name a unit's printed sentences use for an item its data names differently. */
export interface WargearName {
  /** Official unit id. */
  unit: string;
  /** The name as the printed sentences have it. */
  printed: string;
  /** The item's name in the unit's data. */
  name: string;
  reason: string;
}

/** The optional `wargearNames` list of the same file. */
export function parseWargearNames(text: string, file: string): WargearName[] {
  const { wargearNames } = asObject(parseJson(text, file), file);
  if (wargearNames === undefined) return [];
  const seen = new Set<string>();
  return asRecords(wargearNames, file).map((row) => {
    const entry = {
      unit: requireString(row, 'unit', file),
      printed: requireString(row, 'printed', file),
      name: requireString(row, 'name', file),
      reason: requireString(row, 'reason', file),
    };
    const key = `${entry.unit} ${looseKey(entry.printed)}`;
    if (seen.has(key)) throw new Error(`${file}: two wargear names for ${key}`);
    seen.add(key);
    return entry;
  });
}

export function parseAliases(text: string, file: string): Alias[] {
  const top = asObject(parseJson(text, file), file);
  return asRecords(top.aliases, file).map((row) => {
    const source = requireString(row, 'source', file);
    if (source !== 'faction-pack' && source !== 'gdc' && source !== 'wahapedia')
      throw new Error(`${file}: unknown alias source "${source}"`);
    return {
      faction: requireString(row, 'faction', file),
      source,
      official: requireString(row, 'official', file),
      sourceName: requireString(row, 'sourceName', file),
      reason: requireString(row, 'reason', file),
    };
  });
}
