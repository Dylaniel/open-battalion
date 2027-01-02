import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { FACTION_DETACHMENTS } from '../data/detachments';
import { SUB_FACTIONS } from '../data/subFactions';
import {
  getArmyDetachments,
  getDetachmentMetaList,
  getDetachmentOptions,
  getParentFaction,
  getRosterName,
  getStoredRosterName,
  isStoredChapter,
  changeFaction,
  changeSubFaction,
  formatFactionLabel,
  getSubFactions,
  isSubFactionOf,
  resolveFactionSelection,
  unitMatchesArmy,
} from './subFactions';
import { fakeEleventhEdition } from './testEditions';
import { SUPPORTED_FACTIONS, getFactionDataSlug } from './unitUtils';
import { HAS_REAL_DATA, REAL_DATA_DIR } from './testRealData';

const NEW_CHAPTERS = [
  'Ultramarines',
  'Imperial Fists',
  'Iron Hands',
  'Raven Guard',
  'Salamanders',
  'White Scars',
];

const FACTIONS_DIR = REAL_DATA_DIR;

describe('Space Marines sub-factions', () => {
  it('lists the eleven chapters', () => {
    expect([...getSubFactions('Space Marines', '10th')].sort()).toEqual(
      [
        'Black Templars',
        'Blood Angels',
        'Dark Angels',
        'Deathwatch',
        'Space Wolves',
        ...NEW_CHAPTERS,
      ].sort()
    );
  });

  it.each(NEW_CHAPTERS)(
    '%s is a sub-faction of Space Marines and not a top-level faction',
    (chapter) => {
      expect(isSubFactionOf('Space Marines', chapter, '10th')).toBe(true);
      expect(getParentFaction(chapter, '10th')).toBe('Space Marines');
      expect(SUPPORTED_FACTIONS).not.toContain(chapter);
    }
  );

  it.each(NEW_CHAPTERS)(
    '%s: the chapter given as the faction resolves to Space Marines plus sub-faction',
    (chapter) => {
      expect(resolveFactionSelection(chapter, undefined, '10th')).toEqual({
        faction: 'Space Marines',
        subFaction: chapter,
      });
      expect(getRosterName('Space Marines', chapter, '10th')).toBe(chapter);
    }
  );

  it.each(NEW_CHAPTERS)(
    '%s: unitMatchesArmy keeps its units and drops base-stamped ones',
    (chapter) => {
      expect(unitMatchesArmy(chapter, 'Space Marines', chapter, '10th')).toBe(true);
      expect(unitMatchesArmy('Space Marines', 'Space Marines', chapter, '10th')).toBe(false);
      expect(unitMatchesArmy('Blood Angels', 'Space Marines', chapter, '10th')).toBe(false);
    }
  );

  it('a chapter is not a sub-faction of another faction', () => {
    expect(isSubFactionOf('Chaos Space Marines', 'Ultramarines', '10th')).toBe(false);
    expect(getRosterName('Orks', 'Ultramarines', '10th')).toBe('Orks');
  });

  it('offers the Space Marines detachments plus the chapter own ones', () => {
    const generic = FACTION_DETACHMENTS['Space Marines'];
    const ultra = getDetachmentOptions('Space Marines', 'Ultramarines', '10th');
    expect(ultra).toEqual([...generic, 'Blade of Ultramar', 'Reclamation Force']);
    expect(getDetachmentOptions('Space Marines', 'Imperial Fists', '10th')).toContain(
      "Emperor's Shield"
    );
    expect(getDetachmentOptions('Space Marines', 'White Scars', '10th')).not.toContain(
      'Blade of Ultramar'
    );
  });

  it.runIf(HAS_REAL_DATA)(
    'every sub-faction has a faction data file named by getFactionDataSlug',
    () => {
      Object.values(SUB_FACTIONS)
        .flat()
        .forEach((chapter: string) => {
          const file = path.join(FACTIONS_DIR, `${getFactionDataSlug(chapter)}.json`);
          expect(fs.existsSync(file), file).toBe(true);
        });
    }
  );
});

