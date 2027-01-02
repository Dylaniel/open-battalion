import { describe, it, expect } from 'vitest';
import type { Army } from '../types/army';
import {
  applyArmyEdit,
  buildNewArmy,
  getArmyEditFormError,
  getArmyFormError,
  getPointsTextError,
  parsePointsText,
  type ArmyFormValues,
} from './armyForm';

const baseArmy = (extra: Partial<Army> = {}): Army => ({
  id: 'army-1',
  armyName: 'Test Army',
  edition: '10th',
  faction: 'Orks',
  detachment: 'War Horde',
  points: 2000,
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits: [],
  ...extra,
});

describe('buildNewArmy', () => {
  const values = {
    armyName: 'New',
    faction: 'Orks',
    subFaction: undefined,
    detachment: 'War Horde',
    points: 1000,
    note: '  ',
  };

  it('makes an empty army of the edition it is given, leaving a blank note out', () => {
    for (const edition of ['10th', '11th'] as const) {
      const { id, ...empty } = baseArmy({ edition, armyName: 'New', points: 1000 });
      expect(id).toBe('army-1');
      expect(buildNewArmy(values, edition)).toStrictEqual({ ...empty, subFaction: undefined });
    }
  });

  it('keeps a trimmed note', () => {
    expect(buildNewArmy({ ...values, note: ' Event ' }, '10th').note).toBe('Event');
  });
});

const valid: ArmyFormValues = {
  armyName: 'Test Army',
  faction: 'Orks',
  detachment: 'War Horde',
  points: 2000,
};

describe('getArmyFormError', () => {
  it('returns null for a valid form', () => {
    expect(getArmyFormError(valid)).toBeNull();
  });

  it('asks for a name, faction and detachment, in that order', () => {
    expect(getArmyFormError({ ...valid, armyName: '   ' })).toBe('Enter an army name.');
    expect(getArmyFormError({ ...valid, faction: '' })).toBe('Select a faction.');
    expect(getArmyFormError({ ...valid, detachment: '' })).toBe(
      'Select a detachment before saving.'
    );
    expect(getArmyFormError({ armyName: '', faction: '', detachment: '', points: 0 })).toBe(
      'Enter an army name.'
    );
  });

  it('requires points to be a whole number of at least 1', () => {
    for (const points of [0, -5, 1.5, NaN]) {
      expect(getArmyFormError({ ...valid, points })).toBe(
        'Points must be a whole number of at least 1.'
      );
    }
    expect(getArmyFormError({ ...valid, points: 1 })).toBeNull();
  });

  it('accepts a points limit of exactly 4,000 and refuses 4,001', () => {
    expect(getArmyFormError({ ...valid, points: 4000 })).toBeNull();
    expect(getArmyFormError({ ...valid, points: 4001 })).toBe(
      'Points limit must be at most 4,000.'
    );
  });
});

describe('parsePointsText and getPointsTextError', () => {
  const WHOLE = 'Points must be a whole number of at least 1.';

  it('accepts plain whole numbers in range, with surrounding spaces', () => {
    expect(parsePointsText('2000')).toBe(2000);
    expect(parsePointsText(' 1 ')).toBe(1);
    expect(getPointsTextError('2000')).toBeNull();
    expect(getPointsTextError('4000')).toBeNull();
    expect(getPointsTextError('007')).toBeNull();
  });

  it('refuses a fraction, an exponent, zero, a negative and an empty value, with the whole-number message', () => {
    for (const text of [
      '1.5',
      '1e3',
      '0',
      '-5',
      '',
      '   ',
      'abc',
      '12abc',
      '1,000',
      '+5',
      '0x10',
    ]) {
      expect(getPointsTextError(text), JSON.stringify(text)).toBe(WHOLE);
    }
  });

  it('refuses a value above the ceiling with the ceiling message, however long', () => {
    expect(getPointsTextError('4001')).toBe('Points limit must be at most 4,000.');
    expect(getPointsTextError('5000000000')).toBe('Points limit must be at most 4,000.');
    expect(getPointsTextError('9'.repeat(400))).toBe('Points limit must be at most 4,000.');
  });

  it('gives NaN, never a quietly changed number, for text that is not whole digits', () => {
    expect(parsePointsText('1.5')).toBeNaN();
    expect(parsePointsText('1e3')).toBeNaN();
    expect(parsePointsText('')).toBeNaN();
  });
});

