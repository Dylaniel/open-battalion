/**
 * What the items of a unit outside [Crucible] change on the models that hold them (tasks 21.98 and
 * 21.35), read from the ability texts and written as `ModelGroup.itemEffects`, and for unit-level
 * gear as `Unit.itemEffects`. The statlines don't change. No side effects, so tests can import it.
 *
 * An item is an ability that speaks of its bearer (or says "if equipped with") and of an
 * invulnerable save or one of six characteristics, with a number (`changesNumbers`, wider than the
 * forms, so that a new wording stops the run). Its text is read by a closed list of forms, so a
 * number always comes from the data's own text. A text in no form, an item no model can be found
 * to hold, or a table row that no longer fits is a problem, and the run writes nothing: a new case
 * is looked at, never guessed or skipped.
 *
 * Holders are found by the item's name in an option, a carried item or a group name, plus the hand
 * table `ITEM_HOLDERS`. A number a statline already counts gets no entry (`IN_STATLINE` for the
 * cases that can't be told from the value). The datasheet's "Invulnerable Save" entries and the
 * Shadow Field are `invulnerableSaves.ts`'s.
 */

import type { ModelGroup, Unit, UnitStats, WargearOption } from '../../src/types/army';
import type { ItemEffect } from '../../src/types/itemEffect';

/** What one item does, without who holds it. */
export type ItemReading = Pick<ItemEffect, 'set' | 'add' | 'wholeUnit' | 'against' | 'when'>;

/** A holder no name shows: the group of the datasheet whose models always have the item. */
export interface ItemHolder {
  datasheetId: string;
  item: string;
  group: string;
}

/** A holder whose statline already counts an added number, checked against `reference`. */
export interface CountedRow extends ItemHolder {
  /** A group without the item: the holder's number is this one's plus the item's. */
  reference: string;
}

export interface ItemTables {
  holders: readonly ItemHolder[];
  inStatline: readonly CountedRow[];
}

export interface ItemDiagnostics {
  problems: Set<string>;
  /** Table rows a unit was found for. */
  met: Set<string>;
}

/**
 * Keyed by datasheet id. Check print (the loadout line) and BSData before adding a row; a row whose
 * unit, item or group is gone stops the run.
 */
export const ITEM_HOLDERS: readonly ItemHolder[] = [
  // Imperial Navy Breachers
  {
    datasheetId: '24d5-9987-4d2-b42b',
    item: 'Endurant shield',
    group: 'navis-armsman-w-heavy-shotgun',
  },
  // Wardens of Ultramar
  { datasheetId: 'b793-b77e-9e49-d397', item: 'Storm Shield', group: 'veteran-sergeant-metaurus' },
  { datasheetId: 'b793-b77e-9e49-d397', item: 'Refractor Field', group: 'gaius-silva' },
  // Storm Guardians
  { datasheetId: '5452-c4a7-59fb-f05c', item: 'Serpent Shield', group: 'serpents-scale-platform' },
  // Azrael
  { datasheetId: '81bd-ce4e-229f-a88', item: 'The Lion Helm', group: 'azrael' },
  // Command Squad [Legends]: the veterans' options name the item, so no name finds the champion
  { datasheetId: '78ae-14b4-56d0-cc9d', item: 'Astartes Shield', group: 'company-champion' },
  // Hell's Last [Legends]
  { datasheetId: '2408-cf76-fe11-c6da', item: 'Regimental Banner', group: 'lesks-hero-4' },
  // Deathwing Command Squad [Legends]
  {
    datasheetId: '48fb-ebd6-dd17-729b',
    item: 'Storm Shield',
    group: 'deathwing-command-terminator-w-hammer-shield',
  },
  // Kill Team Cassius [Legends], in two factions
  { datasheetId: '88af-6e47-7162-b1be', item: 'Jump Pack', group: 'antor-delassio' },
  { datasheetId: '88af-6e47-7162-b1be', item: 'Jump Pack', group: 'edryc-setorax' },
  { datasheetId: '4042-67ce-8d45-ed33', item: 'Jump Pack', group: 'antor-delassio' },
  { datasheetId: '4042-67ce-8d45-ed33', item: 'Jump Pack', group: 'edryc-setorax' },
];

