import { describe, expect, it } from 'vitest';
import {
  chaosTitanPackCard,
  fileToFaction,
  parseFactionPack,
  stripPackControls,
} from './factionPack';
import { buildUnit } from './unit/build';
import { kdcUnit, officialUnit } from './unit/unitFixture';

const SAMPLE_CARD = [
  'COVER PAGE',
  '\f',
  '\f',
  'LAMP WARDEN\u0007                                                        WA R HA M M E R L E G E N D S',
  '',
  'M   T   SV  W   LD  OC',
  '6"  4   3+  5   6+  1',
  '',
  '    4+ INVULNERABLE SAVE* * Against melee attacks only',
  '',
  'RANGED WEAPONS                       RANGE A BS S AP D    ABILITIES',
  'Lamp pistol [PISTOL]                   12"  1 2+ 4 0 1    CORE: Leader',
  'Beam rifle                             24"  2 3+ 6 -2 2',
  '[HEAVY, PRECISION]                                        FACTION: Light of Day',
  '',
  'MELEE WEAPONS                        RANGE A WS S AP D    Beacon: Add 1 to Hit rolls.',
  'Lamp blade                            Melee 4 3+ 5 -1 1',
  '',
  'KEYWORDS: Infantry, Character, Imperium, Lamp Warden      FACTION KEYWORDS:',
  '                                                          Adeptus Titanicus',
  '\f',
  'LAMP WARDEN                                                         WARHAMMER LEGENDS',
  '',
  'Flavour text line.                                        WARGEAR ABILITIES',
  '',
  'WARGEAR OPTIONS                                           Glass Hood: Bearer has 4+ FNP.',
  '■ This model’s lamp pistol can be replaced with',
  '  1 flare pistol.                                         UNIT COMPOSITION',
  '■ None                                                    ■ 1 Lamp Warden',
  '■ Extra model is equipped with: 1 brass rod.              This model is equipped with:',
  '                                                          1 lamp pistol; 1 lamp blade.',
  '\f',
].join('\n');

describe('fileToFaction', () => {
  it('maps special filenames and converts underscores to hyphens', () => {
    expect(fileToFaction('emperor_s_children.txt')).toBe('emperors-children');
    expect(fileToFaction('adeptus_titanicus.txt')).toBe('titan-legions');
    expect(fileToFaction('chaos_daemons.txt')).toBe('chaos-daemons');
    expect(fileToFaction('space_wolves.txt')).toBe('space-wolves');
  });
});

describe('stripPackControls', () => {
  it('removes bell and backspace control characters and their trailing stray space', () => {
    expect(stripPackControls('A\u0007B\u0008C')).toBe('ABC');
    expect(stripPackControls('N\u0007 on-Legends U\u0008 p to 2 O\u0007 n a 3+')).toBe(
      'Non-Legends Up to 2 On a 3+'
    );
  });
});

