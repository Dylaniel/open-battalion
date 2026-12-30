/**
 * Statlines a datasheet prints for something that is not one of its models (`Unit.extraProfiles`):
 * a pilot on the table only once his Knight is destroyed, a model added during play. They never
 * count: no model group, points, limits or gear. BSData ids and unit names only. No side effects,
 * so tests can import it.
 */

import type { ExtraProfile, UnitStats, Weapon } from '../../src/types/army';
import { attr, listOf } from './common';
import type { XmlNode } from './common';

export interface ExtraProfileRow {
  datasheetId: string;
  /** BSData id of the Unit profile. */
  profileId: string;
  /** BSData id of the entry that holds the profile and its own weapons; without it no weapons. */
  entryId?: string;
  /** Print's name where the profile's is another. */
  name?: string;
}

const HORRORS = 'Blue Horror/Brimstone Horror';

export const EXTRA_PROFILES: readonly ExtraProfileRow[] = [
  // Canis Rex: Sir Hekhtur, its pilot (`EXCLUDED_MODEL_ENTRIES`), with his two weapons.
  {
    datasheetId: '55fb-9c91-1a4f-3037',
    profileId: '5174-754e-83a-30f',
    entryId: 'a41b-81a0-ca89-75c1',
  },
  // Pink Horrors of the Chaos Daemons and of the Thousand Sons. Their weapons are on the unit.
  { datasheetId: 'e7b8-aa40-6da7-778e', profileId: '02ca-ba62-f305-1c51', name: HORRORS },
  { datasheetId: '4c73-cbd1-f052-80c3', profileId: 'd883-9294-db9f-f1fd', name: HORRORS },
];

/** The node of this id among a node, its inline entries and groups, or their profiles. */
const find = (node: XmlNode, id: string): XmlNode | undefined => {
  if (attr(node, 'id') === id) return node;
  const children = listOf(node, 'selectionEntries', 'selectionEntry').concat(
    listOf(node, 'selectionEntryGroups', 'selectionEntryGroup')
  );
  for (const child of listOf(node, 'profiles', 'profile').concat(children)) {
    const found = find(child, id);
    if (found !== undefined) return found;
  }
  return undefined;
};

export interface ExtraProfileRead {
  stats: (profile: XmlNode) => UnitStats | undefined;
  weapons: (entry: XmlNode) => Weapon[];
}

/**
 * The extra statlines of one datasheet. `met` collects the profiles read; `problems` the rows of
 * this datasheet whose profile or entry it does not hold.
 */
export const extraProfilesOf = (
  datasheet: XmlNode,
  read: ExtraProfileRead,
  met: Set<string>,
  problems: Set<string>,
  table: readonly ExtraProfileRow[] = EXTRA_PROFILES
): ExtraProfile[] => {
  const profiles: ExtraProfile[] = [];
  table
    .filter((row) => row.datasheetId === attr(datasheet, 'id'))
    .forEach((row) => {
      const holder = row.entryId === undefined ? datasheet : find(datasheet, row.entryId);
      const profile = holder === undefined ? undefined : find(holder, row.profileId);
      const stats = profile === undefined ? undefined : read.stats(profile);
      const name = row.name ?? (profile === undefined ? undefined : attr(profile, 'name'));
      if (holder === undefined || stats === undefined || name === undefined) {
        problems.add(row.datasheetId + ': no Unit profile ' + row.profileId);
        return;
      }
      const extra: ExtraProfile = { name, stats };
      if (row.entryId !== undefined) {
        extra.weapons = read.weapons(holder);
        if (extra.weapons.length === 0)
          problems.add(row.datasheetId + ': no weapons in entry ' + row.entryId);
      }
      met.add(row.profileId);
      profiles.push(extra);
    });
  return profiles;
};

/** The listed profiles no datasheet held. */
export const unusedExtraProfiles = (
  met: ReadonlySet<string>,
  table: readonly ExtraProfileRow[] = EXTRA_PROFILES
): string[] => table.filter((row) => !met.has(row.profileId)).map((row) => row.profileId);
