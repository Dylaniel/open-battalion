import { describe, expect, it } from 'vitest';
import type { Weapon } from '../../src/types/army';
import type { XmlNode } from './common';
import { extraProfilesOf, unusedExtraProfiles } from './extraProfiles';
import type { ExtraProfileRow } from './extraProfiles';
import { statsFromProfile } from './modelEntries';

/** Invented ids, names and numbers throughout. */
const profile = (id: string, name: string): XmlNode => ({
  '@_id': id,
  '@_name': name,
  '@_typeName': 'Unit',
  characteristics: {
    characteristic: [
      ['M', '5"'],
      ['T', '2'],
      ['SV', '6+'],
      ['W', '1'],
      ['LD', '7+'],
      ['OC', '0'],
    ].map(([characteristic, value]) => ({ '@_name': characteristic, '#text': value })),
  },
});

const sheet: XmlNode = {
  '@_id': 'sheet',
  profiles: { profile: [profile('own', 'Spare Widget (ref. only)')] },
  selectionEntries: {
    selectionEntry: [
      {
        '@_id': 'pilot',
        '@_type': 'model',
        profiles: { profile: [profile('pilot-line', 'Pilot')] },
      },
    ],
  },
};

const weapon = { id: 'stick', name: 'Stick' } as Weapon;
const read = { stats: statsFromProfile, weapons: (): Weapon[] => [weapon] };
const table: ExtraProfileRow[] = [
  { datasheetId: 'sheet', profileId: 'pilot-line', entryId: 'pilot' },
  { datasheetId: 'sheet', profileId: 'own', name: 'Spare Widget' },
  { datasheetId: 'elsewhere', profileId: 'other' },
];
const line = {
  movement: 5,
  toughness: 2,
  save: '6+',
  wounds: 1,
  leadership: '7+',
  objectiveControl: 0,
};

describe('extraProfilesOf', () => {
  it('reads the listed profiles of one datasheet, weapons only where an entry holds them', () => {
    const met = new Set<string>();
    const problems = new Set<string>();
    expect(extraProfilesOf(sheet, read, met, problems, table)).toEqual([
      { name: 'Pilot', stats: line, weapons: [weapon] },
      { name: 'Spare Widget', stats: line },
    ]);
    expect(problems.size).toBe(0);
    expect(unusedExtraProfiles(met, table)).toEqual(['other']);
  });

  it('gives nothing for a datasheet with no row', () => {
    expect(extraProfilesOf({ '@_id': 'plain' }, read, new Set(), new Set(), table)).toEqual([]);
  });

  it('records a row whose profile, entry or weapons are not there', () => {
    const problems = new Set<string>();
    extraProfilesOf(sheet, read, new Set(), problems, [
      { datasheetId: 'sheet', profileId: 'gone' },
    ]);
    extraProfilesOf(sheet, read, new Set(), problems, [
      { datasheetId: 'sheet', profileId: 'own', entryId: 'gone' },
    ]);
    extraProfilesOf(sheet, { ...read, weapons: () => [] }, new Set(), problems, [table[0]]);
    expect(problems.size).toBe(3);
  });
});