/** Custodian Guard's vexilla bearer: its statline has its shield's and its banner's numbers. */
export const IN_STATLINE: readonly CountedRow[] = [
  {
    datasheetId: '91b3-2e1c-e642-d213',
    item: 'Praesidium Shield',
    group: 'custodian-guard-vexilla-praesidium-shield-misericordia',
    reference: 'custodian-guard-guardian-spear',
  },
  {
    datasheetId: '91b3-2e1c-e642-d213',
    item: 'Vexilla',
    group: 'custodian-guard-vexilla-praesidium-shield-misericordia',
    reference: 'custodian-guard-guardian-spear',
  },
];

const rowKey = (table: 'holder' | 'counted', row: ItemHolder): string =>
  [table, row.datasheetId, row.item, row.group].join('|');

/** Table rows no unit of the run was found for. */
export const unusedItemRows = (
  met: ReadonlySet<string>,
  tables: ItemTables = { holders: ITEM_HOLDERS, inStatline: IN_STATLINE }
): string[] => [
  ...tables.holders
    .filter((row) => !met.has(rowKey('holder', row)))
    .map((r) => rowKey('holder', r)),
  ...tables.inStatline
    .filter((row) => !met.has(rowKey('counted', row)))
    .map((r) => rowKey('counted', r)),
];

/* ------------------------------------------------------------------ */
/* The text                                                            */
/* ------------------------------------------------------------------ */

/** BSData marks, spellings of ’ and line breaks don't change what a text says. */
const clean = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[\^*■]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const SAVE_ENTRY = /^invul?nerable save\b/;
const SHADOW_FIELD = /^shadow ?field$/;
const BEARER = /\bbearer\b|\bif equipped with\b/;
const CHARACTERISTIC = '(move|toughness|save|wounds|leadership|objective control)';
const CHANGES = new RegExp(
  'invulnerable|' + CHARACTERISTIC + " characteristic|bearer's (wounds|toughness)"
);
const NAMED = new RegExp('\\b' + CHARACTERISTIC + '\\b');
/** What only sounds like a characteristic or its number: dice, wounds dealt or healed, tests, moves made. */
const NO_CHARACTERISTIC = [
  /\bd[36]\b/g,
  /\b(mortal|lost|critical) wounds\b/g,
  /\bwounds\b(?= (suffered|inflicted))/g,
  /\bleadership tests?\b/g,
  /\b(normal|advance|fall back|charge|pile-in|consolidation|surge) moves?\b/g,
  /\bmake (a|that) move\b/g,
  /\b(during|after|before) (that|the|this) move\b/g,
  /\b(can|cannot|may|must) move\b/g,
];

/**
 * Whether a text may change a number: it names an invulnerable save or a characteristic as such, or
 * any other way in a sentence with a number ("+1 Wounds").
 */
const changesNumbers = (text: string): boolean =>
  CHANGES.test(text) ||
  NO_CHARACTERISTIC.reduce((rest, only) => rest.replace(only, ' '), text)
    .split('.')
    .some((sentence) => NAMED.test(sentence) && /\d/.test(sentence));

type Stat = 'movement' | 'toughness' | 'save' | 'wounds' | 'leadership' | 'objectiveControl';
const STATS: Record<string, Stat> = {
  move: 'movement',
  toughness: 'toughness',
  save: 'save',
  wounds: 'wounds',
  leadership: 'leadership',
  'objective control': 'objectiveControl',
};

/** The characteristics a set can replace, and how its value is written. */
const SET_VALUES: Partial<Record<Stat, RegExp>> = {
  movement: /^\d+"$/,
  save: /^[2-6]\+$/,
  wounds: /^\d+$/,
  leadership: /^\d\+$/,
};
const SET_ORDER: Stat[] = ['movement', 'save', 'wounds', 'leadership'];
const ADDED: Stat[] = ['toughness', 'wounds', 'objectiveControl'];

const form = (source: string): RegExp => new RegExp('^' + source + '$');

