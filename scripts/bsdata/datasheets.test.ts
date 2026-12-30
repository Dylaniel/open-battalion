import * as fs from 'fs';
import * as path from 'path';
import { XMLParser } from 'fast-xml-parser';
import { describe, expect, it } from 'vitest';

import type { Unit } from '../../src/types/army';
import {
  HAS_PRIVATE_DATA,
  HAS_REAL_DATA,
  loadRealFactionSync,
  PRIVATE_DATA_DIR,
  REAL_DATA_DIR,
} from '../../src/utils/testRealData';
import { attr, isNode, listOf, newDiagnostics } from './common';
import type { Catalogue, IndexedNode, SourceIndex, XmlNode } from './common';
import {
  ALLY_LIBRARIES,
  BORROWED_DATASHEETS,
  DATASHEET_LIBRARIES,
  datasheetLibraryProblems,
  datasheetPointsOf,
  discoverDatasheets,
  markAllyGroup,
  markInPlayOnly,
  modelCategoryNamesOf,
  NOT_OFFERED_DATASHEETS,
  unusedAllyRows,
  unusedBorrowedDatasheets,
  unusedInPlayOnly,
  roleFor,
  unusedUpgradeDatasheets,
} from './datasheets';
import type { AllyLibrary, BorrowedDatasheets, DatasheetLibrary, UpgradeDatasheet } from './datasheets';

/* Invented catalogues and ids. */

const entry = (id: string, type = 'unit'): XmlNode => ({ '@_id': id, '@_name': id, '@_type': type });
const link = (targetId: string): XmlNode => ({ '@_targetId': targetId });

interface Source {
  file: string;
  id: string;
  links?: XmlNode[];
  inline?: XmlNode[];
  /** Entries only a link reaches. */
  shared?: XmlNode[];
  catalogueLinks?: XmlNode[];
}

const indexOf = (...sources: Source[]): SourceIndex => {
  const byId = new Map<string, IndexedNode>();
  const catalogues = new Map<string, Catalogue>();
  sources.forEach(({ file, id, links = [], inline = [], shared = [], catalogueLinks = [] }) => {
    const root: XmlNode = {
      '@_id': id,
      entryLinks: { entryLink: links },
      selectionEntries: { selectionEntry: inline },
      catalogueLinks: { catalogueLink: catalogueLinks },
    };
    catalogues.set(file, { file, name: file, root });
    inline.concat(shared).forEach((node) => byId.set(attr(node, 'id') ?? '', { node, file }));
  });
  return { byId, catalogues, ptsTypeId: '' };
};

const imports = (targetId: string, importRootEntries = 'true'): XmlNode => ({
  '@_targetId': targetId,
  '@_importRootEntries': importRootEntries,
});

const PAIRS: DatasheetLibrary[] = [{ catalogue: 'owner.cat', library: 'library.cat' }];

const world = (ownerLinks: XmlNode[] = [imports('lib')]): SourceIndex =>
  indexOf(
    { file: 'owner.cat', id: 'own', links: [link('ally'), link('both')], inline: [entry('own-inline', 'model')], shared: [entry('ally')], catalogueLinks: ownerLinks },
    { file: 'other.cat', id: 'oth', inline: [entry('other-unit')], catalogueLinks: [imports('lib')] },
    {
      file: 'library.cat',
      id: 'lib',
      links: [link('lib-linked'), link('lib-upgrade'), link('both')],
      inline: [entry('lib-inline', 'model'), entry('lib-inline-upgrade', 'upgrade')],
      shared: [entry('lib-linked'), entry('lib-upgrade', 'upgrade'), entry('both'), entry('not-a-root')],
    }
  );

const idsFor = (index: SourceIndex, file: string): (string | undefined)[] =>
  discoverDatasheets(index, index.catalogues.get(file) as Catalogue, newDiagnostics(), PAIRS).map((node) => attr(node, 'id'));

