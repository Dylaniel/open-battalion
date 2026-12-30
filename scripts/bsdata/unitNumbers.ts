/**
 * The number a datasheet prints in its Transport box and in its Orders box (`Unit.transportCapacity`,
 * `transportCapacityWith`, `orders`), read from the text BSData gives, and what the capacity counts
 * (`transportCountsUnits`: models or whole units). No side effects, so tests can import it.
 *
 * Every number comes from the text. The tables below hold ids only, and only say which datasheets
 * need a judgement the text alone can't give. A text that doesn't hold exactly the numbers its
 * datasheet is expected to have stops the run, and so does a listed id no datasheet holds: a new
 * form is then looked at, not guessed. The text stays on the unit as an ability "Transport" or
 * "Orders", which the print check compares. Check the printed datasheet before adding a row.
 */

import type { Unit } from '../../src/types/army';

export const TRANSPORT = 'Transport';
export const ORDERS = 'Orders';

/** Profile types of boxes of their own; each is read as an ability named after the type. */
export const BOX_ABILITY_PROFILES: readonly string[] = [TRANSPORT, ORDERS];

/**
 * Datasheets whose Transport text is a note about how the unit embarks, not a box of its own: no
 * number. A note BSData types as a Transport profile is not listed at all, because print gives it
 * under another heading; one BSData writes as an ability stays an ability.
 */
export const PASSENGER_NOTES: readonly string[] = [
  // Fortis, Indomitor and Spectrus Kill Team [Legends].
  'edce-f61c-8029-897f',
  'c538-aaf0-5788-5c07',
  'f527-0a42-15b4-1924',
  // Renegade Heavy Weapons Squad, Ogryn Brutes and Plague Ogryns [Legends].
  '9df-7c70-84d2-e095',
  '24c4-fa24-67ff-eef',
  'a7bb-ec24-40e6-5b8c',
];

/**
 * Datasheets whose box names a second kind of passenger: only the first number is shown (owner,
 * 2026-12-29), since naming the kinds would say who may ride.
 */
export const SECOND_PASSENGER: readonly string[] = [
  'f8cc-73b7-6caa-f741', // Valkyrie Sky Talon [Legends]
  '3b7d-b14e-603-e1ad', // Storm Eagle Gunship [Legends]
  'fada-677a-f6a4-cd12', // Tyrannocyte
  '469b-3370-30f3-473a', // Stormraven Gunship (Space Marines)
  '2efe-459b-9562-e7a9', // Stormraven Gunship (Grey Knights)
  '9928-da6-4e86-ec9f', // Ghost Ark
  '9b5c-3b5a-1f80-9a74', // Harridan
  '8e75-7545-e43b-7c67', // Manta
  '9c1a-7efd-ed36-440e', // Orion Assault Dropship
  '9401-616b-6e9e-10e5', // Dreadclaw Drop Pod [Legends]
  '5bb7-ac8-4448-a4d8', // Kharybdis Assault Claw [Legends]
  'e337-7f05-f1b3-d64e', // Mastodon [Legends]
  'a80f-8343-85f3-716a', // Sokar-pattern Stormbird [Legends]
  '1051-f1e8-4ef2-4575', // Thunderhawk Transporter [Legends]
  '49c0-f84c-18c4-6377', // Orca Dropship [Legends]
];

/** Datasheets whose capacity counts whole units; every other counts models. */
export const COUNTS_UNITS: readonly string[] = [
  '2a86-2d6-6446-7f1', // Night Scythe
];

export interface CapacityByPick {
  datasheetId: string;
  /** The model group and option (our ids) under which the other number holds. */
  modelGroupId: string;
  optionId: string;
  /**
   * BSData ids of two Transport profiles, one for each state. Without it, one text states both
   * numbers, the base one first.
   */
  profiles?: { base: string; withPick: string };
}

