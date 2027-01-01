// The shape of the prose-free public data (task 25.20, design 25.00 §5.1). Node standard library
// only, so the exporter (`bsdata/publicExport.ts`) and the commit guard (`check-no-game-data.mjs`,
// task 25.30) judge the same thing. Pure: no file access, no side effects.
//
// "Prose" is anything a datasheet prints as rules wording: an ability's text, a detachment
// bonus's text, an invulnerable-save condition. The public data carries names, phases and
// numbers only. `findProse` is deliberately structural (an allow-list of shapes), not a
// word list, so a renamed key holding a paragraph is caught too.

/** Tracked public faction files, repo-relative with forward slashes. Case-sensitive. */
export const PUBLIC_FACTION_PATH = /^src\/data\/public\/factions-v3\/[a-z0-9][a-z0-9-]*\.json$/;
/** The tracked public chapter overlays, repo-relative. */
export const PUBLIC_OVERLAY_PATH = 'src/data/public/chapterOverlays.json';

/**
 * The properties of `definitions.unit` in `src/data/unit.schema.json`, in schema order. A test
 * pins this list to the schema, so a new unit field cannot pass the guard unnoticed.
 */
export const UNIT_KEYS = [
  'id',
  'name',
  'faction',
  'role',
  'basePoints',
  'stats',
  'options',
  'weapons',
  'abilities',
  'detachmentBonuses',
  'modelGroups',
  'pointTiers',
  'pointsByType',
  'modelSwap',
  'wargearPoints',
  'unitWargearGroups',
  'unitWargearOptions',
  'itemEffects',
  'crucible',
  'inPlayOnly',
  'allyGroup',
  'sharedLimits',
  'transportCapacity',
  'transportCountsUnits',
  'transportCapacityWith',
  'orders',
  'extraProfiles',
];

/** Most violations `findProse` returns. */
export const MAX_VIOLATIONS = 20;

const PROSE_KEYS = new Set([
  'text',
  'rule',
  'rules',
  'lore',
  'flavour',
  'flavor',
  'body',
  'content',
  'summary',
  'note',
  'notes',
  'legend',
]);
const OPTION_ARRAYS = new Set(['availableOptions', 'unitWargearOptions']);
const ABILITY_KEYS = new Set(['name', 'phase', 'group']);
const BONUS_KEYS = new Set(['validationKeys', 'name', 'phase']);
const OVERLAY_KEYS = ['baseFaction', 'excludedBaseUnitIds'];
export const MAX_ABILITY_TEXT = 80;
const MAX_OPTION_DESCRIPTION = 160;
const MAX_PLAIN_STRING = 100;
const BSDATA_MARKUP_RE = /\^\^|\*\*/;
const HTML_TAG_RE = /<[^>]*>/;

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

const hasControlChar = (text) => {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
};

/**
 * Validates an ability's optional `group` heading. Returns a problem message when invalid, or null.
 * Shared by `findProse` and `bsdata/publicExport.ts` so both enforce identical rules.
 * @param {unknown} value
 * @returns {string | null}
 */
export function checkAbilityGroup(value) {
  if (typeof value !== 'string') return 'ability group must be a string';
  const trimmed = value.trim();
  if (trimmed === '') return 'ability group must be a non-empty string';
  if (hasControlChar(value)) return 'ability group must not contain control characters';
  if (value.length > MAX_ABILITY_TEXT) {
    return `ability group longer than ${MAX_ABILITY_TEXT} characters`;
  }
  if (BSDATA_MARKUP_RE.test(trimmed)) return 'ability group must not contain BSData markup';
  if (HTML_TAG_RE.test(trimmed)) return 'ability group must not contain HTML tags';
  return null;
}

/**
 * Finds what the public data must not contain.
 * @param {'faction' | 'overlays'} kind a faction file (an array of units) or the overlays file
 * @param {unknown} value the parsed JSON
 * @returns {string[]} up to MAX_VIOLATIONS messages, "<path>: <problem>"; [] when clean
 */
