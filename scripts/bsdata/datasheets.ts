/**
 * Which BSData entries of a catalogue are datasheets, and what is read from the datasheet entry
 * itself. No side effects, so tests can import it.
 */

import type { AllyGroup, Unit, UnitRole } from '../../src/types/army';
import { attr, listOf, resolve } from './common';
import type { Catalogue, RunDiagnostics, SourceIndex, XmlNode } from './common';
import { ptsCostOf } from './modelEntries';

/** A library catalogue that holds a faction's own datasheets. */
export interface DatasheetLibrary {
  /** The faction's catalogue file. */
  catalogue: string;
  /** The library's catalogue file. */
  library: string;
}

/**
 * The factions whose own datasheets are root entries of a library catalogue. The list is
 * explicit, and `catalogueLink importRootEntries="true"` is not followed in general, because
 * many factions import the same libraries (and others) for allies: following every such link
 * would give each of them another faction's units. Add a pair only for the faction that owns
 * the library's datasheets.
 */
export const DATASHEET_LIBRARIES: readonly DatasheetLibrary[] = [
  { catalogue: 'Chaos - Chaos Daemons.cat', library: 'Chaos - Chaos Daemons Library.cat' },
  { catalogue: 'Chaos - Chaos Knights.cat', library: 'Chaos - Chaos Knights Library.cat' },
  { catalogue: 'Imperium - Imperial Knights.cat', library: 'Imperium - Imperial Knights - Library.cat' },
];

/** A datasheet BSData types `upgrade`, so its type does not give it away. */
export interface UpgradeDatasheet {
  /** BSData id of the entry. */
  id: string;
  /** What it is read as: `model` when the entry is itself the one model, else `unit`. */
  readAs: 'unit' | 'model';
}

/**
 * The `upgrade` entries that are datasheets in print. The list is explicit because nearly every
 * `upgrade` entry is wargear or an army pick. Check the printed datasheet before adding one; an
 * id that no mapped catalogue reaches as an `upgrade` entry fails the run with nothing written.
 */
export const UPGRADE_DATASHEETS: readonly UpgradeDatasheet[] = [
  // Hand of the Archon (Drukhari): model entries in two groups, as a unit has.
  { id: '76ab-197c-bd41-181b', readAs: 'unit' },
  // X-101 [Legends] (Adeptus Mechanicus): its own Unit profile and weapons, no model entries.
  { id: 'a896-3e21-1319-c86', readAs: 'model' },
];

/** The listed ids that no catalogue reached as an `upgrade` entry. */
export const unusedUpgradeDatasheets = (
  used: ReadonlySet<string>,
  listed: readonly UpgradeDatasheet[] = UPGRADE_DATASHEETS
): string[] => listed.map((entry) => entry.id).filter((id) => !used.has(id));

/** Datasheets of another faction's catalogue that print also gives this one. */
export interface BorrowedDatasheets {
  /** The borrowing faction's catalogue file. */
  catalogue: string;
  /** BSData ids of the `unit` or `model` entries. */
  ids: readonly string[];
}

/**
 * The datasheets print gives a faction whose catalogue has no root entry or link for them. The
 * list is explicit, by entry id, because following the faction's link to the home catalogue
 * would bring in its whole roster. The unit is built as the borrowing faction's, so whatever
 * names the entry or its profiles (corrections, gear fixes, model types, limits) applies to it
 * too. Check the printed datasheet before adding one; an id that adds nothing fails the run.
 */
export const BORROWED_DATASHEETS: readonly BorrowedDatasheets[] = [
  {
    catalogue: 'Chaos - Chaos Daemons.cat',
    // From Chaos Space Marines.
    ids: [
      '7456-b122-14c3-eca9', // Chaos Lord on Disc of Tzeentch [Legends]
      'dceb-1d2c-40be-e591', // Chaos Lord on Juggernaut [Legends]
      '2af2-8812-7aa9-3db7', // Chaos Lord on Palanquin of Nurgle [Legends]
      '349b-6e2d-e554-f2c6', // Chaos Lord on Steed of Slaanesh [Legends]
      '5205-d436-bedd-e3df', // Sorcerer on Disc of Tzeentch [Legends]
      'c8b4-e13c-1a3a-7b55', // Sorcerer on Palanquin of Nurgle [Legends]
      '13b0-de3a-650c-d352', // Sorcerer on Steed of Slaanesh [Legends]
    ],
  },
  {
    catalogue: 'Genestealer Cults.cat',
    // From the Astra Militarum library.
    ids: [
      'd58c-e97f-5062-d9e1', // Death Rider Commissar [Legends]
      '2408-cf76-fe11-c6da', // Hell's Last [Legends]
      '5c5f-8f23-7f13-2af6', // Munitorum Servitors [Legends]
    ],
  },
];

