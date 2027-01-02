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
/** Tracked public 11th-edition faction files, repo-relative with forward slashes. Case-sensitive. */
export const PUBLIC_11E_FACTION_PATH =
  /^src\/data\/public\/11th\/factions\/[a-z0-9][a-z0-9-]*\.json$/;
/** Tracked public 11th-edition rules bundle, repo-relative. */
export const PUBLIC_11E_RULES_PATH = 'src/data/public/11th/rules.json';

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

/** Allowed top-level properties on an exported prose-free 11th-edition unit. */
export const UNIT_11E_KEYS = [
  'id',
  'name',
  'faction',
  'role',
  'basePoints',
  'stats',
  'options',
  'weapons',
  'abilities',
  'modelGroups',
  'pointTiers',
  'copyPointTiers',
  'wargearPoints',
  'unitWargearGroups',
  'unitWargearOptions',
  'sharedLimits',
  'transportCapacity',
  'transportCountsUnits',
  'orders',
  'extraProfiles',
  'isLeader',
  'isSupport',
  'leaderTargets',
  'supportTargets',
  'isLegends',
  'isEpicHero',
  'keywords',
  'factionKeywords',
  'alliedPoints',
  'alliedRule',
  'cannotBeWarlord',
  'cannotTakeEnhancements',
  'unresolvedAbilities',
  'unresolvedKeywords',
  'unresolvedFactionKeywords',
];

const RULES_11E_KEYS = new Set([
  'factions',
  'subFactions',
  'detachments',
  'detachmentMeta',
  'coreStratagems',
  'allyOptions11e',
  'armyFactionKeywords',
  'chapterOverlays',
]);
const DETACHMENT_META_11E_KEYS = new Set([
  'id',
  'name',
  'dpCost',
  'forceDispositions',
  'uniqueTags',
  'enhancements',
  'rules',
  'stratagems',
]);
const ENHANCEMENT_11E_KEYS = new Set([
  'id',
  'name',
  'points',
  'upgrade',
  'copies',
  'eligibleUnitIds',
  'grantsLeader',
]);
const DETACHMENT_RULE_11E_KEYS = new Set(['id', 'name', 'phase']);
const STRATAGEM_11E_KEYS = new Set(['id', 'name', 'cp', 'turn', 'phase']);
const ALLY_OPTION_11E_KEYS = new Set([
  'id',
  'name',
  'sourceFactions',
  'detachments',
  'units',
  'keywordLimits',
  'cannotBeWarlord',
  'cannotTakeEnhancements',
  'exclusive',
  'crossChecked',
]);
const ALLY_UNIT_REF_11E_KEYS = new Set(['officialId', 'targetFaction', 'targetId']);
const ALLY_KEYWORD_LIMIT_11E_KEYS = new Set(['keyword', 'battle_size', 'max_count', 'exemptions']);
const ALLY_EXEMPTION_11E_KEYS = new Set(['donor_keywords', 'receiver_keywords']);
const RULES_11E_FORBIDDEN_KEYS = new Set([
  'text',
  'when',
  'target',
  'effect',
  'secondaryEffect',
  'secondaryEffectCost',
  'restrictions',
  'description',
  'invulnerableSaveCondition',
]);
const GAME_PHASE_SET = new Set(['Command', 'Movement', 'Shooting', 'Charge', 'Fight']);
const STRATAGEM_TURN_SET = new Set(['either', 'yours', 'opponent']);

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
 * @param {'faction' | 'overlays' | 'faction11e' | 'rules11e'} kind file kind to validate
 * @param {unknown} value the parsed JSON
 * @returns {string[]} up to MAX_VIOLATIONS messages, "<path>: <problem>"; [] when clean
 */
