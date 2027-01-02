/**
 * The invulnerable save of a unit outside [Crucible], read from the ability texts and written on its
 * statlines (`stats.invulnerableSave` and the fields beside it). No side effects, so tests can import
 * it. [Crucible] characters have theirs from `crucibleUnit.ts`.
 *
 * The texts are read by a closed list of forms: a text in no form, a model that can't be found, two
 * saves that don't combine or a save that reaches no statline is a problem, and the run writes
 * nothing. A new form is then looked at, not guessed. Saves an item gives are `itemEffects.ts`'s,
 * but for the Shadow Field, whose text states the roll (owner, 2026-12-29).
 *
 * The statline takes a roll, what kind of attack it is limited to or better against, and the item
 * that limits it. A text that only says a save can't be re-rolled puts no limit on when it holds.
 *
 * A model a text names must be a model group or, in a unit of one, the unit: a condition reads like a
 * name ("After moving it has ..."), and in a unit of one it would pass as a save that always holds.
 * A model an entry's name names is taken as it stands there, unless it is plainly a condition.
 */

import type { InvulnerableSaveFields, ModelGroup, Unit, UnitStats } from '../../src/types/army';

/** BSData also spells it "Invunerable". */
const SAVE_NAME = /^invul?nerable save\b/i;
const ITEM_NAME = /^shadow ?field$/i;

export type SaveKind = 'ranged' | 'melee' | 'psychic';

export interface Save {
  roll: string;
  /** Holds only against these, or is better against them. */
  against?: SaveKind;
}

export interface SaveEntry {
  saves: Save[];
  /** The one model that has it. */
  only?: string;
  /** `only` comes from the entry's name, not from its text. */
  fromName?: boolean;
  /** The one model that does not. */
  except?: string;
  /** Worded for the whole unit: an extra statline has it too. */
  wholeUnit: boolean;
  /** The item's ability, which limits it. */
  see?: string;
}

const ROLL = '([2-6]\\+)';
const SUBJECT = "([a-z][a-z'’ -]*?)";
const HAS = '(?:has|have) (?:an? )?';
const SAVE = 'invulnerable save';

const form = (source: string): RegExp => new RegExp('^' + source + '$', 'i');

const ONE_MODEL = form(`this unit's (.+?) model has a ${ROLL} ${SAVE}\\.?`);
const PLAIN = form(`${SUBJECT} ${HAS}${ROLL} ${SAVE}\\.?`);
const SAVE_OF = form(`${SUBJECT} ${HAS}${SAVE} of ${ROLL}\\.?`);
const BARE = form(ROLL);
const ONE_KIND = form(
  `${SUBJECT} ${HAS}${ROLL} ${SAVE} against (ranged|melee) attacks(?: only)?\\.?`
);
const FOOTNOTE = form(`${ROLL} this model has a \\1 ${SAVE} against (ranged|melee) attacks\\.?`);
const BETTER = form(
  `${SUBJECT} ${HAS}${ROLL} ${SAVE}\\. this ${SAVE} is improved to ${ROLL} against (melee|psychic) attacks\\.?`
);
const TWO_SENTENCES = form(
  `this unit has a ${ROLL} ${SAVE}\\. this unit has a ${ROLL} ${SAVE} against melee attacks\\.?`
);
const BOTH_KINDS = form(
  `this unit has a ${ROLL} ${SAVE} against ranged attacks, and ${ROLL} ${SAVE} against melee attacks\\.?`
);
const ALL_BUT = form(`models in this unit \\(excluding the (.+?)\\) have a ${ROLL} ${SAVE}\\.?`);
const SEE_ITEM = form(`this unit has a ${ROLL} ${SAVE}\\. \\(see (.+?) ability\\)`);
const NO_REROLL = form(
  `this model has a ${ROLL} ${SAVE}\\. you cannot re-roll invulnerable saving throws made for this model\\.?`
);
/** The roll is in the name, the text names the models. */
const NAMED_MODELS = form('(.+?) models only\\.?');
const ROLL_IN_NAME = /\(([2-6]\+)\*?\)/;
const ITEM_ROLL = form(`an? [a-z' -]+? has an ${SAVE} of ${ROLL}\\. you cannot re-roll .*`);

