import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import type { Army, Unit, UnitRole } from '../types/army';
import {
  describeSectionMoves,
  isOfferedUnder,
  moveArmiesToRoleSections,
  moveUnitsToRoleSections,
} from './armyCategories';
import { HAS_REAL_DATA, REAL_DATA_DIR } from './testRealData';
import { fakeSheet } from './testEditions';

const unit = (id: string, role: UnitRole, extra: Partial<Unit> = {}): Unit =>
  fakeSheet(id, 'Orks', 10, { role, ...extra });

const army = (extra: Partial<Army> = {}): Army => ({
  id: 'a',
  armyName: 'Test',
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

const ids = (units: Unit[]): string[] => units.map((entry) => entry.id);

describe('moveUnitsToRoleSections', () => {
  it('moves every misplaced unit, appended after those already there, in the order read', () => {
    const before = army({
      characters: [unit('boss', 'HQ'), unit('warden', 'ELITES', { isWarlord: true })],
      battleline: [unit('tank', 'HEAVY_SUPPORT')],
      otherDatasheets: [unit('old', 'ELITES'), unit('priest', 'HQ'), unit('truk', 'FLYER')],
      dedicatedTransports: [unit('grots', 'TROOPS')],
    });
    const { army: after, moves } = moveUnitsToRoleSections(before);

    expect(ids(after.characters)).toEqual(['boss', 'priest']);
    expect(ids(after.battleline)).toEqual(['grots']);
    expect(ids(after.dedicatedTransports)).toEqual([]);
    expect(ids(after.otherDatasheets)).toEqual(['old', 'truk', 'warden', 'tank']);
    expect(after.otherDatasheets[2].isWarlord).toBeUndefined();
    expect(moves.map((move) => [move.unitName, move.section, move.lostWarlord])).toEqual([
      ['Name of warden', 'Other Datasheets', true],
      ['Name of tank', 'Other Datasheets', false],
      ['Name of grots', 'Battleline', false],
      ['Name of priest', 'Characters', false],
    ]);
    // The input is not edited, and each unit keeps everything else.
    expect(before.characters[1].isWarlord).toBe(true);
    expect(after.characters[1]).toEqual(before.otherDatasheets[1]);
  });

  it('leaves stubs, Allied Units, unknown roles and 11th edition armies alone', () => {
    const misplaced = army({
      characters: [unit('stub', 'ELITES', { missingDatasheet: true, isWarlord: true })],
      battleline: [unit('odd', 'MYSTERY' as UnitRole)],
      alliedUnits: [unit('ally', 'HQ')],
    });
    const result = moveUnitsToRoleSections(misplaced);
    expect(result.army).toBe(misplaced);
    expect(result.moves).toEqual([]);

    const eleventh = army({ edition: '11th', otherDatasheets: [unit('priest', 'HQ')] });
    expect(moveUnitsToRoleSections(eleventh).army).toBe(eleventh);
  });

  it('offers allied units under Allied Units only and moves misplaced saved ones there without Warlord', () => {
    const ambull = unit('ambull-legends', 'HQ', { allyGroup: 'unaligned', isWarlord: true });
    const titan = unit('warhound-titan', 'HEAVY_SUPPORT', { allyGroup: 'titan' });
    const sections = [
      'Characters',
      'Battleline',
      'Dedicated Transports',
      'Other Datasheets',
      'Allied Units',
    ];
    for (const sheet of [ambull, titan]) {
      expect(sections.filter((name) => isOfferedUnder(sheet, name))).toEqual(['Allied Units']);
    }

    const before = army({
      characters: [ambull],
      otherDatasheets: [titan],
      alliedUnits: [unit('existing', 'HEAVY_SUPPORT', { allyGroup: 'unaligned' })],
    });
    const { army: after, moves } = moveUnitsToRoleSections(before);
    expect(ids(after.characters)).toEqual([]);
    expect(ids(after.otherDatasheets)).toEqual([]);
    expect(ids(after.alliedUnits)).toEqual(['existing', 'ambull-legends', 'warhound-titan']);
    expect(after.alliedUnits[1].isWarlord).toBeUndefined();
    expect(moves.map((move) => [move.unitName, move.section, move.lostWarlord])).toEqual([
      ['Name of ambull-legends', 'Allied Units', true],
      ['Name of warhound-titan', 'Allied Units', false],
    ]);
  });

  it('gives each army its own sentence, and tells armies with one name apart', () => {
    const lost = (armyName: string, extra: Partial<Army> = {}): Army =>
      army({ armyName, characters: [unit('w', 'ELITES', { isWarlord: true })], ...extra });
    const line = 'Name of w to Other Datasheets (no longer the Warlord).';
    const { moves } = moveArmiesToRoleSections([
      lost('New Army'),
      lost('New Army', { edition: '11th' }),
      army({ armyName: 'new army' }),
      lost('New  Army'),
    ]);
    expect(describeSectionMoves(moves)).toBe(
      'Some units have moved to a different section of the army. ' +
        `In "New Army" (army 3 of the 3 with this name, counted from the top of your list): ${line} ` +
        `In "New  Army" (army 1 of the 3 with this name, counted from the top of your list): ${line}`
    );
    const long = 'x'.repeat(40);
    const cut = moveArmiesToRoleSections([lost(`${long}a`), lost(`${long}b`)]).moves;
    expect(describeSectionMoves(cut, 'the file')).toContain(
      `In "${long}…" (army 2 of the 2 with this name in the file): ${line}`
    );
  });

  it.each([
    ['older', 0, 2, 1],
    ['newer', 1, 1, 2],
  ])('numbers the %s of two armies with one name when only it moves', (_, at, top, inFile) => {
    const stored: Army[] = [army(), army()];
    stored[at] = army({ otherDatasheets: [unit('p', 'HQ')] });
    const { moves } = moveArmiesToRoleSections(stored);
    expect(describeSectionMoves(moves)).toContain(
      `In "Test" (army ${top} of the 2 with this name, counted from the top of your list):`
    );
    expect(describeSectionMoves(moves, 'the file')).toContain(
      `In "Test" (army ${inFile} of the 2 with this name in the file):`
    );
  });

  it('cuts a long army name between code points', () => {
    const start = 'a'.repeat(39) + '\u{1F600}';
    const long = army({ armyName: `${start}tail`, otherDatasheets: [unit('p', 'HQ')] });
    expect(describeSectionMoves(moveUnitsToRoleSections(long).moves)).toContain(`In "${start}…":`);
    // 40 code points in 41 code units: nothing to cut.
    const whole = moveUnitsToRoleSections({ ...long, armyName: start }).moves;
    expect(describeSectionMoves(whole)).toContain(`In "${start}":`);
  });

  it('never carries a Warlord flag along with a moved unit', () => {
    const { army: after, moves } = moveUnitsToRoleSections(
      army({
        characters: [
          unit('boss', 'HQ', { isWarlord: true }),
          unit('two', 'HQ', { isWarlord: true }),
        ],
        otherDatasheets: [unit('priest', 'HQ', { isWarlord: true })],
        battleline: [unit('tank', 'HEAVY_SUPPORT', { isWarlord: true })],
      })
    );
    expect(after.characters.map((entry) => entry.isWarlord)).toEqual([true, true, undefined]);
    expect(after.otherDatasheets[0].isWarlord).toBeUndefined();
    expect(moves.map((move) => move.lostWarlord)).toEqual([false, false]);
  });

  it('gives one message for several armies and counts identical lines', () => {
    const priest = unit('priest', 'HQ');
    const moved = moveArmiesToRoleSections([
      army({ otherDatasheets: [priest, { ...priest, id: 'p2' }] }),
      army({ armyName: 'Second', characters: [unit('w', 'ELITES', { isWarlord: true })] }),
    ]);
    expect(describeSectionMoves(moved.moves)).toBe(
      'Some units have moved to a different section of the army. ' +
        'In "Test": Name of priest to Characters ×2. ' +
        'In "Second": Name of w to Other Datasheets (no longer the Warlord).'
    );
    expect(describeSectionMoves([])).toBeNull();
  });
});

describe.runIf(HAS_REAL_DATA)('sections over every public datasheet', () => {
  const SECTIONS = [
    ['Characters', 'characters'],
    ['Battleline', 'battleline'],
    ['Dedicated Transports', 'dedicatedTransports'],
    ['Other Datasheets', 'otherDatasheets'],
    ['Allied Units', 'alliedUnits'],
  ] as const;

  it('offers each in exactly one section, never moves it there, and moves it from the others', () => {
    const units: Unit[] = fs
      .readdirSync(REAL_DATA_DIR)
      .flatMap(
        (file) => JSON.parse(fs.readFileSync(path.join(REAL_DATA_DIR, file), 'utf8')) as Unit[]
      );
    expect(units.length).toBeGreaterThan(1700);
    const wrong: string[] = [];
    for (const sheet of units) {
      const offered = SECTIONS.filter(([name]) => isOfferedUnder(sheet, name));
      if (offered.length !== 1) {
        wrong.push(`${sheet.id}: offered in ${offered.length}`);
        continue;
      }
      const home = offered[0][1];
      for (const [, key] of SECTIONS) {
        if (key === 'alliedUnits' && home !== 'alliedUnits') {
          const stayed = moveUnitsToRoleSections(army({ [key]: [sheet] }));
          if (stayed.army.alliedUnits.length !== 1 || stayed.moves.length !== 0) {
            wrong.push(`${sheet.id}: moved out of alliedUnits`);
          }
          continue;
        }
        const result = moveUnitsToRoleSections(army({ [key]: [sheet] }));
        const landed: boolean = result.army[home].length === 1;
        if (!landed || result.moves.length !== (key === home ? 0 : 1)) {
          wrong.push(`${sheet.id}: from ${key}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  }, 30_000);
});