describe('discoverDatasheets', () => {
  it("takes the catalogue's own roots first, then its library's, each entry once and no upgrades", () => {
    expect(idsFor(world(), 'owner.cat')).toEqual(['ally', 'both', 'own-inline', 'lib-linked', 'lib-inline']);
  });

  it('adds nothing to a catalogue with no listed library, though it imports the same one', () => {
    expect(idsFor(world(), 'other.cat')).toEqual(['other-unit']);
  });

  it('counts a library root link that does not resolve', () => {
    const index = indexOf(
      { file: 'owner.cat', id: 'own', catalogueLinks: [imports('lib')] },
      { file: 'library.cat', id: 'lib', links: [link('gone')] }
    );
    const diagnostics = newDiagnostics();
    expect(discoverDatasheets(index, index.catalogues.get('owner.cat') as Catalogue, diagnostics, PAIRS)).toEqual([]);
    expect(diagnostics.unresolvedEntryLinks).toBe(1);
  });
});

describe('upgrade datasheets', () => {
  const LISTED: UpgradeDatasheet[] = [
    { id: 'squad', readAs: 'unit' },
    { id: 'lone', readAs: 'model' },
    { id: 'absent', readAs: 'unit' },
  ];
  const index = indexOf({
    file: 'owner.cat',
    id: 'own',
    links: [link('squad'), link('gear'), link('squad')],
    inline: [entry('lone', 'upgrade'), entry('pick', 'upgrade')],
    shared: [entry('squad', 'upgrade'), entry('gear', 'upgrade')],
  });
  const diagnostics = newDiagnostics();
  const found = discoverDatasheets(index, index.catalogues.get('owner.cat') as Catalogue, diagnostics, [], LISTED);

  it('takes a listed upgrade entry once, typed as its row says, and no unlisted one', () => {
    expect(found.map((node) => [attr(node, 'id'), attr(node, 'type')])).toEqual([
      ['squad', 'unit'],
      ['lone', 'model'],
    ]);
  });

  it('leaves the source entry as it was', () => {
    expect(attr(index.byId.get('squad')?.node as XmlNode, 'type')).toBe('upgrade');
  });

  it('reports the listed ids that no catalogue reached', () => {
    expect(unusedUpgradeDatasheets(diagnostics.upgradeDatasheets, LISTED)).toEqual(['absent']);
  });
});

describe('borrowed datasheets', () => {
  const home = {
    file: 'home.cat',
    id: 'home',
    inline: [entry('lord'), entry('rider', 'model'), entry('banner', 'upgrade')],
  };
  const sources = [
    { file: 'owner.cat', id: 'own', links: [link('own-unit')], shared: [entry('own-unit')], catalogueLinks: [imports('lib')] },
    { file: 'library.cat', id: 'lib', inline: [entry('lib-unit')] },
    home,
  ];
  const run = (listed: BorrowedDatasheets[], file = 'owner.cat') => {
    const index = indexOf(...sources);
    const diagnostics = newDiagnostics();
    const found = discoverDatasheets(index, index.catalogues.get(file) as Catalogue, diagnostics, PAIRS, [], listed);
    return {
      ids: found.map((node) => attr(node, 'id')),
      unused: unusedBorrowedDatasheets(diagnostics.borrowedDatasheets, listed),
    };
  };

  it("appends them after the faction's own and its library's, so those keep their ids", () => {
    const listed = [{ catalogue: 'owner.cat', ids: ['rider', 'lord'] }];
    expect(run(listed)).toEqual({ ids: ['own-unit', 'lib-unit', 'rider', 'lord'], unused: [] });
  });

  it('adds nothing to another catalogue, the home one included', () => {
    const listed = [{ catalogue: 'owner.cat', ids: ['rider'] }];
    expect(run(listed, 'home.cat').ids).toEqual(['lord', 'rider']);
  });

  it('reports an unknown id, one that is no datasheet and one the faction already has', () => {
    const listed = [{ catalogue: 'owner.cat', ids: ['lord', 'gone', 'banner', 'own-unit', 'lib-unit'] }];
    expect(run(listed)).toEqual({
      ids: ['own-unit', 'lib-unit', 'lord'],
      unused: ['owner.cat: gone', 'owner.cat: banner', 'owner.cat: own-unit', 'owner.cat: lib-unit'],
    });
  });

  it('reports a row whose catalogue was not read', () => {
    expect(run([{ catalogue: 'missing.cat', ids: ['lord'] }]).unused).toEqual(['missing.cat: lord']);
  });
});