/** Datasheets whose capacity depends on a pick. */
export const CAPACITY_BY_PICK: readonly CapacityByPick[] = [
  // Battlewagon.
  {
    datasheetId: '306a-b2ac-aaf1-9a7c',
    modelGroupId: 'battlewagon',
    optionId: 'big-gun-killkannon',
  },
  // Squiggoth [Legends].
  { datasheetId: 'df63-56a0-92e1-6191', modelGroupId: 'squiggoth-legends', optionId: 'kannon' },
  // Gargantuan Squiggoth.
  {
    datasheetId: 'aeed-c6d9-4b90-376a',
    modelGroupId: 'gargantuan-squiggoth',
    optionId: 'wargear-options-supa-kannon',
  },
  // Tidewall Shieldline.
  {
    datasheetId: '1d72-cdbd-796f-7c0d',
    modelGroupId: 'tidewall-shieldline',
    optionId: 'tidewall-defence-platform',
  },
  // Land Raider Proteus [Legends]: the Explorator augury web.
  {
    datasheetId: '34c8-1025-33f7-baaf',
    modelGroupId: 'land-raider-proteus-legends',
    optionId: 'explorator-augury-web',
    profiles: { base: '36a3-c721-d402-fbd', withPick: 'f53-ffc6-3321-6d2e' },
  },
];

export interface NumberTables {
  passengerNotes: readonly string[];
  secondPassenger: readonly string[];
  byPick: readonly CapacityByPick[];
  countsUnits: readonly string[];
}

export const NUMBER_TABLES: NumberTables = {
  passengerNotes: PASSENGER_NOTES,
  secondPassenger: SECOND_PASSENGER,
  byPick: CAPACITY_BY_PICK,
  countsUnits: COUNTS_UNITS,
};

/** One Transport or Orders text the abilities walk kept for a datasheet. */
export interface BoxText {
  name: string;
  text: string;
  /** BSData id of the profile. */
  profileId?: string;
  /** Read from a profile of the type `Transport` or `Orders`, not from an ability profile. */
  typed: boolean;
}

/** BSData marks and line breaks that don't change what a text says. */
const plain = (text: string): string =>
  text
    .replace(/[\^*■]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const CAPACITY =
  /^This (?:model|fortification) has a transport capacity of (?:all of the following: ?(?:- )?)?(\d+) /i;
const EACH_CAPACITY = /transport capacity of (\d+)/gi;
/** The first of these after a number is what it counts. */
const COUNTED_NOUN = /\b(model|unit)s?\b/i;
/** "and a X model takes up the space of …" counts a passenger's room and names no second kind. */
const SECOND_KIND =
  /\b(?:also|instead|additionally) (?:transport|carry)\b|\bmodels? (?:and|or) \d|, or \d|transport capacity of all of the following|\band (?:one|an?) (?![^.,;]*\btakes? (?:up )?the space\b)/i;
/** What a passenger can't do lists keywords, which may hold an "and a". */
const EXCLUSION = /\bcannot\b[^.]*/gi;
/** Another capacity stated in words that CAPACITY and EACH_CAPACITY don't read. */
const RESTATED =
  /\b(?:reduced|increased) to\b|\bhalv(?:e|es|ed|ing)\b|\btransport capacity(?: is| becomes|:)? \d/i;
const ORDER_COUNT = /\bcan issue (?:up to )?(\d+) Orders?\b/gi;

const distinct = (boxes: BoxText[]): string[] =>
  Array.from(new Set(boxes.map((box) => plain(box.text))));

export type Counted = 'model' | 'unit';

/**
 * What the number before `rest` counts: the noun of its phrase, which ends at the sentence. A noun in
 * brackets (what a passenger can't be) counts only where the phrase has no other.
 */
const countedIn = (rest: string): Counted | undefined => {
  const phrase = rest.split(/[.;:]/)[0];
  const noun = COUNTED_NOUN.exec(phrase.replace(/\([^)]*\)/g, ' ')) ?? COUNTED_NOUN.exec(phrase);
  return noun?.[1].toLowerCase() as Counted | undefined;
};

