/**
 * Task 21.95: what an import can say, all of it together, reads as sentences. No message holds
 * "..", and each ends in one period, also when a name or another value in the file ends in one.
 */
import { describe, expect, it } from 'vitest';
import type { Unit } from '../types/army';
import { describeSectionMoves, moveArmiesToRoleSections } from './armyCategories';
import { importAllArmies, importArmy } from './armyImport';
import { ARMIES_FILE_FORMAT, ARMY_FILE_FORMAT } from './armyIO';
import type { RosterLoad } from './storedArmyHydration';
import { fakeSheet } from './testEditions';

/** One period, or a closing bracket after it for a whole sentence in brackets; never "..". */
const expectSentences = (message: string): void => {
  expect(message).not.toContain('..');
  expect(message).toMatch(/[^.…]\.\)?$/);
};

const sheet = fakeSheet('boss.', 'Orks', 10, { name: 'Boss.', role: 'HQ' });
const load: RosterLoad = async (): Promise<Unit[]> => [sheet];

const entry = (index: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  instanceId: `u${index}`,
  datasheetId: 'boss.',
  name: 'Boss.',
  ...extra,
});

/** An army that gets every warning at once, more than three of each kind that lists things. */
const troubled = (armyName: string): Record<string, unknown> => ({
  armyName,
  edition: '10th',
  faction: 'Orks',
  subFaction: 'Nobody.',
  detachment: 'War Horde',
  points: -1,
  'extra.': 1,
  'more.': 1,
  'other.': 1,
  'last.': 1,
  // Moved to Characters, and four picks that the datasheet does not have.
  battleline: [1, 2, 3, 4].map((i) => entry(i, { selectedOptions: [`gone-${i}.`] })),
  // Four missing datasheets, and four rosters no edition knows.
  otherDatasheets: [
    ...[5, 6, 7, 8].map((i) => entry(i, { datasheetId: `no-${i}`, name: `Gone ${i}.` })),
    ...[9, 10, 11, 12].map((i) => entry(i, { roster: `Nowhere ${i}.`, name: `Lost ${i}.` })),
    // Problems in the file itself, more than the warning lists.
    entry(13, { quantity: 0, 'odd.': 1, 'spare.': 1, 'third.': 1, 'fourth.': 1 }),
    entry(14, { composition: 'none.' }),
    entry(15, { isWarlord: 'yes.' }),
    entry(16, { wargear: 'all.' }),
  ],
});

const armyFile = (body: Record<string, unknown>): string =>
  JSON.stringify({ format: ARMY_FILE_FORMAT, schemaVersion: 7, ...body });

const warningOf = async (body: Record<string, unknown>): Promise<string> => {
  const result = await importArmy(armyFile(body), load);
  if (!result.ok) throw new Error(result.error);
  return result.warning ?? '';
};

describe('the messages of an import', () => {
  it('name the section moves once each, whatever the names end in', () => {
    const unit = { ...sheet, isWarlord: true };
    const moved = moveArmiesToRoleSections(
      ['Test.', 'Test.', 'Waaagh...'].map((armyName, i) => ({
        id: String(i),
        armyName,
        edition: '10th' as const,
        faction: 'Orks',
        detachment: 'War Horde',
        points: 1000,
        characters: [],
        battleline: [unit, unit],
        dedicatedTransports: [],
        otherDatasheets: [],
        alliedUnits: [],
      }))
    );
    const listed = describeSectionMoves(moved.moves.slice(0, 4)) ?? '';
    expect(listed).toContain('In "Test." (army 1 of the 2 with this name');
    expectSentences(listed);
    expectSentences(describeSectionMoves(moved.moves.slice(0, 1), 'the file') ?? '');
  });

  it('read as sentences for an army named with a final period and every warning at once', async () => {
    const warning = await warningOf(troubled('Test.'));
    expect(warning).toContain('subFaction');
    expect(warning).toContain('"points" (-1) is negative');
    expect(warning).toContain('Some of the file was invalid and was dropped.');
    expect(warning).toContain('(and ');
    expect(warning).toContain('4 unknown fields in the file');
    expect(warning).toContain('a faction OpenBattalion doesn');
    expect(warning).toContain('no datasheet in the current data');
    expect(warning).toContain('choices in the file did not carry over');
    expect(warning).toContain('moved to a different section');
    expect(warning).toContain('In "Test.":');
    expectSentences(warning);
  });

  it('keep each problem in the file a whole sentence, however long the names are', async () => {
    const long = `${'x'.repeat(300)}.`;
    for (const extra of [
      { quantity: 0 },
      { composition: 'none' },
      { selectedOptions: 'none' },
      { wargear: 'none' },
      { [long]: 1 },
      { a: 1, b: 2, c: 3, [long]: 4 },
    ]) {
      const warning = await warningOf({
        armyName: long,
        faction: 'Orks',
        detachment: 'War Horde',
        points: 1000,
        characters: [entry(1, { name: long, ...extra })],
      });
      expect(warning.length).toBeLessThan(400);
      expectSentences(warning);
    }
    const category = await warningOf({
      armyName: long,
      faction: long,
      detachment: 'War Horde',
      points: 1000,
      battleline: 'none',
    });
    expectSentences(category);
  });

  it('end a list of lost choices with one period when the last one ends in a period', async () => {
    const warning = await warningOf({
      armyName: 'Test.',
      faction: 'Orks',
      detachment: 'War Horde',
      points: 1000,
      characters: [entry(1, { selectedOptions: ['banner.'] })],
    });
    expect(warning).toContain('no longer available: banner.');
    expectSentences(warning);
  });

  it('read as sentences for all armies together', async () => {
    const result = await importAllArmies(
      JSON.stringify({
        format: ARMIES_FILE_FORMAT,
        schemaVersion: 7,
        'envelope.': 1,
        armies: [troubled('Test.'), troubled('Test.'), troubled('Waaagh...')],
      }),
      load
    );
    if (!result.ok) throw new Error(result.error);
    const warning = result.warning ?? '';
    expect(warning).toContain('Army #2 ("Test."):');
    expect(warning).toContain('(army 2 of the 2 with this name in the file)');
    // The third army's own name holds "..", which stays as it was written.
    expectSentences(warning.split('Waaagh...').join('Waaagh'));
  });
});