const ROLL = '([2-6]\\+)';
const SAVE = 'invulnerable save';
const END = '\\.?';
/** Further clauses that change none of these numbers. */
const EXTRA_CLAUSES = [
  ' and each time [^.]*, subtract \\d+ from the damage characteristic of that attack',
  ', but it loses the [a-z]+ keyword',
];
const BEARER_SAVE = form(`the bearer has an? ${ROLL} ${SAVE}(${EXTRA_CLAUSES.join('|')})?${END}`);
const UNIT_SAVE = form(
  `models in the bearer's unit have an? ${ROLL} ${SAVE}` +
    `(\\. in addition, once per battle, [^.]*\\. when it does, [^.]*feel no pain [^.]*)?${END}`
);
const LEADING_SAVE = form(
  `while the bearer is leading a unit, models in that unit have an? ${ROLL} ${SAVE}` +
    `( against ranged attacks)?${END}`
);
const MOVES_OVER =
  '(?: and can move over models and terrain(?: features)? as if they were not there)?';
const VALUE = '(\\d+[+"]?)';
const BEARER_SETS = form(
  `the bearer (?:can fly and )?has a ${CHARACTERISTIC} characteristic of ${VALUE}` +
    `(?: and a ${CHARACTERISTIC} characteristic of ${VALUE})?${MOVES_OVER}${END}`
);
const BEARER_ADDS = form(
  `add (\\d+) to the bearer's ${CHARACTERISTIC} characteristic` +
    `(?:, but it no longer has the [a-z ]+ ability)?${END}`
);
const UNIT_ADDS = form(
  `add (\\d+) to the ${CHARACTERISTIC} characteristic of models in the bearer's unit${END}`
);
const UNIT_SETS = form(
  `models in the bearer's unit have a ${CHARACTERISTIC} characteristic of ${VALUE}${END}`
);
const IMPROVES = `improve the ${CHARACTERISTIC} characteristic of models in the bearer's unit by (\\d+)`;
const UNIT_IMPROVES = form(IMPROVES + END);
/** It holds unless Battle-shocked, where Objective Control doesn't count anyway: no condition. */
const BEARER_ADDS_UNSHOCKED = form(
  `while the bearer's unit is not battle-shocked, add (\\d+) to the bearer's ` +
    `${CHARACTERISTIC} characteristic${END}`
);
const ON_OBJECTIVE = form(
  `while the bearer's unit is within range of one or more objective markers you control, ` +
    IMPROVES +
    END
);
const IF_EQUIPPED = form(
  `if equipped with an? [^,]+, this fortification has a ${CHARACTERISTIC} characteristic of ` +
    `${VALUE}${END}`
);
/** Lowers an enemy's number, so it changes none of the unit's. */
const ENEMY = form(
  `while an enemy unit is within \\d+" of the bearer, worsen the ${CHARACTERISTIC} ` +
    `characteristic of models in that unit by \\d+${END}`
);

/** The set of one or two characteristics, or `undefined` for one that can't be replaced. */
const setOf = (pairs: [string, string | undefined][]): ItemEffect['set'] | undefined => {
  const values = new Map<Stat, number | string>();
  for (const [word, value] of pairs) {
    const stat = STATS[word];
    if (value === undefined || !SET_VALUES[stat]?.test(value) || values.has(stat)) return undefined;
    values.set(stat, stat === 'movement' || stat === 'wounds' ? parseInt(value, 10) : value);
  }
  return Object.fromEntries(
    SET_ORDER.filter((stat) => values.has(stat)).map((stat) => [stat, values.get(stat)])
  );
};

const addOf = (word: string, by: number): ItemEffect['add'] | undefined => {
  const stat = STATS[word];
  return ADDED.includes(stat) ? { [stat]: by } : undefined;
};

/** A better Leadership is a lower number; no other characteristic is worded this way. */
const improveOf = (word: string, by: number): ItemEffect['add'] | undefined =>
  STATS[word] === 'leadership' ? { leadership: -by } : undefined;