describe('ally libraries', () => {
  const allyLib = {
    file: 'allies.cat',
    id: 'ally-lib',
    links: [link('titan-a'), link('skip-me')],
    inline: [entry('titan-b', 'model')],
    shared: [entry('titan-a', 'model'), entry('skip-me', 'model')],
  };
  const owner = { file: 'owner.cat', id: 'own', inline: [entry('own-unit')] };
  const other = { file: 'other.cat', id: 'oth', inline: [entry('other-unit')] };
  const LISTED: AllyLibrary[] = [
    {
      library: 'allies.cat',
      allyGroup: 'titan',
      catalogues: ['owner.cat'],
      excludedIds: ['skip-me'],
    },
  ];

  const run = (listed: AllyLibrary[], file = 'owner.cat') => {
    const index = indexOf(owner, other, allyLib);
    const diagnostics = newDiagnostics();
    const found = discoverDatasheets(index, index.catalogues.get(file) as Catalogue, diagnostics, [], [], [], listed);
    return {
      index,
      ids: found.map((node) => attr(node, 'id')),
      unused: unusedAllyRows(diagnostics.allyRows, listed),
    };
  };

  it('appends non-excluded library roots for listed catalogues only and records exclusions', () => {
    expect(run(LISTED)).toMatchObject({ ids: ['own-unit', 'titan-a', 'titan-b'], unused: [] });
    expect(run(LISTED, 'other.cat').ids).toEqual(['other-unit']);
  });

  it('reports an unused receiver catalogue, missing library, or unknown excluded id', () => {
    const bad: AllyLibrary[] = [
      { library: 'allies.cat', allyGroup: 'titan', catalogues: ['owner.cat', 'missing.cat'], excludedIds: ['skip-me', 'ghost'] },
      { library: 'nope.cat', allyGroup: 'unaligned', catalogues: ['owner.cat'], excludedIds: [] },
    ];
    expect(run(bad).unused).toEqual([
      'allies.cat > missing.cat',
      'allies.cat - ghost',
      'nope.cat > owner.cat',
    ]);
  });

  it('marks allyGroup from the library that holds the datasheet', () => {
    const { index } = run(LISTED);
    const allyUnit = { id: 'a', name: 'A' } as unknown as Unit;
    const ownUnit = { id: 'o', name: 'O' } as unknown as Unit;
    markAllyGroup(allyUnit, index, 'titan-a', LISTED);
    markAllyGroup(ownUnit, index, 'own-unit', LISTED);
    expect(allyUnit.allyGroup).toBe('titan');
    expect('allyGroup' in ownUnit).toBe(false);
  });

  it('excludes the five unprinted or unpriced Unaligned entries by id', () => {
    const unaligned = ALLY_LIBRARIES.find((entry) => entry.allyGroup === 'unaligned');
    expect(unaligned?.excludedIds).toEqual([
      '983d-b163-dc9f-3c54',
      '61f3-ff33-ec7a-3546',
      'a5c2-3951-e727-b64a',
      'f6f8-8759-3282-2ab',
      '20c8-d2-586d-623',
    ]);
  });
});