export function findProse(kind, value) {
  /** @type {string[]} */
  const out = [];
  const add = (where, problem) => {
    if (out.length < MAX_VIOLATIONS) out.push(`${where}: ${problem}`);
  };

  const checkString = (where, text) => {
    if (text.includes('\n')) add(where, 'a string with a line break');
    else if (text.length > MAX_PLAIN_STRING && /\s/.test(text)) {
      add(where, `a ${text.length}-character string with spaces (prose)`);
    }
  };

  const checkOptionDescription = (where, option) => {
    const text = option.description;
    if (typeof text !== 'string') return add(where + '.description', 'must be a string');
    if (text.length > MAX_OPTION_DESCRIPTION) {
      add(where + '.description', `longer than ${MAX_OPTION_DESCRIPTION} characters`);
    }
    const hasOwnName = Object.hasOwn(option, 'name');
    if (hasOwnName) {
      if (typeof option.name !== 'string' || !text.includes(option.name)) {
        add(where + '.description', 'does not contain the option name');
      }
    }
    if (text.includes('\n')) add(where + '.description', 'has a line break');
    // Allow sentence punctuation inside the option's own name only when the description ends with
    // that name and the preceding prefix has no sentence punctuation.
    const checkTarget =
      hasOwnName &&
      typeof option.name === 'string' &&
      option.name.length > 0 &&
      text.endsWith(option.name)
        ? text.slice(0, text.length - option.name.length)
        : text;
    if (/[.!?](\s|$)/.test(checkTarget)) add(where + '.description', 'has sentence punctuation');
  };

  const checkKeys = (where, entry, allowed, label) => {
    for (const key of Object.keys(entry)) {
      if (!allowed.has(key)) add(`${where}.${key}`, `not allowed on ${label}`);
    }
  };

  const checkAbilities = (where, list, role) => {
    if (!Array.isArray(list)) return add(where, 'abilities must be an array');
    list.forEach((entry, index) => {
      const at = `${where}[${index}]`;
      if (typeof entry === 'string') {
        if (role === 'pick') add(at, 'a pick ability must be an object');
        else if (entry.length > MAX_ABILITY_TEXT) {
          add(at, `an ability string longer than ${MAX_ABILITY_TEXT} characters`);
        }
      } else if (isObject(entry)) {
        if (role === 'weapon') add(at, 'a weapon ability must be a string');
        else {
          checkKeys(at, entry, ABILITY_KEYS, 'an ability');
          if (Object.hasOwn(entry, 'group') && entry.group !== undefined) {
            const problem = checkAbilityGroup(entry.group);
            if (problem !== null) add(`${at}.group`, problem);
          }
        }
      } else {
        add(at, 'not a string or an object');
      }
    });
  };

  const checkBonuses = (where, list) => {
    if (!Array.isArray(list)) return add(where, 'detachmentBonuses must be an array');
    list.forEach((entry, index) => {
      const at = `${where}[${index}]`;
      if (isObject(entry)) checkKeys(at, entry, BONUS_KEYS, 'a detachment bonus');
      else add(at, 'not an object');
    });
  };

  /**
   * @param {unknown} node
   * @param {string} where path of the node
   * @param {string | null} key the property that holds the node (the array's, for an element)
   * @param {boolean} inArray whether the node is an element of an array
   */
  const walk = (node, where, key, inArray) => {
    if (typeof node === 'string') return checkString(where, node);
    if (Array.isArray(node)) {
      node.forEach((item, index) => walk(item, `${where}[${index}]`, inArray ? null : key, true));
      return;
    }
    if (!isObject(node)) return;
    const isOption = inArray && key !== null && OPTION_ARRAYS.has(key);
    const isWeapon = inArray && key === 'weapons';
    for (const [name, child] of Object.entries(node)) {
      const at = `${where}.${name}`;
      if (name === 'invulnerableSaveCondition') add(at, 'an invulnerable save condition is prose');
      else if (PROSE_KEYS.has(name.toLowerCase())) add(at, 'a prose key');
      else if (name === 'description') {
        if (isOption) checkOptionDescription(where, node);
        else add(at, 'description is allowed only on a wargear option');
        continue;
      } else if (name === 'abilities') {
        const role = isWeapon ? 'weapon' : key === 'effect' && !inArray ? 'pick' : 'unit';
        checkAbilities(at, child, role);
      } else if (name === 'detachmentBonuses') {
        checkBonuses(at, child);
      }
      walk(child, at, name, false);
    }
  };

  if (kind === 'faction') {
    if (!Array.isArray(value)) {
      add('$', 'a faction file must be an array of units');
      return out;
    }
    const known = new Set(UNIT_KEYS);
    value.forEach((unit, index) => {
      const at = `[${index}]`;
      if (!isObject(unit)) return add(at, 'a unit must be an object');
      for (const field of ['id', 'name', 'faction']) {
        if (typeof unit[field] !== 'string') add(`${at}.${field}`, 'must be a string');
      }
      for (const field of Object.keys(unit)) {
        if (!known.has(field)) add(`${at}.${field}`, 'not a unit field');
      }
    });
    walk(value, '$', null, false);
    return out;
  }

  if (kind !== 'overlays') {
    add('$', `unknown kind ${String(kind)}`);
    return out;
  }
  if (!isObject(value)) {
    add('$', 'overlays must be an object keyed by chapter');
    return out;
  }
  for (const [chapter, entry] of Object.entries(value)) {
    const at = `$[${JSON.stringify(chapter)}]`;
    if (!isObject(entry)) {
      add(at, 'must be an object');
      continue;
    }
    for (const field of Object.keys(entry)) {
      if (!OVERLAY_KEYS.includes(field)) add(`${at}.${field}`, 'not an overlay field');
    }
    if (typeof entry.baseFaction !== 'string') add(`${at}.baseFaction`, 'must be a string');
    const ids = entry.excludedBaseUnitIds;
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
      add(`${at}.excludedBaseUnitIds`, 'must be an array of strings');
    } else {
      ids.forEach((id, index) => checkString(`${at}.excludedBaseUnitIds[${index}]`, id));
    }
    if (typeof entry.baseFaction === 'string') checkString(`${at}.baseFaction`, entry.baseFaction);
  }
  return out;
}

/**
 * Whether bytes are exactly what `JSON.stringify(value, null, 2) + '\n'` writes as UTF-8: no BOM,
 * no CR, no NUL, no other encoding. Rejects UTF-16, CRLF, tabs, minified JSON and a missing
 * final newline.
 * @param {Uint8Array} bytes
 * @returns {{ ok: boolean, value?: unknown, reason?: string }}
 */
export function isCanonicalJson(bytes) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return { ok: false, reason: 'not valid UTF-8' };
  }
  if (text.charCodeAt(0) === 0xfeff) return { ok: false, reason: 'starts with a byte order mark' };
  if (text.includes('\r')) return { ok: false, reason: 'has a carriage return (CRLF)' };
  if (text.includes('\0')) return { ok: false, reason: 'has a NUL character' };
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'not valid JSON' };
  }
  if (text !== JSON.stringify(value, null, 2) + '\n') {
    return { ok: false, reason: 'not written as JSON.stringify(value, null, 2) plus a newline' };
  }
  return { ok: true, value };
}