/** How a run records that a borrowed row added its datasheet. */
const borrowedKey = (catalogue: string, id: string): string => catalogue + ': ' + id;

/**
 * The listed datasheets that no run added, as `catalogue: id`: an unknown id, one that is no
 * `unit` or `model` entry, one the faction already has, or a catalogue that was not read.
 */
export const unusedBorrowedDatasheets = (
  used: ReadonlySet<string>,
  listed: readonly BorrowedDatasheets[] = BORROWED_DATASHEETS
): string[] =>
  listed.flatMap(({ catalogue, ids }) =>
    ids.map((id) => borrowedKey(catalogue, id)).filter((key) => !used.has(key))
  );

/** A library of datasheets print lets other factions' armies take (`Unit.allyGroup`). */
export interface AllyLibrary {
  /** The library's catalogue file. */
  library: string;
  allyGroup: AllyGroup;
  /** The faction catalogue files that offer its datasheets. */
  catalogues: readonly string[];
  /** BSData ids of its root entries that are left out. */
  excludedIds: readonly string[];
}

/** The Imperium and Chaos catalogues, chapters aside: their armies see the Space Marines copies. */
const IMPERIUM_AND_CHAOS = [
  'Imperium - Space Marines.cat',
  'Imperium - Adepta Sororitas.cat',
  'Imperium - Adeptus Custodes.cat',
  'Imperium - Adeptus Mechanicus.cat',
  'Imperium - Agents of the Imperium.cat',
  'Imperium - Astra Militarum.cat',
  'Imperium - Grey Knights.cat',
  'Imperium - Imperial Knights.cat',
  'Chaos - Chaos Daemons.cat',
  'Chaos - Chaos Knights.cat',
  'Chaos - Chaos Space Marines.cat',
  'Chaos - Death Guard.cat',
  "Chaos - Emperor's Children.cat",
  'Chaos - Thousand Sons.cat',
  'Chaos - World Eaters.cat',
];

/**
 * The allied units, by print and not by BSData's links, which leave factions out. Explicit like
 * the other lists: a library that is missing, a catalogue that takes nothing from it and an
 * excluded id it does not hold all fail the run. Chapter catalogues are never listed.
 */
export const ALLY_LIBRARIES: readonly AllyLibrary[] = [
  {
    library: 'Library - Titans.cat',
    allyGroup: 'titan',
    // Print: one Titan in an army that is wholly Imperium or wholly Chaos.
    catalogues: IMPERIUM_AND_CHAOS,
    excludedIds: [],
  },
  {
    library: 'Unaligned Forces.cat',
    allyGroup: 'unaligned',
    catalogues: IMPERIUM_AND_CHAOS.concat([
      'Aeldari - Craftworlds.cat',
      'Aeldari - Drukhari.cat',
      'Genestealer Cults.cat',
      'Leagues of Votann.cat',
      'Necrons.cat',
      'Orks.cat',
      "T'au Empire.cat",
      'Tyranids.cat',
    ]),
    excludedIds: [
      '983d-b163-dc9f-3c54', // Sentry Gun: print has no such datasheet
      '61f3-ff33-ec7a-3546', // Searchlight: print has no such datasheet
      'a5c2-3951-e727-b64a', // Breaching Robot: print has no such datasheet
      'f6f8-8759-3282-2ab', // Imperial Fortress Walls [Legends]: no price
      '20c8-d2-586d-623', // Castellum Stronghold [Legends]: no price
    ],
  },
];

/** How a run records that a catalogue took a library's units, and that an excluded id was there. */
const receiverKey = (library: string, catalogue: string): string => library + ' > ' + catalogue;
const exclusionKey = (library: string, id: string): string => library + ' - ' + id;

/**
 * The listed catalogues that took no unit of their library, as `library > catalogue` (a catalogue
 * that was not read, or a library that is missing), and the excluded ids that are no root
 * entry of it, as `library - id`.
 */
export const unusedAllyRows = (
  used: ReadonlySet<string>,
  listed: readonly AllyLibrary[] = ALLY_LIBRARIES
): string[] =>
  listed.flatMap(({ library, catalogues, excludedIds }) =>
    catalogues
      .map((catalogue) => receiverKey(library, catalogue))
      .concat(excludedIds.map((id) => exclusionKey(library, id)))
      .filter((key) => !used.has(key))
  );

/** Sets `allyGroup` on the unit of a datasheet an ally library holds, however it was reached. */
export const markAllyGroup = (
  unit: Unit,
  index: SourceIndex,
  datasheetId: string,
  listed: readonly AllyLibrary[] = ALLY_LIBRARIES
): void => {
  const file = index.byId.get(datasheetId)?.file;
  const library = listed.find((entry) => entry.library === file);
  if (library !== undefined) unit.allyGroup = library.allyGroup;
};