describe("Emperor's Children", () => {
  it('is a standalone supported faction, not a sub-faction', () => {
    expect(SUPPORTED_FACTIONS).toContain("Emperor's Children");
    expect(getParentFaction("Emperor's Children", '10th')).toBeUndefined();
    expect(resolveFactionSelection("Emperor's Children", undefined, '10th')).toEqual({
      faction: "Emperor's Children",
    });
    expect(getSubFactions("Emperor's Children", '10th')).toEqual([]);
  });

  it('has its own detachments', () => {
    expect(getDetachmentOptions("Emperor's Children", undefined, '10th').length).toBeGreaterThan(0);
    expect(getDetachmentOptions("Emperor's Children", undefined, '10th')).toContain(
      'Mercurial Host'
    );
  });

  it('maps its name to the file the parser writes', () => {
    expect(getFactionDataSlug("Emperor's Children")).toBe('emperor-s-children');
  });

  it.runIf(HAS_REAL_DATA)("has an Emperor's Children data file", () => {
    expect(fs.existsSync(path.join(FACTIONS_DIR, 'emperor-s-children.json'))).toBe(true);
  });

  it.runIf(HAS_REAL_DATA)('every supported faction has a data file', () => {
    SUPPORTED_FACTIONS.forEach((faction: string) => {
      const file = path.join(FACTIONS_DIR, `${getFactionDataSlug(faction)}.json`);
      expect(fs.existsSync(file), file).toBe(true);
    });
  });
});

describe('Ynnari', () => {
  it('is not offered (BSData marks its catalogue obsolete)', () => {
    expect(SUPPORTED_FACTIONS).not.toContain('Ynnari');
    expect(fs.existsSync(path.join(FACTIONS_DIR, 'ynnari.json'))).toBe(false);
  });
});

describe('the edition argument', () => {
  const chapters: string[] = Object.values(SUB_FACTIONS).flat();
  const value = { faction: 'Space Marines', detachment: 'Gladius Task Force' };

  it.each(chapters)('11th does not borrow 10th chapters or detachments for %s', (chapter) => {
    const is11thChapter = [
      'Black Templars',
      'Blood Angels',
      'Dark Angels',
      'Deathwatch',
      'Space Wolves',
    ].includes(chapter);
    expect(isSubFactionOf('Space Marines', chapter, '11th')).toBe(is11thChapter);
    if (!is11thChapter) {
      expect(getParentFaction(chapter, '11th')).toBeUndefined();
      expect(resolveFactionSelection(chapter, undefined, '11th')).toEqual({ faction: chapter });
      expect(getRosterName('Space Marines', chapter, '11th')).toBe('Space Marines');
      expect(unitMatchesArmy('Space Marines', 'Space Marines', chapter, '11th')).toBe(true);
      expect(unitMatchesArmy(chapter, 'Space Marines', chapter, '11th')).toBe(false);
      expect(
        formatFactionLabel({ faction: 'Space Marines', subFaction: chapter, edition: '11th' })
      ).toBe('Space Marines');
    } else {
      expect(getParentFaction(chapter, '11th')).toBe('Space Marines');
      expect(
        formatFactionLabel({ faction: 'Space Marines', subFaction: chapter, edition: '11th' })
      ).toBe(`Space Marines — ${chapter}`);
    }
  });

  it('11th uses its own detachment lists and clears unknown detachments on sub-faction change', () => {
    expect(getDetachmentOptions('Unknown Faction', undefined, '11th')).toEqual([]);
    expect(changeSubFaction(value, '', '11th').detachment).toBe('Gladius Task Force');
    expect(
      changeSubFaction({ faction: 'Orks', detachment: 'Not A Detachment' }, '', '11th').detachment
    ).toBe('');
  });
});

