import { describe, expect, it } from 'vitest';
import type { Army, Unit } from '../types/army';
import { SUB_FACTIONS } from '../data/subFactions';
import { shownAbilities } from './chapterRule';
import { createRealDataLoader, HAS_REAL_DATA } from './testRealData';

const OATH = 'Oath of Moment';
const VOWS = 'Templar Vows';
const CHAPTERS: string[] = SUB_FACTIONS['Space Marines'];

type ArmyChoice = Pick<Army, 'faction' | 'subFaction' | 'edition'>;

const marines = (subFaction?: string): ArmyChoice => ({
  faction: 'Space Marines',
  subFaction,
  edition: '10th',
});
const guard: ArmyChoice = { faction: 'Astra Militarum', edition: '10th' };

const shown = (abilities: Unit['abilities'], roster: string, army: ArmyChoice) =>
  shownAbilities({ abilities, roster, faction: roster }, army);

describe('shownAbilities', () => {
  const both = ['First', OATH, VOWS, 'Last'];

  it('shows the Vows in a Black Templars army and the Oath in every other', () => {
    expect(shown(both, 'Black Templars', marines('Black Templars'))).toEqual([
      'First',
      VOWS,
      'Last',
    ]);
    for (const chapter of [undefined, 'Ultramarines']) {
      expect(shown(both, chapter ?? 'Space Marines', marines(chapter))).toEqual([
        'First',
        OATH,
        'Last',
      ]);
    }
  });

  it("goes by a Space Marines army's chapter, whatever roster the unit came from", () => {
    expect(shown(both, 'Black Templars', marines('Ultramarines'))).not.toContain(VOWS);
    expect(shown(both, 'Ultramarines', marines('Black Templars'))).not.toContain(OATH);
    expect(shown(both, 'Space Marines', marines('Black Templars'))).not.toContain(OATH);
  });

  it("goes by the unit's own roster when another faction holds it", () => {
    expect(shown(both, 'Space Marines', marines('Not a chapter'))).not.toContain(VOWS);
    expect(shown(both, 'Space Marines', guard)).toEqual(['First', OATH, 'Last']);
    expect(shown(both, 'Black Templars', guard)).toEqual(['First', VOWS, 'Last']);
  });

  it('reads a unit with no roster as one of its faction', () => {
    const unit = { abilities: both, faction: 'Black Templars' };
    expect(shownAbilities(unit, marines('Black Templars'))).not.toContain(OATH);
  });

  it("replaces a base datasheet's single rule in the other kind of army", () => {
    for (const roster of ['Space Marines', 'Black Templars']) {
      expect(shown([OATH, 'Last'], roster, marines('Black Templars'))).toEqual([VOWS, 'Last']);
    }
    for (const chapter of [undefined, 'Ultramarines']) {
      expect(shown([VOWS], chapter ?? 'Space Marines', marines(chapter))).toEqual([OATH]);
    }
  });

  it("replaces the single rule of another chapter's datasheet after a chapter change", () => {
    expect(shown([VOWS], 'Black Templars', marines('Ultramarines'))).toEqual([OATH]);
    expect(shown([VOWS], 'Black Templars', marines())).toEqual([OATH]);
    expect(shown([OATH], 'Ultramarines', marines('Black Templars'))).toEqual([VOWS]);
  });

  it('gives neither rule to a unit that lists neither, whatever roster it is stamped with', () => {
    const neither = ['First', 'Last'];
    expect(shown(neither, 'Black Templars', marines('Ultramarines'))).toEqual(neither);
    expect(shown(neither, 'Ultramarines', marines('Black Templars'))).toEqual(neither);
  });

  it('matches the names exactly', () => {
    const near = [OATH, 'templar vows', 'Templar Vows (other)'];
    expect(shown(near, 'Space Marines', marines())).toEqual(near);
  });

  it('changes nothing for another roster, 11th edition or a unit with no abilities', () => {
    expect(shown(both, 'Orks', { faction: 'Orks', edition: '10th' })).toEqual(both);
    expect(shown(both, 'Space Marines', { faction: 'Space Marines', edition: '11th' })).toEqual(
      both
    );
    const bare = { faction: 'Space Marines' } as unknown as Unit;
    expect(shownAbilities(bare, marines())).toEqual([]);
  });
});

describe.skipIf(!HAS_REAL_DATA)('shownAbilities over the public data', () => {
  it('never lists a rule of the wrong chapter, whatever roster a unit is stamped with', async () => {
    const { loadRoster } = createRealDataLoader();
    const armies: ArmyChoice[] = [marines(), ...CHAPTERS.map((c) => marines(c)), guard];
    const wrong: string[] = [];
    let checked = 0;
    for (const roster of ['Space Marines', ...CHAPTERS]) {
      const units: Unit[] = await loadRoster(roster, '10th');
      for (const army of armies) {
        // An ally goes by its own roster, a Space Marines army's unit by the army's chapter.
        const templars =
          army === guard ? roster === 'Black Templars' : army.subFaction === 'Black Templars';
        for (const unit of units) {
          const names = shownAbilities({ ...unit, roster }, army) as string[];
          checked += 1;
          if (names.includes(templars ? OATH : VOWS)) {
            wrong.push(`${unit.id} of ${roster} in ${army.subFaction ?? army.faction}`);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(10000);
    expect(wrong).toEqual([]);
  }, 60_000);
});