const readForms = (text: string): ItemReading | 'none' | undefined => {
  let found: RegExpExecArray | null;
  /** A further clause that speaks of a number read here would be lost. */
  const extra = (clause: string | undefined): boolean =>
    clause !== undefined && changesNumbers(clause);
  if ((found = BEARER_SAVE.exec(text)) !== null) {
    return extra(found[2]) ? undefined : { set: { invulnerableSave: found[1] } };
  }
  if ((found = UNIT_SAVE.exec(text)) !== null) {
    return extra(found[2]) ? undefined : { set: { invulnerableSave: found[1] }, wholeUnit: true };
  }
  if ((found = LEADING_SAVE.exec(text)) !== null) {
    const set = { invulnerableSave: found[1] };
    return found[2] === undefined
      ? { set, when: 'leading' }
      : { set, against: 'ranged', when: 'leading' };
  }
  const written = (set: ItemEffect['set'], wholeUnit?: true): ItemReading | undefined =>
    set === undefined ? undefined : wholeUnit ? { set, wholeUnit } : { set };
  const added = (add: ItemEffect['add'], wholeUnit?: true): ItemReading | undefined =>
    add === undefined ? undefined : wholeUnit ? { add, wholeUnit } : { add };
  if ((found = BEARER_SETS.exec(text)) !== null) {
    const pairs: [string, string | undefined][] = [[found[1], found[2]]];
    if (found[3] !== undefined) pairs.push([found[3], found[4]]);
    return written(setOf(pairs));
  }
  if ((found = IF_EQUIPPED.exec(text)) !== null) return written(setOf([[found[1], found[2]]]));
  if ((found = UNIT_SETS.exec(text)) !== null) {
    return written(setOf([[found[1], found[2]]]), true);
  }
  if ((found = BEARER_ADDS.exec(text) ?? BEARER_ADDS_UNSHOCKED.exec(text)) !== null) {
    return added(addOf(found[2], Number(found[1])));
  }
  if ((found = UNIT_ADDS.exec(text)) !== null) {
    return added(addOf(found[2], Number(found[1])), true);
  }
  if ((found = UNIT_IMPROVES.exec(text)) !== null) {
    return added(improveOf(found[1], Number(found[2])), true);
  }
  if ((found = ON_OBJECTIVE.exec(text)) !== null) {
    const reading = added(improveOf(found[1], Number(found[2])), true);
    return reading === undefined ? undefined : { ...reading, when: 'objective' };
  }
  return ENEMY.test(text) ? 'none' : undefined;
};

/**
 * What one ability says an item changes: a reading, `'none'` for an ability that is no item of
 * these, or `'unread'` for one that is and is in no known form.
 */
export const readItemAbility = (
  name: string,
  description: string
): ItemReading | 'none' | 'unread' => {
  const own = clean(name);
  if (SAVE_ENTRY.test(own) || SHADOW_FIELD.test(own)) return 'none';
  const text = clean(description);
  if (!BEARER.test(text) || !changesNumbers(text)) return 'none';
  return readForms(text) ?? 'unread';
};

/* ------------------------------------------------------------------ */
/* The holders                                                         */
/* ------------------------------------------------------------------ */

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether `said` holds the item's name as whole words. */
const names = (said: string, item: string): boolean =>
  new RegExp('(^|[^a-z0-9])' + escaped(clean(item)) + '($|[^a-z0-9])').test(clean(said));

const optionName = (option: WargearOption): string => option.name ?? option.description;