describe('datasheetLibraryProblems', () => {
  it('has nothing to say about a library the catalogue imports', () => {
    expect(datasheetLibraryProblems(world(), PAIRS)).toEqual([]);
  });

  it('reports a listed library that is missing', () => {
    const index = indexOf({ file: 'owner.cat', id: 'own', catalogueLinks: [imports('lib')] });
    expect(datasheetLibraryProblems(index, PAIRS)).toEqual(['library.cat: library catalogue not found']);
  });

  const noLink = 'owner.cat: no catalogueLink with importRootEntries="true" to library.cat';

  it('reports a catalogue with no link to its library', () => {
    expect(datasheetLibraryProblems(world([]), PAIRS)).toEqual([noLink]);
    expect(datasheetLibraryProblems(world([imports('elsewhere')]), PAIRS)).toEqual([noLink]);
  });

  it('reports a link that does not import the root entries', () => {
    expect(datasheetLibraryProblems(world([imports('lib', 'false')]), PAIRS)).toEqual([noLink]);
    expect(datasheetLibraryProblems(world([link('lib')]), PAIRS)).toEqual([noLink]);
  });

  it('reports a faction catalogue that is missing', () => {
    const index = indexOf({ file: 'library.cat', id: 'lib' });
    expect(datasheetLibraryProblems(index, PAIRS)).toEqual([noLink]);
  });
});

const RAW_DIR = path.resolve(process.cwd(), 'raw-data');

describe.runIf(HAS_PRIVATE_DATA && fs.existsSync(RAW_DIR))('the listed libraries in src/data/factions-v3', () => {
  const FILES: Record<string, string> = {
    'Chaos - Chaos Daemons.cat': 'chaos-daemons.json',
    'Chaos - Chaos Knights.cat': 'chaos-knights.json',
    'Imperium - Imperial Knights.cat': 'imperial-knights.json',
  };

  /** Names of the library's `unit` and `model` root entries, read without the parser's helpers. */
  const rootNames = (file: string): string[] => {
    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', parseTagValue: false, parseAttributeValue: false, processEntities: true });
    const parsed: unknown = parser.parse(fs.readFileSync(path.join(RAW_DIR, file), 'utf8'));
    const root = (parsed as XmlNode).catalogue;
    if (!isNode(root)) throw new Error('no catalogue in ' + file);
    const byId = new Map<string, XmlNode>();
    listOf(root, 'sharedSelectionEntries', 'selectionEntry')
      .concat(listOf(root, 'selectionEntries', 'selectionEntry'))
      .forEach((node) => byId.set(attr(node, 'id') ?? '', node));
    const roots = listOf(root, 'entryLinks', 'entryLink').map((node) => {
      const target = byId.get(attr(node, 'targetId') ?? '');
      if (target === undefined) throw new Error('root link leaves ' + file + ': ' + String(attr(node, 'name')));
      return target;
    });
    return roots
      .concat(listOf(root, 'selectionEntries', 'selectionEntry'))
      .filter((node) => attr(node, 'type') === 'unit' || attr(node, 'type') === 'model')
      .map((node) => attr(node, 'name') ?? '');
  };

  it.each(DATASHEET_LIBRARIES.map((pair) => [pair.library, FILES[pair.catalogue]]))(
    'holds every unit and model root of %s',
    (library, file) => {
      const units = JSON.parse(fs.readFileSync(path.join(PRIVATE_DATA_DIR, file), 'utf8')) as Unit[];
      const names = new Set(units.map((unit) => unit.name));
      const roots = rootNames(library);
      expect(roots.length).toBeGreaterThan(0);
      expect(roots.filter((name) => !names.has(name))).toEqual([]);
    }
  );
});

const priced = (points?: string): XmlNode =>
  points === undefined ? {} : { costs: { cost: { '@_name': 'pts', '@_value': points } } };

describe('datasheetPointsOf', () => {
  it('takes the price of the root link when the datasheet has none of its own', () => {
    expect(datasheetPointsOf(priced(), [priced('35')])).toBe(35);
    expect(datasheetPointsOf(priced('0'), [priced(), priced('35')])).toBe(35);
  });

  it('keeps the datasheet price when it has one', () => {
    expect(datasheetPointsOf(priced('50'), [priced('35')])).toBe(50);
  });

  it('is 0 when neither has a price', () => {
    expect(datasheetPointsOf(priced(), [])).toBe(0);
    expect(datasheetPointsOf(priced(), [priced('0')])).toBe(0);
  });
});