export function findProse(kind, value) {
  /** @type {string[]} */
  const out = [];
  const add = (where, problem) => {
    if (out.length < MAX_VIOLATIONS) out.push(`${where}: ${problem}`);
  };

  const checkString = (where, text, rejectHtml = false) => {
    if (text.includes('\n')) add(where, 'a string with a line break');
    else if (rejectHtml && HTML_TAG_RE.test(text)) add(where, 'a string with HTML tags');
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
   * @param {boolean} strict11e whether to also reject HTML tags and 11th stratagem prose keys
   */
  const walk = (node, where, key, inArray, strict11e = false) => {
    if (typeof node === 'string') return checkString(where, node, strict11e);
    if (Array.isArray(node)) {
      node.forEach((item, index) =>
        walk(item, `${where}[${index}]`, inArray ? null : key, true, strict11e)
      );
      return;
    }
    if (!isObject(node)) return;
    const isOption = inArray && key !== null && OPTION_ARRAYS.has(key);
    const isWeapon = inArray && key === 'weapons';
    const isLimitModifier = inArray && key === 'limitModifiers';
    for (const [name, child] of Object.entries(node)) {
      const at = `${where}.${name}`;
      if (name === 'invulnerableSaveCondition') add(at, 'an invulnerable save condition is prose');
      else if (PROSE_KEYS.has(name.toLowerCase())) add(at, 'a prose key');
      else if (
        strict11e &&
        (name === 'target' ||
          name === 'effect' ||
          name === 'secondaryEffect' ||
          name === 'secondaryEffectCost' ||
          name === 'restrictions' ||
          (name === 'when' && !isLimitModifier))
      ) {
        add(at, 'a prose key');
      } else if (name === 'description') {
        if (isOption) checkOptionDescription(where, node);
        else add(at, 'description is allowed only on a wargear option');
        continue;
      } else if (name === 'abilities') {
        const role = isWeapon ? 'weapon' : key === 'effect' && !inArray ? 'pick' : 'unit';
        checkAbilities(at, child, role);
      } else if (name === 'detachmentBonuses') {
        checkBonuses(at, child);
      }
      walk(child, at, name, false, strict11e);
    }
  };

  if (kind === 'faction' || kind === 'faction11e') {
    if (!Array.isArray(value)) {
      add('$', 'a faction file must be an array of units');
      return out;
    }
    const is11e = kind === 'faction11e';
    const known = new Set(is11e ? UNIT_11E_KEYS : UNIT_KEYS);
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
    walk(value, '$', null, false, is11e);
    return out;
  }

  if (kind === 'rules11e') {
    const checkStringArray = (where, list) => {
      if (!Array.isArray(list)) {
        add(where, 'must be an array of strings');
        return;
      }
      list.forEach((item, index) => {
        if (typeof item !== 'string') add(`${where}[${index}]`, 'must be a string');
        else checkString(`${where}[${index}]`, item, true);
      });
    };
    const checkPhases = (where, list) => {
      if (!Array.isArray(list)) return add(where, 'phase must be an array');
      list.forEach((item, index) => {
        if (typeof item !== 'string' || !GAME_PHASE_SET.has(item)) {
          add(`${where}[${index}]`, 'not a valid game phase');
        }
      });
    };
    const checkStrictKeys = (where, entry, allowed, label) => {
      for (const key of Object.keys(entry)) {
        if (RULES_11E_FORBIDDEN_KEYS.has(key)) add(`${where}.${key}`, 'a prose key');
        else if (!allowed.has(key)) add(`${where}.${key}`, `not allowed on ${label}`);
      }
    };
    const checkStratagem = (where, entry) => {
      if (!isObject(entry)) return add(where, 'stratagem must be an object');
      checkStrictKeys(where, entry, STRATAGEM_11E_KEYS, 'a stratagem');
      if (typeof entry.id !== 'string') add(`${where}.id`, 'must be a string');
      else checkString(`${where}.id`, entry.id, true);
      if (typeof entry.name !== 'string') add(`${where}.name`, 'must be a string');
      else checkString(`${where}.name`, entry.name, true);
      if (entry.cp !== null && (typeof entry.cp !== 'number' || !Number.isFinite(entry.cp))) {
        add(`${where}.cp`, 'must be a finite number or null');
      }
      if (entry.turn !== undefined && (typeof entry.turn !== 'string' || !STRATAGEM_TURN_SET.has(entry.turn))) {
        add(`${where}.turn`, 'not a valid stratagem turn');
      }
      if (entry.phase !== undefined) checkPhases(`${where}.phase`, entry.phase);
    };
    if (!isObject(value)) {
      add('$', '11th rules must be an object');
      return out;
    }
    checkStrictKeys('$', value, RULES_11E_KEYS, '11th rules');
    checkStringArray('$.factions', value.factions);
    if (!isObject(value.subFactions)) add('$.subFactions', 'must be an object');
    else {
      for (const [k, v] of Object.entries(value.subFactions)) {
        checkString(`$.subFactions[${JSON.stringify(k)}]`, k, true);
        checkStringArray(`$.subFactions[${JSON.stringify(k)}]`, v);
      }
    }
    if (!isObject(value.detachments)) add('$.detachments', 'must be an object');
    else {
      for (const [k, v] of Object.entries(value.detachments)) {
        checkString(`$.detachments[${JSON.stringify(k)}]`, k, true);
        checkStringArray(`$.detachments[${JSON.stringify(k)}]`, v);
      }
    }
    if (!isObject(value.detachmentMeta)) add('$.detachmentMeta', 'must be an object');
    else {
      for (const [k, list] of Object.entries(value.detachmentMeta)) {
        const atFaction = `$.detachmentMeta[${JSON.stringify(k)}]`;
        checkString(atFaction, k, true);
        if (!Array.isArray(list)) {
          add(atFaction, 'must be an array');
          continue;
        }
        list.forEach((det, dIdx) => {
          const atDet = `${atFaction}[${dIdx}]`;
          if (!isObject(det)) return add(atDet, 'detachment must be an object');
          checkStrictKeys(atDet, det, DETACHMENT_META_11E_KEYS, 'a detachment');
          if (typeof det.id !== 'string') add(`${atDet}.id`, 'must be a string');
          else checkString(`${atDet}.id`, det.id, true);
          if (typeof det.name !== 'string') add(`${atDet}.name`, 'must be a string');
          else checkString(`${atDet}.name`, det.name, true);
          if (typeof det.dpCost !== 'number' || !Number.isFinite(det.dpCost)) {
            add(`${atDet}.dpCost`, 'must be a finite number');
          }
          checkStringArray(`${atDet}.forceDispositions`, det.forceDispositions);
          checkStringArray(`${atDet}.uniqueTags`, det.uniqueTags);
          if (!Array.isArray(det.enhancements)) add(`${atDet}.enhancements`, 'must be an array');
          else {
            det.enhancements.forEach((enh, eIdx) => {
              const atEnh = `${atDet}.enhancements[${eIdx}]`;
              if (!isObject(enh)) return add(atEnh, 'enhancement must be an object');
              checkStrictKeys(atEnh, enh, ENHANCEMENT_11E_KEYS, 'an enhancement');
              if (typeof enh.id !== 'string') add(`${atEnh}.id`, 'must be a string');
              else checkString(`${atEnh}.id`, enh.id, true);
              if (typeof enh.name !== 'string') add(`${atEnh}.name`, 'must be a string');
              else checkString(`${atEnh}.name`, enh.name, true);
              if (typeof enh.points !== 'number' || !Number.isFinite(enh.points)) {
                add(`${atEnh}.points`, 'must be a finite number');
              }
              if (enh.upgrade !== undefined && typeof enh.upgrade !== 'boolean') {
                add(`${atEnh}.upgrade`, 'must be a boolean');
              }
              if (enh.copies !== undefined && (typeof enh.copies !== 'number' || !Number.isFinite(enh.copies))) {
                add(`${atEnh}.copies`, 'must be a finite number');
              }
              if (enh.eligibleUnitIds !== undefined) {
                checkStringArray(`${atEnh}.eligibleUnitIds`, enh.eligibleUnitIds);
              }
              if (enh.grantsLeader !== undefined) {
                checkStringArray(`${atEnh}.grantsLeader`, enh.grantsLeader);
              }
            });
          }
          if (det.rules !== undefined) {
            if (!Array.isArray(det.rules)) add(`${atDet}.rules`, 'must be an array');
            else {
              det.rules.forEach((rule, rIdx) => {
                const atRule = `${atDet}.rules[${rIdx}]`;
                if (!isObject(rule)) return add(atRule, 'detachment rule must be an object');
                checkStrictKeys(atRule, rule, DETACHMENT_RULE_11E_KEYS, 'a detachment rule');
                if (typeof rule.id !== 'string') add(`${atRule}.id`, 'must be a string');
                else checkString(`${atRule}.id`, rule.id, true);
                if (typeof rule.name !== 'string') add(`${atRule}.name`, 'must be a string');
                else checkString(`${atRule}.name`, rule.name, true);
                if (rule.phase !== undefined) checkPhases(`${atRule}.phase`, rule.phase);
              });
            }
          }
          if (det.stratagems !== undefined) {
            if (!Array.isArray(det.stratagems)) add(`${atDet}.stratagems`, 'must be an array');
            else det.stratagems.forEach((s, sIdx) => checkStratagem(`${atDet}.stratagems[${sIdx}]`, s));
          }
        });
      }
    }
    if (value.coreStratagems !== undefined) {
      if (!Array.isArray(value.coreStratagems)) add('$.coreStratagems', 'must be an array');
      else value.coreStratagems.forEach((s, sIdx) => checkStratagem(`$.coreStratagems[${sIdx}]`, s));
    }
    if (value.allyOptions11e !== undefined) {
      if (!isObject(value.allyOptions11e)) add('$.allyOptions11e', 'must be an object');
      else {
        for (const [k, list] of Object.entries(value.allyOptions11e)) {
          const atFaction = `$.allyOptions11e[${JSON.stringify(k)}]`;
          checkString(atFaction, k, true);
          if (!Array.isArray(list)) {
            add(atFaction, 'must be an array');
            continue;
          }
          list.forEach((opt, oIdx) => {
            const atOpt = `${atFaction}[${oIdx}]`;
            if (!isObject(opt)) return add(atOpt, 'ally option must be an object');
            checkStrictKeys(atOpt, opt, ALLY_OPTION_11E_KEYS, 'an ally option');
            if (typeof opt.id !== 'string') add(`${atOpt}.id`, 'must be a string');
            else checkString(`${atOpt}.id`, opt.id, true);
            if (typeof opt.name !== 'string') add(`${atOpt}.name`, 'must be a string');
            else checkString(`${atOpt}.name`, opt.name, true);
            checkStringArray(`${atOpt}.sourceFactions`, opt.sourceFactions);
            checkStringArray(`${atOpt}.detachments`, opt.detachments);
            if (!Array.isArray(opt.units)) add(`${atOpt}.units`, 'must be an array');
            else {
              opt.units.forEach((u, uIdx) => {
                const atU = `${atOpt}.units[${uIdx}]`;
                if (!isObject(u)) return add(atU, 'ally unit ref must be an object');
                checkStrictKeys(atU, u, ALLY_UNIT_REF_11E_KEYS, 'an ally unit ref');
                if (u.officialId !== undefined && typeof u.officialId !== 'string') {
                  add(`${atU}.officialId`, 'must be a string');
                }
                if (typeof u.targetFaction !== 'string') add(`${atU}.targetFaction`, 'must be a string');
                else checkString(`${atU}.targetFaction`, u.targetFaction, true);
                if (typeof u.targetId !== 'string') add(`${atU}.targetId`, 'must be a string');
                else checkString(`${atU}.targetId`, u.targetId, true);
              });
            }
            if (opt.keywordLimits !== undefined) {
              if (!Array.isArray(opt.keywordLimits)) add(`${atOpt}.keywordLimits`, 'must be an array');
              else {
                opt.keywordLimits.forEach((lim, lIdx) => {
                  const atL = `${atOpt}.keywordLimits[${lIdx}]`;
                  if (!isObject(lim)) return add(atL, 'keyword limit must be an object');
                  checkStrictKeys(atL, lim, ALLY_KEYWORD_LIMIT_11E_KEYS, 'a keyword limit');
                  if (typeof lim.keyword !== 'string') add(`${atL}.keyword`, 'must be a string');
                  else checkString(`${atL}.keyword`, lim.keyword, true);
                  if (typeof lim.battle_size !== 'string') add(`${atL}.battle_size`, 'must be a string');
                  else checkString(`${atL}.battle_size`, lim.battle_size, true);
                  if (typeof lim.max_count !== 'number' || !Number.isFinite(lim.max_count)) {
                    add(`${atL}.max_count`, 'must be a finite number');
                  }
                  if (lim.exemptions !== undefined) {
                    if (!Array.isArray(lim.exemptions)) add(`${atL}.exemptions`, 'must be an array');
                    else {
                      lim.exemptions.forEach((ex, exIdx) => {
                        const atEx = `${atL}.exemptions[${exIdx}]`;
                        if (!isObject(ex)) return add(atEx, 'exemption must be an object');
                        checkStrictKeys(atEx, ex, ALLY_EXEMPTION_11E_KEYS, 'an exemption');
                        checkStringArray(`${atEx}.donor_keywords`, ex.donor_keywords);
                        checkStringArray(`${atEx}.receiver_keywords`, ex.receiver_keywords);
                      });
                    }
                  }
                });
              }
            }
            for (const boolKey of ['cannotBeWarlord', 'cannotTakeEnhancements', 'exclusive']) {
              if (typeof opt[boolKey] !== 'boolean') add(`${atOpt}.${boolKey}`, 'must be a boolean');
            }
            if (opt.crossChecked !== undefined && typeof opt.crossChecked !== 'boolean') {
              add(`${atOpt}.crossChecked`, 'must be a boolean');
            }
          });
        }
      }
    }
    if (value.armyFactionKeywords !== undefined) {
      if (!isObject(value.armyFactionKeywords)) add('$.armyFactionKeywords', 'must be an object');
      else {
        for (const [k, v] of Object.entries(value.armyFactionKeywords)) {
          checkString(`$.armyFactionKeywords[${JSON.stringify(k)}]`, k, true);
          checkStringArray(`$.armyFactionKeywords[${JSON.stringify(k)}]`, v);
        }
      }
    }
    if (value.chapterOverlays !== undefined) {
      if (!isObject(value.chapterOverlays)) add('$.chapterOverlays', 'must be an object');
      else {
        for (const [chapter, entry] of Object.entries(value.chapterOverlays)) {
          const at = `$.chapterOverlays[${JSON.stringify(chapter)}]`;
          checkString(at, chapter, true);
          if (!isObject(entry)) {
            add(at, 'must be an object');
            continue;
          }
          checkStrictKeys(at, entry, new Set(OVERLAY_KEYS), 'a chapter overlay');
          if (typeof entry.baseFaction !== 'string') add(`${at}.baseFaction`, 'must be a string');
          else checkString(`${at}.baseFaction`, entry.baseFaction, true);
          checkStringArray(`${at}.excludedBaseUnitIds`, entry.excludedBaseUnitIds);
        }
      }
    }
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