export interface TransportNumbers {
  capacity?: number;
  withPick?: number;
  /** The numbers count whole units, not models. */
  countsUnits?: true;
}

/**
 * The capacity of one datasheet's Transport texts. A problem says why nothing can be read; a
 * passenger note has no number and no problem.
 */
export const readTransport = (
  datasheetId: string,
  boxes: BoxText[],
  tables: NumberTables = NUMBER_TABLES
): TransportNumbers & { problems: string[] } => {
  const problems: string[] = [];
  const texts = distinct(boxes);
  if (texts.length === 0) return { problems };
  if (tables.passengerNotes.includes(datasheetId)) {
    if (texts.some((text) => CAPACITY.test(text)))
      problems.push('listed as a passenger note, but the text states a capacity');
    return { problems };
  }

  const row = tables.byPick.find((entry) => entry.datasheetId === datasheetId);
  let base = texts[0];
  let other: string | undefined;
  if (row?.profiles !== undefined) {
    const textOf = (profileId: string): string | undefined => {
      const box = boxes.find((entry) => entry.profileId === profileId);
      return box === undefined ? undefined : plain(box.text);
    };
    const first = textOf(row.profiles.base);
    other = textOf(row.profiles.withPick);
    if (
      first === undefined ||
      other === undefined ||
      texts.some((text) => text !== first && text !== other)
    ) {
      problems.push('the listed Transport profiles are not the texts of the datasheet');
      return { problems };
    }
    base = first;
  } else if (texts.length > 1) {
    problems.push('several different Transport texts');
    return { problems };
  }

  const read = (text: string): number | undefined => {
    const match = CAPACITY.exec(text);
    return match === null ? undefined : Number(match[1]);
  };
  const countedBy = (text: string): Counted | undefined => {
    const match = CAPACITY.exec(text);
    return match === null ? undefined : countedIn(text.slice(match[0].length));
  };
  const capacity = read(base);
  const statements = Array.from(base.matchAll(EACH_CAPACITY));
  const each = statements.map((match) => Number(match[1]));
  if (capacity === undefined || capacity < 1) {
    problems.push('the Transport text states no capacity in a known form');
    return { problems };
  }
  const listedSecond = tables.secondPassenger.includes(datasheetId);
  if (SECOND_KIND.test(base.replace(EXCLUSION, '')) !== listedSecond) {
    problems.push(
      listedSecond
        ? 'listed for a second kind of passenger, but the text names none'
        : 'the text names a second kind of passenger: list the datasheet or read it'
    );
  }

  if (row === undefined && !listedSecond && RESTATED.test(base)) {
    problems.push('the text states the capacity a second time: list the datasheet or read it');
  }

  const inOneText = row !== undefined && row.profiles === undefined;
  if (each.length !== (inOneText ? 2 : Math.min(each.length, 1))) {
    problems.push(
      inOneText
        ? 'listed with a capacity by pick, but the text does not state two'
        : 'the text states more than one capacity'
    );
    return { problems };
  }
  let withPick: number | undefined;
  const nouns = [countedBy(base)];
  if (inOneText) {
    withPick = each[1];
    nouns.push(countedIn(base.slice(statements[1].index + statements[1][0].length)));
  } else if (other !== undefined) {
    withPick = read(other);
    nouns.push(countedBy(other));
  }
  if (row !== undefined && (withPick === undefined || withPick < 1 || withPick === capacity)) {
    problems.push('listed with a capacity by pick, but there is no other number');
  }
  const listedUnits = tables.countsUnits.includes(datasheetId);
  if (nouns.includes(undefined)) {
    problems.push('the Transport text does not say whether it counts models or units');
  } else if (nouns.some((noun) => (noun === 'unit') !== listedUnits)) {
    problems.push(
      listedUnits
        ? 'listed as counting units, but the text counts models'
        : 'the text counts units: list the datasheet'
    );
  }
  if (problems.length > 0) return { problems };
  return { capacity, withPick, ...(listedUnits && { countsUnits: true }), problems };
};