describe('applyArmyEdit', () => {
  it('sets and trims note, and edits it cleanly', () => {
    const added = applyArmyEdit(baseArmy(), { note: '  Alice @ GT  ' });
    expect(added.note).toBe('Alice @ GT');

    const updated = applyArmyEdit(added, { note: '  Bob  ', armyName: 'Renamed' });
    expect(updated.note).toBe('Bob');
    expect(updated.armyName).toBe('Renamed');
  });

  it('removes the note property completely when cleared, blank, or undefined', () => {
    const prev = baseArmy({ note: 'Alice' });
    for (const cleared of ['', '   ', undefined]) {
      const next = applyArmyEdit(prev, { note: cleared });
      expect('note' in next).toBe(false);
    }
  });

  it('omits subFaction cleanly when undefined and always preserves prevArmy.id', () => {
    const prev = baseArmy({ id: 'keep-id', faction: 'Space Marines', subFaction: 'Blood Angels' });
    const next = applyArmyEdit(prev, {
      id: 'evil-id',
      faction: 'Orks',
      subFaction: undefined,
    });
    expect(next.id).toBe('keep-id');
    expect(next.faction).toBe('Orks');
    expect('subFaction' in next).toBe(false);
  });
});

describe('applyArmyEdit and the edition (task 11.02)', () => {
  it.each<['10th' | '11th', '10th' | '11th']>([
    ['10th', '11th'],
    ['11th', '10th'],
  ])('keeps a %s army as it is when the form data says %s', (edition, other) => {
    const next = applyArmyEdit(baseArmy({ edition }), { edition: other, armyName: 'Renamed' });
    expect(next.edition).toBe(edition);
    expect(next.armyName).toBe('Renamed');
    expect(applyArmyEdit(baseArmy({ edition }), { edition: undefined }).edition).toBe(edition);
  });
});