const THIS_MODEL = /^(this model|the bearer)$/i;
const THIS_UNIT = /^(this unit|models? in this units?)$/i;
/** Words no model's name holds: a subject with one says when or to whom, which no form reads. */
const NOT_A_NAME = /\b(this|that|while|if|when|until|once|each|bearer|models?|units?)\b/i;
/** An entry's name with one of these says when the save holds, and names no model. */
const CONDITION =
  /\b(while|whilst|when|if|unless|until|once|after|before|during|against|only|each|within|wounded|battle-shocked)\b/i;

/** BSData marks and line breaks don't change what a text says. */
const clean = (text: string): string =>
  text
    .replace(/[\^*■]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** A name as two spellings of it compare: no case, marks or [Legends] tag. */
const plainName = (name: string): string =>
  name
    .replace(/\[legends\]/i, '')
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** The model an entry's name names: "Save: Name", "Save (2+*) [Name]" or "Save (Name)". */
const nameSubject = (name: string): string | undefined => {
  const found = /\[([^\]]+)\]|:\s*(.+)$|\(([^)]*[a-z][^)]*)\)/i.exec(name);
  return found === null ? undefined : (found[1] ?? found[2] ?? found[3]).trim();
};

/** The entry whose text is about `subject`: the whole unit, this model, or a model it names. */
const about = (subject: string, saves: Save[]): SaveEntry | undefined => {
  if (THIS_UNIT.test(subject)) return { saves, wholeUnit: true };
  if (THIS_MODEL.test(subject)) return { saves, wholeUnit: false };
  if (NOT_A_NAME.test(subject)) return undefined;
  return { saves, only: subject.replace(/^(an?|the) /i, ''), wholeUnit: false };
};

/** One "Invulnerable Save" text in a known form, else `undefined`. */
const readText = (
  name: string,
  text: string,
  itemName: (said: string) => string | undefined
): SaveEntry | undefined => {
  let found: RegExpExecArray | null;
  if ((found = ONE_MODEL.exec(text)) !== null) {
    return { saves: [{ roll: found[2] }], only: found[1], wholeUnit: false };
  }
  if ((found = PLAIN.exec(text) ?? SAVE_OF.exec(text)) !== null) {
    return about(found[1], [{ roll: found[2] }]);
  }
  if (BARE.test(text)) return { saves: [{ roll: text }], wholeUnit: false };
  if ((found = ONE_KIND.exec(text)) !== null) {
    return about(found[1], [{ roll: found[2], against: found[3].toLowerCase() as SaveKind }]);
  }
  if ((found = FOOTNOTE.exec(text)) !== null) {
    return {
      saves: [{ roll: found[1], against: found[2].toLowerCase() as SaveKind }],
      wholeUnit: false,
    };
  }
  if ((found = BETTER.exec(text)) !== null) {
    const better = { roll: found[3], against: found[4].toLowerCase() as SaveKind };
    return about(found[1], [{ roll: found[2] }, better]);
  }
  if ((found = TWO_SENTENCES.exec(text)) !== null) {
    return { saves: [{ roll: found[1] }, { roll: found[2], against: 'melee' }], wholeUnit: true };
  }
  if ((found = BOTH_KINDS.exec(text)) !== null) {
    const saves: Save[] = [
      { roll: found[1], against: 'ranged' },
      { roll: found[2], against: 'melee' },
    ];
    return { saves, wholeUnit: true };
  }
  if ((found = ALL_BUT.exec(text)) !== null) {
    return { saves: [{ roll: found[2] }], except: found[1], wholeUnit: false };
  }
  if ((found = SEE_ITEM.exec(text)) !== null) {
    const see = itemName(found[2]);
    return see === undefined ? undefined : { saves: [{ roll: found[1] }], see, wholeUnit: true };
  }
  if ((found = NO_REROLL.exec(text)) !== null) {
    return { saves: [{ roll: found[1] }], wholeUnit: false };
  }
  const roll = ROLL_IN_NAME.exec(name)?.[1];
  if (roll !== undefined && (found = NAMED_MODELS.exec(text)) !== null) {
    return { saves: [{ roll }], only: found[1], wholeUnit: false };
  }
  return undefined;
};