/** Does `owner` link the catalogue with this id and take its root entries? */
export const importsRootEntries = (owner: Catalogue, targetId: string): boolean =>
  listOf(owner.root, 'catalogueLinks', 'catalogueLink').some(
    (link) => attr(link, 'targetId') === targetId && attr(link, 'importRootEntries') === 'true'
  );

/**
 * Why a listed pair cannot be used, one line each: the library is missing, or the faction
 * catalogue has no `catalogueLink` to it with `importRootEntries="true"`. The run fails on any.
 */
export const datasheetLibraryProblems = (
  index: SourceIndex,
  libraries: readonly DatasheetLibrary[] = DATASHEET_LIBRARIES
): string[] => {
  const problems: string[] = [];
  libraries.forEach(({ catalogue, library }) => {
    const target = index.catalogues.get(library);
    if (target === undefined) {
      problems.push(library + ': library catalogue not found');
      return;
    }
    const id = attr(target.root, 'id');
    const owner = index.catalogues.get(catalogue);
    const imports = owner !== undefined && id !== undefined && importsRootEntries(owner, id);
    if (!imports) problems.push(catalogue + ': no catalogueLink with importRootEntries="true" to ' + library);
  });
  return problems;
};

/**
 * The `unit` and `model` root entries of a catalogue, and the listed `upgrade` ones, then those
 * of its listed library, those it borrows and the allied units it offers. The catalogue's own
 * come first, so adding a library or a borrowed or allied datasheet cannot change the ids of the
 * units the catalogue already had;
 * an entry reached twice is taken once. A listed
 * `upgrade` entry is returned as a copy typed by its row, so that everything that reads the
 * type (model groups, gear, `hidden` scopes, costed upgrades) treats it as that.
 */
export const discoverDatasheets = (
  index: SourceIndex,
  catalogue: Catalogue,
  diagnostics: RunDiagnostics,
  libraries: readonly DatasheetLibrary[] = DATASHEET_LIBRARIES,
  upgrades: readonly UpgradeDatasheet[] = UPGRADE_DATASHEETS,
  borrowed: readonly BorrowedDatasheets[] = BORROWED_DATASHEETS,
  allies: readonly AllyLibrary[] = ALLY_LIBRARIES
): XmlNode[] => {
  const out: XmlNode[] = [];
  const seen = new Set<string>();

  const consider = (node: XmlNode): void => {
    const type = attr(node, 'type');
    const id = attr(node, 'id');
    const upgrade = type === 'upgrade' ? upgrades.find((entry) => entry.id === id) : undefined;
    if (type !== 'unit' && type !== 'model' && upgrade === undefined) return;
    if (id === undefined || seen.has(id)) return;
    seen.add(id);
    if (upgrade === undefined) {
      out.push(node);
      return;
    }
    diagnostics.upgradeDatasheets.add(upgrade.id);
    out.push({ ...node, '@_type': upgrade.readAs });
  };

  const considerRoots = (source: Catalogue, excluded: readonly string[] = []): string[] => {
    const skipped: string[] = [];
    const take = (node: XmlNode): void => {
      const id = attr(node, 'id');
      if (id !== undefined && excluded.includes(id)) skipped.push(id);
      else consider(node);
    };
    const links = listOf(source.root, 'entryLinks', 'entryLink');
    for (let i = 0; i < links.length; i += 1) {
      const target = resolve(index, attr(links[i], 'targetId'));
      if (target === undefined) {
        diagnostics.unresolvedEntryLinks += 1;
        continue;
      }
      take(target);
    }
    const inline = listOf(source.root, 'selectionEntries', 'selectionEntry');
    for (let i = 0; i < inline.length; i += 1) take(inline[i]);
    return skipped;
  };

  considerRoots(catalogue);
  libraries.forEach((pair) => {
    if (pair.catalogue !== catalogue.file) return;
    const library = index.catalogues.get(pair.library);
    if (library !== undefined) considerRoots(library);
  });
  borrowed.forEach((row) => {
    if (row.catalogue !== catalogue.file) return;
    row.ids.forEach((id) => {
      const target = resolve(index, id);
      if (target === undefined) return;
      const before = out.length;
      consider(target);
      if (out.length > before) diagnostics.borrowedDatasheets.add(borrowedKey(row.catalogue, id));
    });
  });
  allies.forEach(({ library, catalogues, excludedIds }) => {
    const source = index.catalogues.get(library);
    if (source === undefined || !catalogues.includes(catalogue.file)) return;
    const before = out.length;
    considerRoots(source, excludedIds).forEach((id) => diagnostics.allyRows.add(exclusionKey(library, id)));
    if (out.length > before) diagnostics.allyRows.add(receiverKey(library, catalogue.file));
  });

  return out;
};