/** The number of a characteristic: a roll "7+" is 7. */
const numberOf = (value: unknown): number | undefined => {
  if (typeof value === 'number') return value;
  const found = typeof value === 'string' ? /^(\d+)[+"]?$/.exec(value) : null;
  return found === null ? undefined : Number(found[1]);
};

/** The characteristics a set replaces; the invulnerable save is never taken as counted. */
const countedKeys = (set: ItemEffect['set']): (keyof UnitStats)[] =>
  (Object.keys(set ?? {}) as (keyof UnitStats)[]).filter((key) => key !== 'invulnerableSave');

/** Whether the statline already reads as the item sets it. */
const showsSet = (stats: UnitStats, { set }: ItemReading): boolean => {
  const keys = countedKeys(set);
  const values = (set ?? {}) as Partial<Record<keyof UnitStats, unknown>>;
  return keys.length > 0 && keys.every((key) => numberOf(stats[key]) === numberOf(values[key]));
};

/** Whether the statline reads as `other` with the item's amounts added. */
const showsAdd = (stats: UnitStats, other: UnitStats, { add }: ItemReading): boolean =>
  Object.entries(add ?? {}).every(([key, by]) => {
    const own = numberOf(stats[key as keyof UnitStats]);
    const without = numberOf(other[key as keyof UnitStats]);
    return own !== undefined && without !== undefined && own === without + by;
  });

interface GroupHolder {
  groupId: string;
  group: ModelGroup;
  /** The options that give it; empty where the models always have it. */
  optionIds: string[];
}

const groupHolders = (
  groups: [string, ModelGroup][],
  item: string,
  tabled: ReadonlySet<string>,
  found: string[]
): GroupHolder[] =>
  groups.flatMap(([groupId, group]) => {
    const options = group.availableOptions.filter((option) => names(optionName(option), item));
    const carried = Object.entries(group.wargearNames ?? {})
      .filter(([, said]) => names(said, item))
      .map(([id]) => id);
    const fixed = carried.length > 0 || names(group.name, item) || tabled.has(groupId);
    if (options.length === 0 && !fixed) return [];
    const choices = group.wargearGroups ?? [];
    const defaults = new Set(choices.flatMap((choice) => choice.defaultOptionIds ?? []));
    if (options.length > 0) {
      if (fixed && !options.some((option) => defaults.has(option.id))) {
        found.push(
          `"${item}": ${groupId} has it fixed and has an option for it that is no default, ` +
            'so the fixed copies would be lost'
        );
      }
    } else if (choices.some((c) => (c.replaces ?? []).some((id) => carried.includes(id)))) {
      found.push(`"${item}": ${groupId} carries it, but a choice group replaces it`);
    }
    return [{ groupId, group, optionIds: options.map((option) => option.id) }];
  });

/** Two items whose names are both in one option can't be told apart there. */
const checkShared = (unit: Unit, items: string[], found: string[]): void => {
  const options = [
    ...Object.values(unit.modelGroups ?? {}).flatMap((group) => group.availableOptions),
    ...(unit.unitWargearOptions ?? []),
  ];
  options.forEach((option) => {
    const matched = items.filter((item) => names(optionName(option), item));
    if (matched.length > 1) {
      found.push(`the option ${option.id} matches the items ${matched.join(' and ')}`);
    }
  });
};

/** An entry with its keys in one order, so that one item reads the same on every group. */
const entryOf = (
  name: string,
  { set, add, wholeUnit, against, when }: ItemReading,
  optionIds: string[],
  inStatline: boolean
): ItemEffect => ({
  name,
  ...(set === undefined ? {} : { set: { ...set } }),
  ...(add === undefined ? {} : { add: { ...add } }),
  ...(optionIds.length === 0 ? {} : { optionIds }),
  ...(wholeUnit ? { wholeUnit } : {}),
  ...(against === undefined ? {} : { against }),
  ...(when === undefined ? {} : { when }),
  ...(inStatline ? { inStatline: true as const } : {}),
});

/**
 * Writes what the unit's items change on the groups that can hold them, and on the unit for
 * unit-level gear. A problem leaves the unit as it was and is added to `diagnostics.problems`,
 * one line each, naming the unit.
 */
export const applyItemEffects = (
  unit: Unit,
  datasheetId: string,
  diagnostics: ItemDiagnostics,
  tables: ItemTables = { holders: ITEM_HOLDERS, inStatline: IN_STATLINE }
): void => {
  const found: string[] = [];
  const report = (): void => {
    found.forEach((what) =>
      diagnostics.problems.add(unit.faction + ' / ' + unit.name + ': ' + what)
    );
  };

  const items = new Map<string, ItemReading>();
  unit.abilities.forEach((ability) => {
    if (typeof ability === 'string') return;
    const read = readItemAbility(ability.name, ability.description ?? '');
    if (read === 'none') return;
    if (read === 'unread') {
      found.push(`no known form reads the item "${ability.name}"`);
      return;
    }
    const earlier = items.get(ability.name);
    if (earlier !== undefined && JSON.stringify(earlier) !== JSON.stringify(read)) {
      found.push(`two abilities "${ability.name}" say different things`);
    }
    items.set(ability.name, read);
  });

  const groups = Object.entries(unit.modelGroups ?? {});
  const holderRows = tables.holders.filter((row) => row.datasheetId === datasheetId);
  const countedRows = tables.inStatline.filter((row) => row.datasheetId === datasheetId);
  const checkRow = (table: 'holder' | 'counted', row: ItemHolder, group: string): void => {
    diagnostics.met.add(rowKey(table, row));
    if (!items.has(row.item)) found.push(`a table row names the item "${row.item}", which is gone`);
    if (!groups.some(([id]) => id === group)) {
      found.push(`a table row names the group ${group}, which is gone`);
    }
  };
  holderRows.forEach((row) => checkRow('holder', row, row.group));
  countedRows.forEach((row) => {
    checkRow('counted', row, row.group);
    checkRow('counted', row, row.reference);
  });
  checkShared(unit, Array.from(items.keys()), found);

  const written = new Map<string, ItemEffect[]>();
  const unitWide: ItemEffect[] = [];
  items.forEach((reading, item) => {
    const tabled = new Set(holderRows.filter((r) => r.item === item).map((r) => r.group));
    const holders = groupHolders(groups, item, tabled, found);
    const gear = (unit.unitWargearOptions ?? []).filter((o) => names(optionName(o), item));
    if (holders.length === 0 && gear.length === 0) {
      found.push(`no model is found to hold the item "${item}"`);
      return;
    }

    if (gear.length > 0) {
      if (reading.wholeUnit !== true) {
        found.push(`"${item}" is unit gear, but its text gives it to its bearer only`);
      } else if (groups.every(([, group]) => showsSet(group.stats, reading))) {
        found.push(`"${item}" can be taken off, but every statline already shows it`);
      }
      unitWide.push(
        entryOf(
          item,
          reading,
          gear.map((o) => o.id),
          false
        )
      );
    }

    const others = groups.filter(([id]) => !holders.some((h) => h.groupId === id));
    holders.forEach(({ groupId, group, optionIds }) => {
      const row = countedRows.find((r) => r.item === item && r.group === groupId);
      let inStatline = false;
      if (row !== undefined) {
        const reference = unit.modelGroups?.[row.reference];
        if (optionIds.length > 0 || reference === undefined || reading.add === undefined) {
          found.push(`"${item}": the counted row of ${groupId} is for a fixed, added number`);
        } else if (
          holders.some((h) => h.groupId === row.reference) ||
          !showsAdd(group.stats, reference.stats, reading)
        ) {
          found.push(`"${item}": ${groupId} is not ${row.reference} with the item counted`);
        }
        if (reading.wholeUnit !== true) return;
        inStatline = true;
      } else if (showsSet(group.stats, reading)) {
        if (optionIds.length > 0) {
          found.push(`"${item}": ${groupId} already shows it, but can put it back`);
        } else if (
          reading.wholeUnit === true &&
          !groups.every(([, other]) => showsSet(other.stats, reading))
        ) {
          found.push(
            `"${item}": ${groupId} already shows what it sets for the unit, ` +
              'so the other models would never get it'
          );
        }
        return;
      } else if (
        reading.add !== undefined &&
        optionIds.length === 0 &&
        others.length > 0 &&
        others.every(([, other]) => showsAdd(group.stats, other.stats, reading))
      ) {
        found.push(
          `"${item}": the statline of ${groupId} may already count it; check print, then add a row`
        );
      }
      written.set(groupId, [
        ...(written.get(groupId) ?? []),
        entryOf(item, reading, optionIds, inStatline),
      ]);
    });
  });

  if (found.length > 0) return report();
  written.forEach((effects, groupId) => {
    const group = unit.modelGroups?.[groupId];
    if (group !== undefined) group.itemEffects = effects;
  });
  if (unitWide.length > 0) unit.itemEffects = unitWide;
};