describe('parseFactionPack', () => {
  const cards = parseFactionPack('adeptus_titanicus.txt', SAMPLE_CARD);

  it('skips blank pages while preserving 1-indexed page numbers', () => {
    expect(cards).toHaveLength(1);
    const [card] = cards;
    expect(card.frontPage).toBe(3);
    expect(card.backPage).toBe(4);
    expect(card.ref).toBe('adeptus_titanicus.txt:3');
    expect(card.name).toBe('LAMP WARDEN');
  });

  it('parses statlines, conditional invulnerable save, weapons, wrapped tags, and abilities', () => {
    const [card] = cards;
    expect(card.statsClean).toBe(true);
    expect(card.invulnerableClean).toBe(true);
    expect(card.weaponsClean).toBe(true);
    expect(card.keywordsClean).toBe(true);
    expect(card.factionKeywordsClean).toBe(true);
    expect(card.sheet.statlines).toEqual([
      {
        name: 'LAMP WARDEN',
        stats: {
          movement: '6',
          toughness: '4',
          save: '3',
          wounds: '5',
          leadership: '6',
          objectiveControl: '1',
        },
        invulnerable: { value: '4', condition: 'Against melee attacks only' },
        statesNone: false,
      },
    ]);
    expect(card.sheet.weapons.map((w) => [w.name, w.kind, w.values.range, w.tags.map((t) => t.key)])).toEqual([
      ['Lamp pistol', 'ranged', '12', ['pistol']],
      ['Beam rifle', 'ranged', '24', ['heavy', 'precision']],
      ['Lamp blade', 'melee', 'Melee', []],
    ]);
    expect(card.sheet.abilities.map((a) => [a.type, a.name])).toEqual([
      ['core', 'Leader'],
      ['faction', 'Light of Day'],
      ['datasheet', 'Beacon'],
      ['wargear', 'Glass Hood'],
    ]);
  });

  it('splits back-page columns, drops None, and moves starting equipment out of options', () => {
    const [card] = cards;
    expect(card.sheet.options).toEqual(['This model’s lamp pistol can be replaced with 1 flare pistol.']);
    expect(card.sheet.loadout).toEqual([
      'This model is equipped with: 1 lamp pistol; 1 lamp blade.',
      'Extra model is equipped with: 1 brass rod.',
    ]);
    expect(card.sheet.models).toEqual([
      { name: 'Lamp Warden', min: 1, max: 1, line: '1 Lamp Warden' },
    ]);
  });

  it('emits pack-line-not-read and falls back on malformed invulnerable save lines', () => {
    const bad = SAMPLE_CARD.replace(
      '4+ INVULNERABLE SAVE* * Against melee attacks only',
      'INVULNERABLE SAVE bizarre'
    );
    const [card] = parseFactionPack('test_pack.txt', bad);
    expect(card.invulnerableClean).toBe(false);
    expect(card.issues.some((i) => i.detail.includes('test_pack.txt:3: INVULNERABLE SAVE bizarre'))).toBe(true);
  });

  it('does not treat lowercase prose mentioning invulnerable save as a card save', () => {
    const prose = SAMPLE_CARD.replace(
      '    4+ INVULNERABLE SAVE* * Against melee attacks only',
      ''
    ).replace(
      'Beacon: Add 1 to Hit rolls.',
      'Beacon: bearer has a 4+ invulnerable save.'
    );
    const [card] = parseFactionPack('test_pack.txt', prose);
    expect(card.invulnerableClean).toBe(true);
    expect(card.sheet.statlines[0].invulnerable).toBeNull();
    expect(card.sheet.statlines[0].statesNone).toBe(true);
  });

  it('keeps trailing weapon rows when FACTION KEYWORDS sits above them', () => {
    const shifted = [
      'SPLIT CARD',
      '',
      'M   T   SV  W   LD  OC',
      '6"  4   3+  3   6+  1',
      '',
      'MELEE WEAPONS            RANGE A WS S AP D      ABILITIES',
      'First blade                                     Shield: +1 W.',
      'Second blade             Melee 3 3+ 4 0 1       FACTION KEYWORDS:',
      '                         Melee 4 3+ 5 -1 1      Dark Angels',
      '',
      'KEYWORDS: Infantry, Imperium',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('dark_angels.txt', shifted);
    expect(card.weaponsClean).toBe(true);
    expect(card.sheet.weapons.map((w) => w.name)).toEqual(['First blade', 'Second blade']);
    expect(card.sheet.factionKeywords).toEqual(['Dark Angels']);
  });
});

describe('chaosTitanPackCard', () => {
  it('replaces Imperium with Chaos and Adeptus Titanicus with Titanicus Traitoris', () => {
    const [loyal] = parseFactionPack('adeptus_titanicus.txt', SAMPLE_CARD);
    const chaos = chaosTitanPackCard(loyal, 'Chaos Lamp Warden');
    expect(chaos.name).toBe('Chaos Lamp Warden');
    expect(chaos.sheet.keywords).toContain('Chaos');
    expect(chaos.sheet.keywords).not.toContain('Imperium');
    expect(chaos.sheet.factionKeywords).toEqual(['Titanicus Traitoris']);
  });
});

describe('faction pack precedence in buildUnit', () => {
  it('populates a single-source unit cleanly and sets sourceRefs.factionPack', () => {
    const [card] = parseFactionPack('blood_angels.txt', SAMPLE_CARD);
    const official = { ...officialUnit(), name: 'Lamp Warden', faction: 'blood-angels' };
    const built = buildUnit(
      { official, id: 'lamp-warden', pack: card, kdc: null, gdc: null, waha: null },
      { official: [official], slugs: new Map([[official.id, 'lamp-warden']]), rulings: [] }
    );
    expect(built.record.sourceRefs.factionPack).toBe('blood_angels.txt:3');
    expect(built.record.statlines[0].toughness).toBe(4);
    expect(built.record.statlines[0].invulnerableSave).toBe(4);
    expect(built.record.statlines[0].invulnerableSaveCondition).toBe('Against melee attacks only');
    expect(built.record.abilities.find((a) => a.name === 'Beacon')?.textSource).toBe('faction-pack');
    expect(built.findings.list.some((f) => f.kind === 'statline-single-source')).toBe(false);
    expect(built.findings.list.some((f) => f.kind === 'weapon-single-source')).toBe(false);
  });

  it('outranks a 2-of-3 vote and records from official faction pack detail', () => {
    const [card] = parseFactionPack('blood_angels.txt', SAMPLE_CARD);
    const kdc = kdcUnit({
      profiles: [{ name: 'Lamp Warden', M: '6"', T: 3, Sv: '3+', W: 5, Ld: '6+', OC: 1 }],
    });
    const official = { ...officialUnit(), name: 'Lamp Warden', faction: 'blood-angels' };
    const built = buildUnit(
      { official, id: 'lamp-warden', pack: card, kdc, gdc: null, waha: null },
      { official: [official], slugs: new Map([[official.id, 'lamp-warden']]), rulings: [] }
    );
    // Display name precedence prefers kdc (`Warden`) over pack (`Lamp Warden`).
    expect(built.record.statlines[0].toughness).toBe(4);
    const diff = built.findings.list.find(
      (f) => f.category === 'disagreement' && f.path === 'statlines[warden].toughness'
    );
    expect(diff).toMatchObject({
      result: '4',
      odd: ['kdc'],
      detail: 'from official faction pack blood_angels.txt',
      values: { factionPack: '4', kdc: '3' },
    });
  });

  it('handles 1-page cards without consuming the next page, splits semicolon keywords, stops loadout at ALL-CAPS headings, and normalises N\\A', () => {
    const onePage = [
      'ONE PAGER',
      '',
      'M   T   SV  W   LD  OC',
      '10" 5   4+  4   7+  2',
      '',
      'RANGED WEAPONS           RANGE A BS S AP D       ARMY RULES         Battle Focus',
      'Flamer [TORRENT]          12" D6 N\\A 4 0 1       ABILITIES',
      '',
      'WARGEAR OPTIONS                                  Test: This model’s rule.',
      '■ 1 model can take 1 lamp.',
      '',
      'UNIT COMPOSITION',
      '■ 1 One Pager model',
      'Every model is equipped with: 1 flamer.',
      '',
      'ATTACHED UNIT',
      'Ignore this trailing paragraph.',
      '',
      'KEYWORDS: MOUNTED; AELDARI; EXODITE              FACTION KEYWORDS:',
      '                                                 ASURYANI',
      '\f',
      'NEXT UNIT',
      '',
      'M   T   SV  W   LD  OC',
      '6"  3   5+  1   7+  1',
      '\f',
    ].join('\n');
    const cards = parseFactionPack('aeldari.txt', onePage);
    expect(cards).toHaveLength(2);
    expect(cards[0].backPage).toBeNull();
    expect(cards[0].sheet.weapons[0].values.skill).toBe('-');
    expect(cards[0].sheet.keywords).toEqual(['MOUNTED', 'AELDARI', 'EXODITE']);
    expect(cards[0].sheet.factionKeywords).toEqual(['ASURYANI']);
    expect(cards[0].sheet.loadout).toEqual(['Every model is equipped with: 1 flamer.']);
    expect(cards[0].sheet.abilities.find((a) => a.name === 'Test')?.text).toBe('This model’s rule.');
    expect(cards[1].name).toBe('NEXT UNIT');
  });

  it('uses ◦ for sub-choices, reads singular weapon headers, and falls back only the mismatched kind', () => {
    const doc = [
      'SINGULAR CARD',
      '',
      'M   T   SV  W   LD  OC',
      '6"  4   3+  3   6+  1',
      '',
      'RANGED WEAPON            RANGE A BS S AP D      ABILITIES',
      'First gun                 24"  1 3+ 4 0 1       CORE: Leader',
      'Second gun',
      '',
      'MELEE WEAPON             RANGE A WS S AP D',
      'Blade                    Melee 3 3+ 4 -1 1',
      '\f',
      'SINGULAR CARD',
      '',
      'WARGEAR OPTIONS                                 UNIT COMPOSITION',
      '■ 1 model can take one of the following:        ■ 1 Singular Card',
      '  ◦ 1 lamp',
      '  ◦ 1 bell',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.rangedWeaponsClean).toBe(false);
    expect(card.meleeWeaponsClean).toBe(true);
    expect(card.sheet.weapons.map((w) => w.name)).toEqual(['Blade']);
    expect(card.issues).toEqual([
      { path: 'weapons', detail: 'test.txt:1: ranged count mismatch: 2 names vs 1 stat rows' },
    ]);
    expect(card.sheet.options).toEqual([
      '1 model can take one of the following: \u25e6 1 lamp \u25e6 1 bell',
    ]);
  });

  it('parses 2-column statline headers, WARGEAR starting equipment, Designer Note skipping, and inline keyword footnotes', () => {
    const doc = [
      'DUAL CARD',
      '',
      'M   T   SV  W   LD  OC      M   T   SV  W   LD  OC',
      '6"  4   3+  4   5+  2 CHAPL 5"  5   2+  3   6+  2 KILL TEAM',
      '                      CASS                      TERMINATOR',
      '',
      'RANGED WEAPON            RANGE A BS S AP D      ABILITIES',
      'Conversion gun           24"  1 3+ 7 -1 3       CORE: Deep Strike',
      '[CONVERSION]: Targets more than 12" away score',
      'critical hits on 4+.',
      'Flamer                   12"  D6 N/A 5 -1 1',
      '\f',
      'DUAL CARD',
      '',
      'WARGEAR                                         UNIT COMPOSITION',
      '■ Chapl Cass is equipped with: bolt pistol.     ■ 1 Chapl Cass',
      '                                                ■ 2 Veterans:',
      '                                                  ◦ Named One',
      '                                                ■ 1 Kill Team',
      '                                                  Terminator',
      '                                                Designer’s Note: Tokens do not count as models.',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.statsClean).toBe(true);
    expect(card.sheet.statlines.map((s) => [s.name, s.stats.movement])).toEqual([
      ['CHAPL CASS', '6'],
      ['KILL TEAM TERMINATOR', '5'],
    ]);
    expect(card.weaponsClean).toBe(true);
    expect(card.sheet.weapons.map((w) => w.name)).toEqual(['Conversion gun', 'Flamer']);
    expect(card.sheet.options).toEqual([]);
    expect(card.sheet.loadout).toEqual(['Chapl Cass is equipped with: bolt pistol.']);
    expect(card.issues).toEqual([]);
  });

  it('splits abilities whose parenthetical title holds a comma', () => {
    const doc = [
      'COMMA ABILITY',
      '',
      'M   T   SV  W   LD  OC',
      '6"  4   3+  3   6+  1',
      '',
      'MELEE WEAPON             RANGE A WS S AP D      ABILITIES',
      'Blade                    Melee 3 3+ 4 0 1       First: Alpha text.',
      '                                                Second (Once per battle, per token): Beta text.',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.sheet.abilities.map((a) => a.name)).toEqual([
      'First',
      'Second (Once per battle, per token)',
    ]);
  });

  it('handles KEYWORDS – ALL MODELS dash lines, stops weapons before FORTIFICATION, and joins lowercase wrapped weapon names', () => {
    const doc = [
      'DASH KW CARD',
      '',
      'M   T   SV  W   LD  OC',
      '9"  9   3+  10  6+  3',
      '',
      'RANGED WEAPON            RANGE A BS S AP D      ABILITIES',
      'Singularity – particle',
      'hurricane [TORRENT]       12"  D6 N/A 6 -1 2    CORE: Deadly Demise 1',
      '',
      'FORTIFICATION',
      'While an enemy unit is only within Engagement Range:',
      '',
      'KEYWORDS – ALL MODELS: Vehicle, Fly | LEADER: Character     FACTION KEYWORDS:',
      '                                                            Necrons',
      '\f',
      'DASH KW CARD',
      '',
      'WARGEAR                                         UNIT COMPOSITION',
      '■ Model A is equipped with: boltgun.            ■ 1 Dash Kw Card',
      '',
      'KEYWORDS – ALL: Vehicle, Fly | LEADER: Character            FACTION KEYWORDS:',
      '                                                            Necrons',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.weaponsClean).toBe(true);
    expect(card.sheet.weapons.map((w) => w.name)).toEqual(['Singularity - particle hurricane']);
    expect(card.sheet.keywords).toEqual(['Vehicle', 'Fly']);
    expect(card.sheet.factionKeywords).toEqual(['Necrons']);
    expect(card.sheet.options).toEqual([]);
    expect(card.sheet.loadout).toEqual(['Model A is equipped with: boltgun.']);
    expect(card.issues).toEqual([]);
  });

  it('splits ABILITIES when it sits beside the statline header band', () => {
    const doc = [
      'INQUISITOR CARD',
      '',
      'M   T   SV  W   LD  OC                          ABILITIES',
      '6"  3   3+  4   6+  1 INQUISITOR                CORE: Feel No Pain 4+, Leader',
      '                      LEADER                    FACTION: Assigned Agents',
      '6"  3   4+  3   8+  1 SIDEKICK',
      '',
      'MELEE WEAPON             RANGE A WS S AP D',
      'Power sword              Melee 5 3+ 4 -2 1',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.statsClean).toBe(true);
    expect(card.sheet.statlines.map((s) => [s.name, s.stats.wounds])).toEqual([
      ['INQUISITOR LEADER', '4'],
      ['SIDEKICK', '3'],
    ]);
    expect(card.sheet.abilities.map((a) => a.name)).toEqual([
      'Feel No Pain',
      'Leader',
      'Assigned Agents',
    ]);
    expect(card.issues).toEqual([]);
  });

  it('keeps mid-sentence wrapped colon inside ability, reads left-column WARGEAR ABILITIES, stops weapons at DAMAGED, stops options at DEPLOYMENT, and strips trailing dot from save condition', () => {
    const doc = [
      'ROUND SEVEN',
      '',
      'M   T   SV  W   LD  OC',
      '6"  4   3+  3   6+  1',
      '',
      '    4+ INVULNERABLE SAVE* * Against ranged attacks only.',
      '',
      'MELEE WEAPON             RANGE A WS S AP D      ABILITIES',
      'Blade                    Melee 3 3+ 4 0 1       Network: While this unit holds one',
      '                                                Tech-Priest, this unit is:',
      'DAMAGED: 1-2 WOUNDS REMAINING                   ■ Able to advance and shoot.',
      'Subtract 1 from Hit rolls.',
      '\f',
      'ROUND SEVEN',
      '',
      'WARGEAR ABILITIES                               UNIT COMPOSITION',
      'Medikit: Return D3 models.                      ■ 1 Round Seven',
      '',
      'WARGEAR OPTIONS',
      '■ None',
      '',
      'DEPLOYMENT',
      'Set up both halves together.',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.sheet.statlines[0].invulnerable).toEqual({
      value: '4',
      condition: 'Against ranged attacks only',
    });
    expect(card.weaponsClean).toBe(true);
    expect(card.sheet.weapons.map((w) => w.name)).toEqual(['Blade']);
    expect(card.sheet.abilities.find((a) => a.name === 'Network')?.text).toContain(
      'Tech-Priest, this unit is:'
    );
    expect(card.sheet.abilities.find((a) => a.name === 'Medikit')).toMatchObject({
      type: 'wargear',
      text: 'Return D3 models.',
    });
    expect(card.sheet.options).toEqual([]);
    expect(card.issues).toEqual([]);
  });

  it('Round 8: stops WARGEAR OPTIONS at ALL-CAPS headings, reads front/back left abilities, skips Designer’s Note, allows ! in headings, and strips CONTINUED (see left)', () => {
    const doc = [
      'ROUND EIGHT',
      'M  T  SV  W  LD  OC',
      '12" 8 3+ 12 6+ 5',
      '',
      'RANGED WEAPONS           RANGE A BS S AP D      ABILITIES',
      'Gatling gun              24" 12 3+ 5 0 1        Cherub: Gain 1 token.',
      '                                                Designer’s Note: Place a token',
      'MELEE WEAPONS            RANGE A WS S AP D      next to this unit.',
      'Hull                     Melee 3 4+ 6 0 1',
      '                                                Rush Them!: Add 1 to Advance.',
      'WARGEAR ABILITIES',
      'Aquiline Prow: Roll D6 on Charge.               ATTACHED UNIT',
      '                                                May join a squad instead.',
      'ABILITIES (CONTINUED)',
      'Vox-net: Orders reach 12".',
      '',
      'KEYWORDS: Vehicle, Imperium, Round Eight                                CONTINUED (see left)',
      '                                                                        FACTION KEYWORDS:',
      '                                                                        Astra Militarum',
      '\f',
      'ROUND EIGHT',
      '',
      'WARGEAR OPTIONS                                 UNIT COMPOSITION',
      '■ None.                                         ■ 1 Round Eight',
      '                                                This model is equipped with: gatling gun.',
      'ORDERS',
      'Can issue 1 Order.',
      '',
      'ABILITIES (CONTINUED)',
      'Backup Order: Re-roll leadership.',
      '',
      'KEYWORDS: Vehicle, Imperium, Round Eight        FACTION KEYWORDS:',
      '                                                Astra Militarum',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.sheet.options).toEqual([]);
    expect(card.sheet.keywords).toEqual(['Vehicle', 'Imperium', 'Round Eight']);
    expect(card.sheet.abilities.find((a) => /designer/i.test(a.name))).toBeUndefined();
    expect(card.sheet.abilities.find((a) => a.name === 'Rush Them!')).toMatchObject({
      type: 'datasheet',
      text: 'Add 1 to Advance.',
    });
    expect(card.sheet.abilities.find((a) => a.name === 'Aquiline Prow')).toMatchObject({
      type: 'wargear',
      text: 'Roll D6 on Charge.',
    });
    expect(card.sheet.abilities.find((a) => a.name === 'Vox-net')).toMatchObject({
      type: 'datasheet',
      text: 'Orders reach 12".',
    });
    expect(card.sheet.abilities.find((a) => a.name === 'Backup Order')).toMatchObject({
      type: 'datasheet',
      text: 'Re-roll leadership.',
    });
    expect(card.issues).toEqual([]);
  });

  it('Round 9: keeps valid 6-token stat rows alongside a 5-token row, parses front-left DAMAGED:, keeps U+2011 verbatim, allows For the Dark Gods, fixes glued bullet digit, and avoids mid-word gutter snap', () => {
    const doc = [
      'ROUND NINE',
      'M  T  SV  W  LD  OC',
      '6" 4 3+ 2 6+ 1 ALPHA',
      '12" 5 3+ 4 6+',
      '                      2 BETA',
      '                      GAMMA',
      '',
      'MELEE WEAPONS            RANGE A WS S AP D      ABILITIES',
      'Blade                    Melee 3 3+ 4 0 1       For the Dark Gods: Battle\u2011shocked test.',
      '',
      'DAMAGED: 1-3 WOUNDS REMAINING',
      'Subtract 1 from the Hit roll.',
      '\f',
      'ROUND NINE',
      '',
      'WARGEAR OPTIONS                                 UNIT COMPOSITION',
      '■ None                                          ■ 1Alpha and 1 Beta',
      'This unit can join                              This model is equipped with: blade.',
      'the squad cleanly.',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.statsClean).toBe(true);
    expect(card.statsPartial).toBe(true);
    expect(card.sheet.statlines).toHaveLength(1);
    expect(card.sheet.statlines[0].name).toBe('ALPHA');
    expect(card.issues).toEqual([
      { path: 'statlines', detail: 'test.txt:1: 12" 5 3+ 4 6+' },
    ]);
    expect(card.sheet.abilities.find((a) => a.name === 'For the Dark Gods')).toMatchObject({
      type: 'datasheet',
      text: 'Battle\u2011shocked test.',
    });
    expect(card.sheet.abilities.find((a) => a.type === 'damaged')).toMatchObject({
      name: 'Damaged: 1-3 WOUNDS REMAINING',
      text: 'Subtract 1 from the Hit roll.',
    });
    expect(card.sheet.models.map((m) => [m.name, m.min, m.max])).toEqual([
      ['Alpha', 1, 1],
      ['Beta', 1, 1],
    ]);
    expect(card.sheet.loadout).toEqual(['This model is equipped with: blade.']);
  });

  it('Round 10: moves stranded right-column bullets back to backRight, keeps mid-sentence D6: continuations, keeps lowercase leadership rolls., and stops abilities at ORDERS', () => {
    const doc = [
      'ROUND TEN',
      'M  T  SV  W  LD  OC',
      '6" 3 5+ 3 6+ 1',
      '',
      'MELEE WEAPONS            RANGE A WS S AP D      ABILITIES',
      'Sword                    Melee 3 3+ 4 0 1       Political Overwatch: Re-roll',
      '                                                Battle-shock tests.',
      'WARGEAR ABILITIES',
      'Prow: Select one enemy unit within              ORDERS',
      'Engagement Range, then roll one D6: on a 4+,    This Officer can issue 1 Order.',
      'that unit suffers 3 mortal wounds.',
      '\f',
      'ROUND TEN',
      '',
      'WARGEAR OPTIONS                                 UNIT COMPOSITION',
      '■ None                                          ■ 1 Leader Model',
      '                                                ■ 9-19 Trooper Models',
      'ABILITIES (CONTINUED)                           This model is equipped with: sword.',
      'Inspiring Hero: Friendly units can re-roll',
      'leadership rolls.',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.sheet.options).toEqual([]);
    expect(card.sheet.models.map((m) => [m.name, m.min, m.max])).toEqual([
      ['Leader', 1, 1],
      ['Trooper', 9, 19],
    ]);
    expect(card.sheet.abilities.find((a) => a.name === 'Prow')?.text).toBe(
      'Select one enemy unit within Engagement Range, then roll one D6: on a 4+, that unit suffers 3 mortal wounds.'
    );
    expect(card.sheet.abilities.find((a) => a.name === 'Inspiring Hero')?.text).toBe(
      'Friendly units can re-roll leadership rolls.'
    );
    expect(card.sheet.abilities.find((a) => a.name === 'Political Overwatch')?.text).toBe(
      'Re-roll Battle-shock tests.'
    );
  });

  it('Round 10: rescues a stranded right-column bullet on a trailing-space left-column line', () => {
    const doc = [
      'BULLET TEST',
      'M  T  SV  W  LD  OC',
      '6" 3 6+ 1 7+ 1',
      '',
      'MELEE WEAPONS            RANGE A WS S AP D      ABILITIES',
      'Blade                    Melee 2 4+ 3 0 1       Rule: Works.',
      '\f',
      'BULLET TEST',
      '',
      'WARGEAR OPTIONS                                  UNIT COMPOSITION',
      '■ None                                         ■ 1 Alpha',
      '■ Swap gun for flamer.                         ■ 9-19 Betas',
      '                                                 Every model is equipped with: blade.',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.sheet.options).toEqual(['Swap gun for flamer.']);
    expect(card.sheet.models.map((m) => [m.name, m.min, m.max])).toEqual([
      ['Alpha', 1, 1],
      ['Betas', 9, 19],
    ]);
  });

  it('Round 11: stops weapons at ORDERS/DAEMONIC ALLEGIANCE, joins multi-line weapon tags, classifies numeric ranges as ranged, reads ▪ options, skips blank lines before invuln footnote, and keeps wrapped is equipped with sentences whole', () => {
    const doc = [
      'ROUND ELEVEN',
      'M  T  SV  W  LD  OC',
      '8" 10 2+ 10 6+ 3',
      '',
      'RANGED WEAPONS                       RANGE A WS S AP D',
      'Long rifle',
      '[DEVASTATING WOUNDS,',
      'PRECISION]                           36" 2 2+ 6 -2 3',
      '',
      'MELEE WEAPONS                        RANGE A WS S AP D      ABILITIES',
      'Claws                                Melee 6 3+ 10 -1 2     INVULNERABLE SAVE* 6+',
      '',
      'DAEMONIC ALLEGIANCE                                         * This invulnerable save is',
      'Creature of Khorne: +2 S.                                   improved to 4+ against',
      '                                                            Psychic Attacks.',
      '\f',
      'ROUND ELEVEN',
      '',
      'WARGEAR OPTIONS                                             UNIT COMPOSITION',
      '▪ For every 3 models, add 1 token.                          ■ 10 Blue Troopers',
      '                                                            Every Blue Trooper is equipped with: bolt.',
      '',
      '                                                            Every Brimstone Trooper added using the',
      '                                                            Split ability is equipped with: claws.',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.weaponsClean).toBe(true);
    expect(card.sheet.weapons.map((w) => [w.name, w.kind])).toEqual([
      ['Long rifle', 'ranged'],
      ['Claws', 'melee'],
    ]);
    expect(card.sheet.weapons[0].tags).toHaveLength(2);
    expect(card.sheet.weapons[0].tags.map((t) => t.key)).toEqual([
      'devastating wounds',
      'precision',
    ]);
    expect(card.sheet.statlines[0].invulnerable).toEqual({
      value: '6',
      condition: 'This invulnerable save is improved to 4+ against Psychic Attacks',
    });
    expect(card.sheet.options).toEqual(['For every 3 models, add 1 token.']);
    expect(card.sheet.loadout).toEqual([
      'Every Blue Trooper is equipped with: bolt.',
      'Every Brimstone Trooper added using the Split ability is equipped with: claws.',
    ]);
    expect(card.issues).toEqual([]);
  });

  it('Round 12: does not split defaultName containing AND into two statlines, and splits right-column ability prose off KEYWORDS', () => {
    const doc = [
      'ALPHA WITH GUNS AND JUMP PACKS',
      'M  T  SV  W  LD  OC',
      '12" 4 3+ 2 6+ 1',
      '',
      'MELEE WEAPONS            RANGE A WS S AP D      ABILITIES',
      'Sword                    Melee 3 3+ 4 0 1       Rule: Works.',
      '',
      'KEYWORDS: Vehicle, Imperium,',
      '          Cerastus, Alpha                       Storm of Bolts: After this model has',
      '                                                shot, subtract 1 from Hit rolls.',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.sheet.statlines).toHaveLength(1);
    expect(card.sheet.statlines[0].name).toBe('ALPHA WITH GUNS AND JUMP PACKS');
    expect(card.sheet.keywords).toEqual(['Vehicle', 'Imperium', 'Cerastus', 'Alpha']);
  });

  it('Round 14: preserves right-column ABILITIES and UNIT COMPOSITION overlapping KEYWORDS, and snaps FACTION KEYWORDS left for shifted lines', () => {
    const doc = [
      'ROUND FOURTEEN',
      'M  T  SV  W  LD  OC',
      '8" 9 2+ 8 6+ 3',
      '',
      'MELEE WEAPONS            RANGE A WS S AP D      ABILITIES',
      'Talons                   Melee 7 3+ 8 -2 3      Reprisal: Once per turn,',
      '                                                when targeted, fight back.',
      'KEYWORDS: Vehicle, Walker, Imperium,            Magna-grapple: Add 2 to',
      '          Dreadnought                           Charge rolls vs Vehicles.',
      '',
      '                                                WARGEAR ABILITIES',
      '                                                Smoke Launchers: Gain Smoke.',
      '',
      '                                                    FACTION KEYWORDS:',
      '                                                   Adeptus Astartes',
      '\f',
      'ROUND FOURTEEN',
      '',
      'WARGEAR OPTIONS                                 UNIT COMPOSITION',
      '■ None                                          ■ 1 Leader',
      '                                                This model is equipped with: pistol;',
      'KEYWORDS: Vehicle, Walker, Imperium             close combat weapon.',
      '',
      '                                                    FACTION KEYWORDS:',
      '                                                   Adeptus Astartes',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.sheet.keywords).toEqual(['Vehicle', 'Walker', 'Imperium', 'Dreadnought']);
    expect(card.sheet.factionKeywords).toEqual(['Adeptus Astartes']);
    expect(card.sheet.abilities.find((a) => a.name === 'Reprisal')?.text).toBe(
      'Once per turn, when targeted, fight back.'
    );
    expect(card.sheet.abilities.find((a) => a.name === 'Magna-grapple')?.text).toBe(
      'Add 2 to Charge rolls vs Vehicles.'
    );
    expect(card.sheet.abilities.find((a) => a.name === 'Smoke Launchers')).toMatchObject({
      type: 'wargear',
      text: 'Gain Smoke.',
    });
    expect(card.sheet.loadout).toEqual([
      'This model is equipped with: pistol; close combat weapon.',
    ]);
  });

  it('Round 15: keeps U+2011 verbatim, stops at CONTINUED ON NEXT PAGE / Before selecting, keeps lowercase invulnerable save prose, stops UNIT COMPOSITION at ATTACHÉS/ALL-CAPS-with-dots, scans past One Shot with trailing stats, and splits 2-sub-column WARGEAR OPTIONS', () => {
    const doc = [
      'ROUND FIFTEEN',
      'M  T  SV  W  LD  OC',
      '- 12 3+ 22 7+ 0',
      '',
      'RANGED WEAPONS                       RANGE A   BS S AP D    ABILITIES',
      'Hunter-killer [ONE SHOT]             48"   1   2+ 14 -3 D6  Phase Shift: Models in that unit have a',
      'One Shot: Shoot once per battle.     3+ 9 -4 D6             5+ invulnerable save against ranged attacks.',
      'Multi-melta [MELTA 2]                18"   2   3+ 6 0 1     Battle\u2011shocked test.',
      'Twin bolter',
      '                                                            ABILITIES CONTINUED ON NEXT PAGE…',
      'Before selecting targets for this weapon, select one.',
      '\f',
      'ROUND FIFTEEN',
      '',
      'WARGEAR OPTIONS                                             UNIT COMPOSITION',
      '■ Left option one.                  ■ Right option one.     ■ 1 Master A, 1 Officer B and',
      '  ◦ 1 blade                           ◦ 1 shield              1 Astropath C.',
      '                                    * The profile for this',
      '                                      weapon is on card X.',
      '■ Left option two.                  ■ Right option two.     ATTACHÉS',
      '                                                            Must join a squad.',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.sheet.abilities.find((a) => a.name === 'Phase Shift')?.text).toBe(
      'Models in that unit have a 5+ invulnerable save against ranged attacks. Battle\u2011shocked test.'
    );
    expect(card.issues.filter((i) => i.path === 'weapons')).toEqual([
      { path: 'weapons', detail: 'test.txt:1: ranged count mismatch: 3 names vs 2 stat rows' },
    ]);
    expect(card.sheet.models.map((m) => [m.name, m.min, m.max])).toEqual([
      ['Master A', 1, 1],
      ['Officer B', 1, 1],
      ['Astropath C', 1, 1],
    ]);
    expect(card.issues.filter((i) => i.path === 'models')).toEqual([]);
    expect(card.sheet.options).toEqual([
      'Left option one. ◦ 1 blade',
      'Left option two.',
      'Right option one. ◦ 1 shield',
      'Right option two.',
    ]);
  });

  it('Round 16: skips drone rules-reference footnotes (* / **, straight/curly apostrophe, kerned), preserves *** constraint footnotes separately, and splits 2-space 2-sub-column WARGEAR OPTIONS', () => {
    const doc = [
      'ROUND SIXTEEN',
      'M  T  SV  W  LD  OC',
      '8" 5  3+  4  7+  2',
      '',
      'RANGED WEAPONS                       RANGE A BS S AP D    ABILITIES',
      'Burst cannon                         18"   4 4+ 5 0  1    Core: Deep Strike',
      '\f',
      'ROUND SIXTEEN',
      '',
      'WARGEAR OPTIONS                                              UNIT COMPOSITION',
      '■ Model A can take 1 gun.  ■ Model B can take up to 2:            ■ 1 Model A',
      '  ◦ 1 gun drone**            ◦ 1 shield drone**                   ■ 1 Model B',
      '                                                                  Every model is equipped with:',
      '                           ** T\u0007 his drone’s rules can be found   burst cannon.',
      '                             on the Drones page.',
      '',
      '                           *** E\u0007 ach model cannot be',
      '                              equipped with more than 3',
      '                              ranged weapons.',
      '\f',
    ].join('\n');
    const [card] = parseFactionPack('test.txt', doc);
    expect(card.sheet.options).toEqual([
      'Model A can take 1 gun. ◦ 1 gun drone**',
      'Model B can take up to 2: ◦ 1 shield drone**',
      '*** Each model cannot be equipped with more than 3 ranged weapons.',
    ]);

    const straightDoc = [
      'STRAIGHT APOSTROPHE',
      'M  T  SV  W  LD  OC',
      '8" 5  3+  4  7+  2',
      '',
      'ABILITIES',
      'Core: Deep Strike',
      '\f',
      'STRAIGHT APOSTROPHE',
      '',
      'WARGEAR OPTIONS                                   UNIT COMPOSITION',
      '■ Model A can take 1 missile drone.*              ■ 1 Model A',
      '',
      '  * This drone\'s rules can be found on the Drones page at the end of this document.',
      '\f',
    ].join('\n');
    const [straightCard] = parseFactionPack('test.txt', straightDoc);
    expect(straightCard.sheet.options).toEqual([
      'Model A can take 1 missile drone.*',
    ]);
  });
});