describe('11th multi-detachment and battleSize form helpers (task 28.51)', () => {
  it('builds 11th armies with synced detachment, detachments[] and battleSize, while omitting them on 10th', () => {
    const eleventh = buildNewArmy(
      {
        armyName: 'Strike List',
        faction: 'Space Marines',
        subFaction: undefined,
        detachment: '',
        detachments: ['Assault Brethren', 'Ironstorm Spearhead'],
        battleSize: 'strike-force',
        points: 2000,
        note: '',
      },
      '11th'
    );
    expect(eleventh.detachment).toBe('Assault Brethren');
    expect(eleventh.detachments).toEqual(['Assault Brethren', 'Ironstorm Spearhead']);
    expect(eleventh.battleSize).toBe('strike-force');

    const tenth = buildNewArmy(
      {
        armyName: 'Old List',
        faction: 'Orks',
        subFaction: undefined,
        detachment: 'War Horde',
        detachments: ['War Horde'],
        battleSize: 'strike-force',
        points: 2000,
        note: '',
      },
      '10th'
    );
    expect('detachments' in tenth).toBe(false);
    expect('battleSize' in tenth).toBe(false);
  });

  it('requires at least one detachment for 11th forms and syncs edits cleanly', () => {
    expect(
      getArmyFormError({
        armyName: 'Strike List',
        faction: 'Space Marines',
        edition: '11th',
        detachment: '',
        detachments: [],
        points: 2000,
      })
    ).toBe('Select at least one detachment before saving.');
    expect(
      getArmyFormError({
        armyName: 'Strike List',
        faction: 'Space Marines',
        edition: '11th',
        detachment: '',
        detachments: ['Assault Brethren'],
        points: 2000,
      })
    ).toBeNull();

    const edited = applyArmyEdit(
      baseArmy({ edition: '11th', detachments: ['A'], battleSize: 'incursion' }),
      {
        detachments: ['B', 'C'],
        battleSize: 'custom',
      }
    );
    expect(edited.detachment).toBe('B');
    expect(edited.detachments).toEqual(['B', 'C']);
    expect(edited.battleSize).toBe('custom');

    const tenthEdited = applyArmyEdit(baseArmy({ edition: '10th' }), {
      detachments: ['War Horde'],
      battleSize: 'incursion',
    });
    expect('detachments' in tenthEdited).toBe(false);
    expect('battleSize' in tenthEdited).toBe(false);
  });

  it('refuses Strike Force -> Incursion 3/2 DP on create and edit, while allowing rename/reduce of over-budget saves', () => {
    const meta = [
      {
        id: 'ironstorm',
        name: 'Ironstorm Spearhead',
        dpCost: 2,
        forceDispositions: ['PRIORITY ASSETS'],
        uniqueTags: ['IRONSTORM'],
        enhancements: [],
      },
      {
        id: 'assault-brethren',
        name: 'Assault Brethren',
        dpCost: 1,
        forceDispositions: ['TAKE AND HOLD'],
        uniqueTags: ['DOCTRINES'],
        enhancements: [],
      },
      {
        id: 'devastator-brethren',
        name: 'Devastator Brethren',
        dpCost: 1,
        forceDispositions: ['PURGE THE FOE'],
        uniqueTags: ['DOCTRINES'],
        enhancements: [],
      },
    ];

    // Create with 2+1 = 3 DP at Incursion -> refused
    expect(
      getArmyFormError({
        armyName: 'Incursion List',
        faction: 'Space Marines',
        edition: '11th',
        detachment: 'Ironstorm Spearhead',
        detachments: ['Ironstorm Spearhead', 'Assault Brethren'],
        battleSize: 'incursion',
        points: 1000,
        detachmentMeta: meta,
      })
    ).toBe('Selected detachments require 3 DP, exceeding the 2 DP budget.');

    // Create with UNIQUE collision -> refused
    expect(
      getArmyFormError({
        armyName: 'Bad Unique',
        faction: 'Space Marines',
        edition: '11th',
        detachment: 'Assault Brethren',
        detachments: ['Assault Brethren', 'Devastator Brethren'],
        battleSize: 'strike-force',
        points: 2000,
        detachmentMeta: meta,
      })
    ).toBe('Conflicts between Assault Brethren and Devastator Brethren (UNIQUE: DOCTRINES).');

    // Edit via getArmyEditFormError: legal Strike Force 3/3 -> Incursion 3/2 -> refused
    expect(
      getArmyEditFormError(
        baseArmy({
          edition: '11th',
          faction: 'Space Marines',
          detachment: 'Ironstorm Spearhead',
          detachments: ['Ironstorm Spearhead', 'Assault Brethren'],
          battleSize: 'strike-force',
          points: 2000,
        }),
        {
          armyName: 'Switched',
          faction: 'Space Marines',
          detachment: 'Ironstorm Spearhead',
          detachments: ['Ironstorm Spearhead', 'Assault Brethren'],
          battleSize: 'incursion',
          points: 1000,
          detachmentMeta: meta,
          previousDetachmentMeta: meta,
        }
      )
    ).toBe('Selected detachments require 3 DP, exceeding the 2 DP budget.');

    // Edit: rename already-over-budget saved army (3/2 -> 3/2) -> allowed
    const savedOver = {
      detachments: ['Ironstorm Spearhead', 'Assault Brethren'],
      battleSize: 'incursion' as const,
      points: 1000,
    };
    expect(
      getArmyFormError({
        armyName: 'Renamed Over-Budget',
        faction: 'Space Marines',
        edition: '11th',
        detachment: 'Ironstorm Spearhead',
        detachments: ['Ironstorm Spearhead', 'Assault Brethren'],
        battleSize: 'incursion',
        points: 1000,
        detachmentMeta: meta,
        previousDetachments: savedOver,
      })
    ).toBeNull();

    // Edit: reduce over-budget army (3/2 -> 2/2) -> allowed
    expect(
      getArmyFormError({
        armyName: 'Reduced',
        faction: 'Space Marines',
        edition: '11th',
        detachment: 'Ironstorm Spearhead',
        detachments: ['Ironstorm Spearhead'],
        battleSize: 'incursion',
        points: 1000,
        detachmentMeta: meta,
        previousDetachments: savedOver,
      })
    ).toBeNull();
  });
});