describe('a saved army’s chapter (task 11.02)', () => {
  it('is judged by an edition that has factions', () => {
    expect(isStoredChapter('Space Marines', 'Blood Angels', '10th')).toBe(true);
    expect(isStoredChapter('Orks', 'Blood Angels', '10th')).toBe(false);
    expect(getStoredRosterName('Orks', 'Blood Angels', '10th')).toBe('Orks');
    expect(getStoredRosterName('Space Marines', 'Blood Angels', '10th')).toBe('Blood Angels');
  });

  it('is judged by real 11th factions and taken as stored for an edition with no factions', () => {
    expect(isStoredChapter('Space Marines', 'Blood Angels', '11th')).toBe(true);
    expect(isStoredChapter('Space Marines', 'Anything', '11th')).toBe(false);
    const restore = fakeEleventhEdition({ factions: [], subFactions: {} });
    try {
      expect(isStoredChapter('Space Marines', 'Anything', '11th')).toBe(true);
      expect(getStoredRosterName('Space Marines', 'Anything', '11th')).toBe('Anything');
      expect(getStoredRosterName('Space Marines', undefined, '11th')).toBe('Space Marines');
    } finally {
      restore();
    }
  });

  it.each(['', ' ', ' \t\n'])('is never blank (%j), in any edition', (blank) => {
    for (const edition of ['10th', '11th'] as const) {
      expect(isStoredChapter('Space Marines', blank, edition), edition).toBe(false);
      expect(getStoredRosterName('Space Marines', blank, edition), edition).toBe('Space Marines');
    }
  });
});

describe('11th explicit sub-faction detachments and multi-detachment form helpers (task 28.51)', () => {
  it('replaces parent detachments when explicitSubFactionDetachments is true (no BA/BT union)', () => {
    const restore = fakeEleventhEdition({
      explicitSubFactionDetachments: true,
      detachments: {
        'Space Marines': ['Gladius Task Force', 'Blade of Ultramar'],
        'Blood Angels': ['Gladius Task Force', 'Angelic Inheritors'],
      },
      detachmentMeta: {
        'Space Marines': [
          {
            id: 'gladius',
            name: 'Gladius Task Force',
            dpCost: 3,
            forceDispositions: ['TAKE AND HOLD'],
            uniqueTags: [],
            enhancements: [],
          },
          {
            id: 'blade',
            name: 'Blade of Ultramar',
            dpCost: 2,
            forceDispositions: ['PRIORITY ASSETS'],
            uniqueTags: [],
            enhancements: [],
          },
        ],
        'Blood Angels': [
          {
            id: 'gladius',
            name: 'Gladius Task Force',
            dpCost: 3,
            forceDispositions: ['TAKE AND HOLD'],
            uniqueTags: [],
            enhancements: [],
          },
          {
            id: 'angelic',
            name: 'Angelic Inheritors',
            dpCost: 3,
            forceDispositions: ['PRIORITY ASSETS'],
            uniqueTags: [],
            enhancements: [],
          },
        ],
      },
    });
    try {
      expect(getDetachmentOptions('Space Marines', undefined, '11th')).toEqual([
        'Gladius Task Force',
        'Blade of Ultramar',
      ]);
      expect(getDetachmentOptions('Space Marines', 'Blood Angels', '11th')).toEqual([
        'Gladius Task Force',
        'Angelic Inheritors',
      ]);
      expect(
        getDetachmentMetaList('Space Marines', 'Blood Angels', '11th').map((m) => m.id)
      ).toEqual(['gladius', 'angelic']);

      const changed = changeSubFaction(
        {
          faction: 'Space Marines',
          subFaction: undefined,
          detachment: 'Blade of Ultramar',
          detachments: ['Blade of Ultramar', 'Gladius Task Force'],
        },
        'Blood Angels',
        '11th'
      );
      expect(changed).toEqual({
        faction: 'Space Marines',
        subFaction: 'Blood Angels',
        detachment: 'Gladius Task Force',
        detachments: ['Gladius Task Force'],
      });
      expect(changeFaction('Orks', true)).toEqual({
        faction: 'Orks',
        detachment: '',
        detachments: [],
      });
    } finally {
      restore();
    }
  });

  it('getArmyDetachments prefers non-empty detachments array and falls back to detachment', () => {
    expect(getArmyDetachments({ detachment: 'War Horde' })).toEqual(['War Horde']);
    expect(
      getArmyDetachments({
        detachment: 'Assault Brethren',
        detachments: ['Assault Brethren', 'Ironstorm Spearhead'],
      })
    ).toEqual(['Assault Brethren', 'Ironstorm Spearhead']);
    expect(getArmyDetachments({ detachment: '', detachments: [] })).toEqual([]);
  });
});