/**
 * What one ability says of the unit's save: an entry, `'none'` for an ability that gives no save,
 * or `'unread'` for a save text in no known form.
 */
export const readSaveAbility = (
  name: string,
  description: string,
  abilityNames: readonly string[]
): SaveEntry | 'none' | 'unread' => {
  const text = clean(description);
  if (ITEM_NAME.test(name)) {
    const found = ITEM_ROLL.exec(text);
    if (found !== null) return { saves: [{ roll: found[1] }], see: name, wholeUnit: false };
    return /[2-6]\+/.test(text) ? 'unread' : 'none';
  }
  if (!SAVE_NAME.test(name)) return 'none';
  const itemName = (said: string): string | undefined => {
    const wanted = plainName(said).replace(/ /g, '');
    return abilityNames.find((other) => plainName(other).replace(/ /g, '') === wanted);
  };
  const entry = readText(name, text, itemName);
  if (entry === undefined) return 'unread';
  const named = nameSubject(name);
  if (named !== undefined && CONDITION.test(named)) return 'unread';
  if (entry.only === undefined && entry.except === undefined && named !== undefined) {
    return { ...entry, only: named, fromName: true, wholeUnit: false };
  }
  return entry;
};

const better = (roll: string, than: string): boolean => parseInt(roll, 10) < parseInt(than, 10);

/** The fields of one statline from every save it is given, or `undefined` where they don't combine. */
export const combineSaves = (entries: readonly SaveEntry[]): InvulnerableSaveFields | undefined => {
  const rolls = new Map<SaveKind | 'all', Set<string>>();
  entries.forEach((entry) =>
    entry.saves.forEach((save) => {
      const key = save.against ?? 'all';
      rolls.set(key, (rolls.get(key) ?? new Set<string>()).add(save.roll));
    })
  );
  if (Array.from(rolls.values()).some((found) => found.size > 1)) return undefined;
  const of = (key: SaveKind | 'all'): string | undefined => Array.from(rolls.get(key) ?? [])[0];
  const [all, ranged, melee, psychic] = [of('all'), of('ranged'), of('melee'), of('psychic')];
  let fields: InvulnerableSaveFields | undefined;
  if (all !== undefined) {
    const kind = melee !== undefined ? 'melee' : 'psychic';
    const other = melee ?? psychic;
    if (ranged !== undefined || (melee !== undefined && psychic !== undefined)) return undefined;
    if (other === undefined) fields = { invulnerableSave: all };
    else if (better(other, all)) {
      fields = {
        invulnerableSave: all,
        invulnerableSaveBetter: other,
        invulnerableSaveBetterAgainst: kind,
      };
    }
  } else if (psychic === undefined) {
    // One roll against ranged attacks and a better one in melee reads as print writes it.
    if (ranged !== undefined && melee !== undefined) {
      if (better(melee, ranged)) {
        fields = {
          invulnerableSave: ranged,
          invulnerableSaveBetter: melee,
          invulnerableSaveBetterAgainst: 'melee',
        };
      }
    } else if (ranged !== undefined) {
      fields = { invulnerableSave: ranged, invulnerableSaveAgainst: 'ranged' };
    } else if (melee !== undefined) {
      fields = { invulnerableSave: melee, invulnerableSaveAgainst: 'melee' };
    }
  }
  if (fields === undefined) return undefined;
  const items = new Set(entries.flatMap((entry) => (entry.see === undefined ? [] : [entry.see])));
  if (items.size > 1) return undefined;
  const see = Array.from(items)[0];
  return see === undefined ? fields : { ...fields, invulnerableSaveSee: see };
};

const sameModel = (own: string | undefined, said: string): boolean => {
  const bare = (name: string): string => plainName(name).replace(/^(an?|the) /, '');
  return own !== undefined && bare(own) === bare(said);
};

const isModel = (group: ModelGroup, name: string): boolean =>
  [group.typeName, group.name].some((own) => sameModel(own, name));

