import { describe, expect, it } from 'vitest';
import { TENTH_COPY_LIMITS } from '../editions/tenthCopyLimits';
import type { Army, Unit } from '../types/army';
import {
  countUnitCopies,
  formatCopyRefusal,
  getCopyGrowthError,
  getUnitCopyKey,
} from './unitCopyLimits';

const unit = (name: string, role: Unit['role'] = 'ELITES'): Unit =>
  ({ id: name, name, role }) as Unit;
const stubOf = (name: string): Unit => ({ ...unit(name), missingDatasheet: true });

const army = (units: Partial<Army>): Army => ({
  id: 'a',
  armyName: 'A',
  edition: '10th',
  faction: 'Space Marines',
  detachment: 'Gladius Task Force',
  points: 2000,
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits: [],
  ...units,
});

const copies = (name: string, count: number, role?: Unit['role']): Unit[] =>
  Array.from({ length: count }, () => unit(name, role));

const refusal = (current: Unit[], added: Unit): string | null =>
  getCopyGrowthError(
    army({ otherDatasheets: current }),
    army({ otherDatasheets: [...current, added] }),
    TENTH_COPY_LIMITS
  );

describe('getUnitCopyKey', () => {
  const key = (name: string): string => getUnitCopyKey(name, TENTH_COPY_LIMITS);

  it('drops the [Legends] tag, case and curly apostrophes, but keeps [Crucible]', () => {
    expect(key(' Prince Yriel [Legends] ')).toBe(key('Prince Yriel'));
    expect(key('Gaunt’s Ghosts')).toBe(key("gaunt's ghosts"));
    expect(key('Archon [Crucible]')).not.toBe(key('Archon'));
  });

  it.each(TENTH_COPY_LIMITS.sameNames.map((names) => [names.join(' / '), names]))(
    'counts %s together',
    (_label, names) => {
      expect(new Set(names.map(key)).size).toBe(1);
    }
  );

  it('keeps names that print does not join apart', () => {
    expect(key('Ripper Swarms (Parasite of Mortrex)')).not.toBe(key('Ripper Swarms'));
  });
});

describe('getCopyGrowthError', () => {
  it('refuses the 4th ordinary, 7th Battleline or Transport and 2nd unique unit', () => {
    expect(refusal(copies('Hellblaster Squad', 2), unit('Hellblaster Squad'))).toBeNull();
    expect(refusal(copies('Hellblaster Squad', 3), unit('Hellblaster Squad'))).toBe(
      'An army can have no more than 3 Hellblaster Squad units.'
    );
    for (const role of ['TROOPS', 'DEDICATED_TRANSPORT'] as const) {
      expect(refusal(copies('Rhino', 5, role), unit('Rhino', role))).toBeNull();
      expect(refusal(copies('Rhino', 6, role), unit('Rhino', role))).toBe(
        'An army can have no more than 6 Rhino units.'
      );
    }
    expect(refusal([], unit('Abaddon the Despoiler', 'HQ'))).toBeNull();
    expect(
      refusal([unit('Abaddon the Despoiler', 'HQ')], unit('Abaddon the Despoiler', 'HQ'))
    ).toBe('An army can have only one Abaddon the Despoiler.');
  });

  it('holds a unique Battleline or transport unit to one', () => {
    const tank = unit('Wardens of Ultramar', 'TROOPS');
    expect(refusal([tank], tank)).not.toBeNull();
  });

  it('names both units when two names count together', () => {
    expect(refusal([unit('Captain Titus')], unit('Lieutenant Titus'))).toBe(
      'An army can have only one of Captain Titus and Lieutenant Titus.'
    );
    const marks = [unit('Khorne Soul Grinder'), ...copies('Nurgle Soul Grinder', 2)];
    expect(refusal(marks, unit('Tzeentch Soul Grinder'))).toBe(
      'An army can have no more than 3 units of Khorne Soul Grinder and Nurgle Soul Grinder and Tzeentch Soul Grinder in total.'
    );
  });

  it('counts every section and stubs, and allows what does not grow an over-limit count', () => {
    const stub = stubOf('Hellblaster Squad');
    const over = army({
      characters: [stub],
      alliedUnits: [stub],
      otherDatasheets: copies('Hellblaster Squad', 2),
    });
    const edited = army({ ...over, otherDatasheets: copies('Hellblaster Squad', 1) });
    const other = army({ ...over, battleline: [unit('Intercessor Squad', 'TROOPS')] });
    expect(countUnitCopies(over, TENTH_COPY_LIMITS).get('hellblaster squad')?.count).toBe(4);
    expect(getCopyGrowthError(over, over, TENTH_COPY_LIMITS)).toBeNull();
    expect(getCopyGrowthError(over, edited, TENTH_COPY_LIMITS)).toBeNull();
    expect(getCopyGrowthError(over, other, TENTH_COPY_LIMITS)).toBeNull();
    expect(refusal(copies('Hellblaster Squad', 4), unit('Hellblaster Squad'))).not.toBeNull();
  });
});

describe('formatCopyRefusal', () => {
  it('takes its number from the count', () => {
    expect(formatCopyRefusal({ names: ['X'], count: 8, limit: 6 })).toBe(
      'An army can have no more than 6 X units.'
    );
  });
});