describe('roleFor', () => {
  it('puts a unit that is a Character in HQ', () => {
    expect(roleFor(['Infantry', 'Character'], [])).toBe('HQ');
  });

  it('puts a unit with a Character model in HQ', () => {
    expect(roleFor(['Infantry'], ['Infantry', 'Character'])).toBe('HQ');
    expect(roleFor(['Vehicle'], ['Character'])).toBe('HQ');
  });

  it('goes by the other rules for an Epic Hero that is no Character', () => {
    expect(roleFor(['Infantry', 'Epic Hero'], ['Infantry'])).toBe('ELITES');
    expect(roleFor(['Monster', 'Epic Hero'], [])).toBe('HEAVY_SUPPORT');
    expect(roleFor(['Mounted', 'Epic Hero'], [])).toBe('FAST_ATTACK');
  });

  it('keeps the earlier rules ahead of a Character', () => {
    expect(roleFor(['Aircraft', 'Character'], [])).toBe('FLYER');
    expect(roleFor(['Dedicated Transport', 'Character'], [])).toBe('DEDICATED_TRANSPORT');
    expect(roleFor(['Battleline'], ['Character'])).toBe('TROOPS');
  });

  it('reads nothing but Character from a model', () => {
    expect(roleFor(['Infantry'], ['Vehicle', 'Battleline', 'Aircraft'])).toBe('ELITES');
  });
});

describe('modelCategoryNamesOf', () => {
  const node = (...names: string[]): XmlNode => ({
    categoryLinks: { categoryLink: names.map((name) => ({ '@_name': name })) },
  });

  it("reads each model's own categories and its link's", () => {
    const entries = [{ node: node('Infantry') }, { node: node('Beast'), linkNode: node('Character') }];
    expect(modelCategoryNamesOf(entries)).toEqual(['Infantry', 'Beast', 'Character']);
  });
});

describe('in-play-only datasheets', () => {
  const sheet = (): Unit => ({ id: 'mine', name: 'Mine' }) as unknown as Unit;

  it('flags the unit of a listed datasheet and no other', () => {
    const listed = sheet();
    const other = sheet();
    markInPlayOnly(listed, 'aaa1', ['aaa1']);
    markInPlayOnly(other, 'bbb2', ['aaa1']);
    expect(listed.inPlayOnly).toBe(true);
    expect('inPlayOnly' in other).toBe(false);
  });

  it('reports a listed id that is no datasheet', () => {
    expect(unusedInPlayOnly(new Set(['aaa1']), ['aaa1', 'ccc3'])).toEqual(['ccc3']);
  });

  it('flags a datasheet that is not offered, and reports one that no faction has', () => {
    NOT_OFFERED_DATASHEETS.forEach((id) => {
      const unit = sheet();
      markInPlayOnly(unit, id);
      expect(unit.inPlayOnly).toBe(true);
    });
    expect(unusedInPlayOnly(new Set())).toEqual(expect.arrayContaining([...NOT_OFFERED_DATASHEETS]));
  });
});