/**
 * The unit's price before cost modifiers: the datasheet's own `pts`, else that of the catalogue's
 * root link to it (BSData writes some prices only on the link that puts the unit in a faction).
 * A datasheet with a price of its own keeps it, whatever its links say.
 */
export const datasheetPointsOf = (datasheet: XmlNode, rootLinks: readonly XmlNode[]): number => {
  const own = ptsCostOf(datasheet);
  if (own !== 0) return own;
  return rootLinks.map(ptsCostOf).find((cost) => cost !== 0) ?? 0;
};

/**
 * Datasheets for models that only appear during a game, which the unit picker does not offer
 * (`Unit.inPlayOnly`, owner decision 2026-12-24). An id that matches no datasheet fails the run.
 */
export const IN_PLAY_ONLY_DATASHEETS: readonly string[] = [
  '4390-b3c7-64d2-c1b8', // Ripper Swarms (Parasite of Mortrex): Tyranids, Genestealer Cults
  '9943-934a-221b-e0c0', // Mucolid Spores (Sporocyst)
  '80c2-aecc-5b59-7345', // Spore Mines (Biovore)
  'dd17-8cb8-ed8c-f6c8', // Chaos Spawn (Flesh Change): print has no such datasheet
];

/**
 * Datasheets print does not give, which the unit picker therefore does not offer. They take the
 * same `Unit.inPlayOnly` flag as the ones above, so armies saved with them keep them in full. An
 * id that matches no datasheet fails the run.
 */
export const NOT_OFFERED_DATASHEETS: readonly string[] = [
  '2ae8-40ec-ba34-dfe5', // Captain Sicarius (Ultramarines); print has Cato Sicarius
  '5380-5757-2c46-31cc', // Marneus Calgar (Ultramarines); print has the one in Armour of Antilochus
  'b07a-c1e9-24e5-09ee', // Lieutenant Titus (Ultramarines); print has Captain Titus
  'bb83-db85-6ce1-9a61', // Death Company Intercessors (Blood Angels)
  '69d-a656-fde3-6c3e', // Land Raider Banisher (Grey Knights)
  // Sorcerer on Disc of Tzeentch [Legends], the Thousand Sons entry only: print gives it to
  // Chaos Space Marines and Chaos Daemons, which hold another entry.
  'ef19-b2dd-72ae-4f96',
];

/** Every datasheet the picker leaves out, for either reason. */
const HIDDEN_DATASHEETS: readonly string[] = [...IN_PLAY_ONLY_DATASHEETS, ...NOT_OFFERED_DATASHEETS];

/** Sets `inPlayOnly` on the unit of a listed datasheet. */
export const markInPlayOnly = (
  unit: Unit,
  datasheetId: string,
  listed: readonly string[] = HIDDEN_DATASHEETS
): void => {
  if (listed.includes(datasheetId)) unit.inPlayOnly = true;
};

/** The listed ids that are no datasheet of any faction. */
export const unusedInPlayOnly = (
  datasheetIds: ReadonlySet<string>,
  listed: readonly string[] = HIDDEN_DATASHEETS
): string[] => listed.filter((id) => !datasheetIds.has(id));

/** The names of a node's categories. */
export const categoryNamesOf = (node: XmlNode): string[] =>
  listOf(node, 'categoryLinks', 'categoryLink')
    .map((c) => attr(c, 'name'))
    .filter((c): c is string => c !== undefined);

/** The category names of a unit's models: each model node's and, when a link reached it, the link's. */
export const modelCategoryNamesOf = (entries: ReadonlyArray<{ node: XmlNode; linkNode?: XmlNode }>): string[] =>
  entries.flatMap(({ node, linkNode }) => categoryNamesOf(node).concat(linkNode ? categoryNamesOf(linkNode) : []));

/**
 * The army section of a datasheet, by its categories; the first rule that applies. `HQ` is print's
 * "Characters": a unit is in it when it or one of its own models is a Character (BSData puts the
 * keyword on the model in some squads). Epic Hero alone says nothing: not every one is a Character.
 */
export const roleFor = (categoryNames: string[], modelCategoryNames: string[]): UnitRole => {
  const has = (name: string): boolean => categoryNames.indexOf(name) !== -1;
  if (has('Aircraft')) return 'FLYER';
  if (has('Dedicated Transport')) return 'DEDICATED_TRANSPORT';
  if (has('Battleline')) return 'TROOPS';
  if (has('Character') || modelCategoryNames.includes('Character')) return 'HQ';
  if (has('Vehicle') || has('Monster') || has('Fortification') || has('Titanic')) {
    return 'HEAVY_SUPPORT';
  }
  if (has('Mounted') || has('Beast') || has('Swarm') || has('Drone')) return 'FAST_ATTACK';
  return 'ELITES';
};