const SIX = ['movement', 'toughness', 'save', 'wounds', 'leadership', 'objectiveControl'] as const;

/**
 * Writes the save on every statline of a unit that has one. A problem leaves the unit as it was and
 * is added to `problems`, one line each, naming the unit.
 */
export const applyInvulnerableSaves = (unit: Unit, problems: Set<string>): void => {
  const found: string[] = [];
  const names = unit.abilities.map((a) => (typeof a === 'string' ? a : a.name));
  const entries: SaveEntry[] = [];
  unit.abilities.forEach((ability) => {
    if (typeof ability === 'string') return;
    const read = readSaveAbility(ability.name, ability.description ?? '', names);
    if (read === 'unread') found.push('no known form reads the save "' + ability.name + '"');
    else if (read !== 'none') entries.push(read);
  });
  const report = (): void => {
    found.forEach((what) => problems.add(unit.faction + ' / ' + unit.name + ': ' + what));
  };
  if (entries.length === 0 || found.length > 0) return report();

  const groups = Object.values(unit.modelGroups ?? {});
  const several = groups.length > 1;
  entries.forEach((entry) => {
    [entry.only, entry.except].forEach((name) => {
      if (name === undefined || groups.some((group) => isModel(group, name))) return;
      if (several) found.push('a save names "' + name + '", which no model group is');
      else if (!entry.fromName && !sameModel(unit.name, name)) {
        found.push('a save names "' + name + '", which is neither the unit nor its model');
      }
    });
  });
  if (found.length > 0) return report();

  const used = new Set<SaveEntry>();
  const fieldsOf = (given: SaveEntry[], whose: string): InvulnerableSaveFields | undefined => {
    if (given.length === 0) return undefined;
    given.forEach((entry) => used.add(entry));
    const fields = combineSaves(given);
    if (fields === undefined) found.push('the saves of ' + whose + " don't combine");
    return fields;
  };

  const named = entries.filter((entry) => entry.only !== undefined);
  const others = entries.filter((entry) => entry.only === undefined);
  const forGroup = (group: ModelGroup): SaveEntry[] => {
    // A unit with one model group takes a save whatever model it names; a text's was checked above.
    const own = named.filter((entry) => !several || isModel(group, entry.only ?? ''));
    return (own.length > 0 ? own : others).filter(
      (entry) => entry.except === undefined || !isModel(group, entry.except)
    );
  };

  const groupFields = groups.map((group) => fieldsOf(forGroup(group), group.name));
  // A unit without model groups shows its own statline.
  const unitFields = groups.length > 0 ? undefined : fieldsOf(entries, unit.name);
  const forExtras = entries.filter(
    (entry) => entry.wholeUnit && entry.only === undefined && entry.except === undefined
  );
  const extraFields = (unit.extraProfiles ?? []).map((extra) => fieldsOf(forExtras, extra.name));

  const byType = new Map<string, string>();
  groups.forEach((group, i) => {
    const type = group.typeId ?? group.id;
    const given = JSON.stringify(groupFields[i] ?? null);
    if (byType.has(type) && byType.get(type) !== given) {
      found.push('models of the type "' + (group.typeName ?? group.name) + '" get different saves');
    }
    byType.set(type, given);
  });
  if (entries.some((entry) => !used.has(entry))) found.push('a save reaches no statline');
  if (found.length > 0) return report();

  // Statline objects can be shared by groups and the unit: each is copied, never written to.
  const withFields = (stats: UnitStats, fields: InvulnerableSaveFields | undefined): UnitStats =>
    fields === undefined ? stats : { ...stats, ...fields };
  const own = groups.findIndex((group) => SIX.every((key) => group.stats[key] === unit.stats[key]));
  unit.stats = withFields(unit.stats, groups.length > 0 ? groupFields[own] : unitFields);
  groups.forEach((group, i) => {
    group.stats = withFields(group.stats, groupFields[i]);
  });
  unit.extraProfiles?.forEach((extra, i) => {
    extra.stats = withFields(extra.stats, extraFields[i]);
  });
};