describe.runIf(HAS_REAL_DATA)('the generated faction files', () => {
  const faction = (slug: string): Unit[] => loadRealFactionSync(slug);
  const abilityNames = (unit: Unit): string[] =>
    unit.abilities.map((ability) => (typeof ability === 'string' ? ability : ability.name));

  /** Borrowed unit ids by borrowing file, their home file, and what the borrower's copy lacks. */
  const BORROWED: { to: string; from: string; ids: string[]; lacks: Record<string, string[]> }[] = [
    {
      to: 'chaos-daemons',
      from: 'chaos-space-marines',
      ids: [
        'chaos-lord-on-disc-of-tzeentch-legends',
        'chaos-lord-on-juggernaut-legends',
        'chaos-lord-on-palanquin-of-nurgle-legends',
        'chaos-lord-on-steed-of-slaanesh-legends',
        'sorcerer-on-disc-of-tzeentch-legends',
        'sorcerer-on-palanquin-of-nurgle-legends',
        'sorcerer-on-steed-of-slaanesh-legends',
      ],
      lacks: {},
    },
    {
      to: 'genestealer-cults',
      from: 'astra-militarum',
      ids: ['death-rider-commissar-legends', 'hells-last-legends', 'munitorum-servitors-legends'],
      // BSData and print give the Orders rule to Astra Militarum armies only.
      lacks: {
        'death-rider-commissar-legends': ['Voice Of Command'],
        'hells-last-legends': ['Voice Of Command'],
      },
    },
  ];

  it('has a unit for every borrowed row', () => {
    expect(BORROWED.flatMap((row) => row.ids)).toHaveLength(BORROWED_DATASHEETS.flatMap((row) => row.ids).length);
  });

  it.each(BORROWED)('gives $to the units of $from as they are there', ({ to, from, ids, lacks }) => {
    const copies = faction(to);
    const home = faction(from);
    ids.forEach((id) => {
      const copy = copies.find((unit) => unit.id === id) as Unit;
      const original = home.find((unit) => unit.id === id) as Unit;
      expect(copy, id).toBeDefined();
      // Stats, points, wargear and limits: everything but the faction's name and army rules.
      expect({ ...copy, faction: '', abilities: [] }).toEqual({ ...original, faction: '', abilities: [] });
      expect(abilityNames(copy)).toEqual(abilityNames(original).filter((name) => !lacks[id]?.includes(name)));
    });
  });

  it('marks exactly these units as not offered or only in play', () => {
    const marked = fs
      .readdirSync(REAL_DATA_DIR)
      .flatMap((file) =>
        faction(file.replace('.json', ''))
          .filter((unit) => unit.inPlayOnly === true)
          .map((unit) => unit.faction + ': ' + unit.id)
      )
      .sort();
    expect(marked).toEqual([
      'Blood Angels: death-company-intercessors',
      'Genestealer Cults: ripper-swarms-parasite-of-mortrex',
      'Grey Knights: land-raider-banisher',
      'Thousand Sons: chaos-spawn-flesh-change',
      'Thousand Sons: sorcerer-on-disc-of-tzeentch-legends',
      'Tyranids: mucolid-spores-sporocyst',
      'Tyranids: ripper-swarms-parasite-of-mortrex',
      'Tyranids: spore-mines-biovore',
      'Ultramarines: captain-sicarius',
      'Ultramarines: lieutenant-titus',
      'Ultramarines: marneus-calgar',
    ]);
  });

  it('gives the 23 non-chapter files 18 Unaligned units, the 15 Imperium/Chaos files 4 Titans, and chapter files none', () => {
    const files = fs.readdirSync(REAL_DATA_DIR).sort();
    expect(files).toHaveLength(34);
    const chapters = new Set([
      'black-templars.json',
      'blood-angels.json',
      'dark-angels.json',
      'deathwatch.json',
      'imperial-fists.json',
      'iron-hands.json',
      'raven-guard.json',
      'salamanders.json',
      'space-wolves.json',
      'ultramarines.json',
      'white-scars.json',
    ]);
    const xenos = new Set([
      'aeldari.json',
      'drukhari.json',
      'genestealer-cults.json',
      'leagues-of-votann.json',
      'necrons.json',
      'orks.json',
      't-au-empire.json',
      'tyranids.json',
    ]);
    let nonChapters = 0;
    let titanReceivers = 0;
    for (const file of files) {
      const units = faction(file.replace('.json', ''));
      const titans = units.filter((u) => u.allyGroup === 'titan');
      const unaligned = units.filter((u) => u.allyGroup === 'unaligned');
      if (chapters.has(file)) {
        expect(titans, file).toHaveLength(0);
        expect(unaligned, file).toHaveLength(0);
      } else {
        nonChapters += 1;
        expect(unaligned, file).toHaveLength(18);
        if (xenos.has(file)) {
          expect(titans, file).toHaveLength(0);
        } else {
          titanReceivers += 1;
          expect(titans, file).toHaveLength(4);
        }
      }
    }
    expect(nonChapters).toBe(23);
    expect(titanReceivers).toBe(15);
  });
});