/** How many Orders the datasheet's Orders texts allow. */
export const readOrders = (boxes: BoxText[]): { orders?: number; problems: string[] } => {
  const texts = distinct(boxes);
  if (texts.length === 0) return { problems: [] };
  if (texts.length > 1) return { problems: ['several different Orders texts'] };
  const matches = Array.from(texts[0].matchAll(ORDER_COUNT), (match) => Number(match[1]));
  if (matches.length !== 1 || matches[0] < 1) {
    return { problems: ['the Orders text does not state one number of Orders in a known form'] };
  }
  return { orders: matches[0], problems: [] };
};

/** What one run met and could not read. */
export interface NumberRun {
  /** Listed datasheet ids that held a Transport text. */
  met: Set<string>;
  /** One line for each unit whose text can't be read as expected. */
  problems: Set<string>;
}

/**
 * Writes a built unit's numbers from the texts kept for its datasheet, and takes out the ability a
 * typed passenger note would give. Records what can't be read in `run`.
 */
export const applyUnitNumbers = (
  unit: Unit,
  datasheetId: string,
  boxes: BoxText[],
  run: NumberRun,
  tables: NumberTables = NUMBER_TABLES
): void => {
  const transports = boxes.filter((box) => box.name === TRANSPORT);
  const note = tables.passengerNotes.includes(datasheetId);
  const listed =
    note ||
    tables.secondPassenger.includes(datasheetId) ||
    tables.countsUnits.includes(datasheetId) ||
    tables.byPick.some((row) => row.datasheetId === datasheetId);
  if (listed && transports.length > 0) run.met.add(datasheetId);

  const transport = readTransport(datasheetId, transports, tables);
  const orders = readOrders(boxes.filter((box) => box.name === ORDERS));
  transport.problems
    .concat(orders.problems)
    .forEach((problem) => run.problems.add(unit.faction + ' / ' + unit.name + ': ' + problem));

  if (note && transports.some((box) => box.typed)) {
    const texts = new Set(transports.filter((box) => box.typed).map((box) => box.text));
    unit.abilities = unit.abilities.filter(
      (ability) =>
        typeof ability === 'string' ||
        ability.name !== TRANSPORT ||
        !texts.has(ability.description ?? '')
    );
  }
  if (transport.capacity !== undefined) unit.transportCapacity = transport.capacity;
  if (transport.countsUnits) unit.transportCountsUnits = true;
  const row = tables.byPick.find((entry) => entry.datasheetId === datasheetId);
  if (row !== undefined && transport.withPick !== undefined) {
    const option = unit.modelGroups?.[row.modelGroupId]?.availableOptions.some(
      (o) => o.id === row.optionId
    );
    if (!option)
      run.problems.add(
        unit.faction +
          ' / ' +
          unit.name +
          ': no option ' +
          row.optionId +
          ' for the capacity by pick'
      );
    else {
      unit.transportCapacityWith = {
        modelGroupId: row.modelGroupId,
        optionId: row.optionId,
        capacity: transport.withPick,
      };
    }
  }
  if (orders.orders !== undefined) unit.orders = orders.orders;
};

/** The listed datasheet ids that no datasheet with a Transport text had. */
export const unusedNumberRows = (
  met: ReadonlySet<string>,
  tables: NumberTables = NUMBER_TABLES
): string[] =>
  Array.from(
    new Set([
      ...tables.passengerNotes,
      ...tables.secondPassenger,
      ...tables.byPick.map((row) => row.datasheetId),
      ...tables.countsUnits,
    ])
  ).filter((id) => !met.has(id));
