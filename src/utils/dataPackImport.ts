/**
 * Pure untrusted Data Pack JSON parser and non-mutating display-overlay helpers.
 * No I/O, no React, no `as` casts on untrusted data, and never throws.
 *
 * Enriched units and detachment metadata are for rendering only and must never be written into
 * army state, `localStorage`, or exported army JSON.
 */
import { isArmyEdition } from '../editions/registry';
import type {
  Ability,
  ArmyEdition,
  DetachmentBonus,
  DetachmentEnhancementMeta,
  DetachmentMeta,
  DetachmentRuleMeta,
  DetachmentStratagemMeta,
  ModelGroup,
  Unit,
  Weapon,
} from '../types/army';
import {
  DATAPACK_FORMAT,
  DATAPACK_SCHEMA_VERSION,
  type DataPack,
  type DataPackDetachmentText,
  type DataPackStratagemText,
  type DataPackSummary,
  type DataPackUnitText,
} from '../types/dataPack';

/** Hard character cap (and file-picker byte pre-check) for Data Pack JSON imports. */
export const MAX_DATAPACK_JSON_LENGTH = 20_000_000;

/** Max nesting depth accepted when scanning untrusted Data Pack JSON for unsafe keys. */
const MAX_SCAN_DEPTH = 16;

export type ParsedDataPackResult = { ok: true; pack: DataPack } | { ok: false; error: string };

type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

const STRATAGEM_TEXT_KEYS = [
  'when',
  'target',
  'effect',
  'secondaryEffect',
  'restrictions',
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Rejects prototype-polluting keys (`__proto__`, `constructor`, `prototype`). */
export const isSafeKey = (key: string): boolean =>
  key !== '__proto__' && key !== 'constructor' && key !== 'prototype';

const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

const clip = (text: string): string => (text.length > 40 ? `${text.slice(0, 40)}…` : text);

const hasNonBlankText = (value: string | undefined): value is string =>
  typeof value === 'string' && value.trim() !== '';

const normalizeName = (value: string): string => value.trim().toLowerCase();

const findUnsafeKey = (value: unknown, depth: number): string | null | 'too-deep' => {
  if (depth > MAX_SCAN_DEPTH) return 'too-deep';
  if (Array.isArray(value)) {
    for (const item of value) {
      const bad = findUnsafeKey(item, depth + 1);
      if (bad !== null) return bad;
    }
    return null;
  }
  if (!isRecord(value)) return null;
  for (const key of Object.keys(value)) {
    if (!isSafeKey(key)) return key;
    const bad = findUnsafeKey(value[key], depth + 1);
    if (bad !== null) return bad;
  }
  return null;
};

const parseStringRecord = (
  value: unknown,
  path: string
): ValidationResult<Record<string, string>> => {
  if (!isRecord(value)) {
    return { ok: false, error: `${path} must be an object mapping names to strings.` };
  }
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!isSafeKey(key)) {
      return { ok: false, error: `Forbidden key "${clip(key)}" in ${path}.` };
    }
    if (typeof entry !== 'string') {
      return { ok: false, error: `${path}["${clip(key)}"] must be a string.` };
    }
    out[key] = entry;
  }
  return { ok: true, value: out };
};

const parseStratagemText = (
  value: unknown,
  path: string
): ValidationResult<DataPackStratagemText> => {
  if (!isRecord(value)) {
    return { ok: false, error: `${path} must be an object.` };
  }
  const out: DataPackStratagemText = {};
  for (const field of STRATAGEM_TEXT_KEYS) {
    if (!hasOwn(value, field) || value[field] === undefined) continue;
    const fieldVal = value[field];
    if (typeof fieldVal !== 'string') {
      return { ok: false, error: `${path}.${field} must be a string.` };
    }
    out[field] = fieldVal;
  }
  return { ok: true, value: out };
};

const parseUnitText = (value: unknown, path: string): ValidationResult<DataPackUnitText> => {
  if (!isRecord(value)) {
    return { ok: false, error: `${path} must be an object.` };
  }
  const out: DataPackUnitText = {};
  if (hasOwn(value, 'abilities') && value.abilities !== undefined) {
    const abilities = parseStringRecord(value.abilities, `${path}.abilities`);
    if (!abilities.ok) return abilities;
    out.abilities = abilities.value;
  }
  if (hasOwn(value, 'detachmentBonuses') && value.detachmentBonuses !== undefined) {
    const bonuses = parseStringRecord(value.detachmentBonuses, `${path}.detachmentBonuses`);
    if (!bonuses.ok) return bonuses;
    out.detachmentBonuses = bonuses.value;
  }
  if (hasOwn(value, 'invulnerableSaveCondition') && value.invulnerableSaveCondition !== undefined) {
    if (typeof value.invulnerableSaveCondition !== 'string') {
      return { ok: false, error: `${path}.invulnerableSaveCondition must be a string.` };
    }
    out.invulnerableSaveCondition = value.invulnerableSaveCondition;
  }
  return { ok: true, value: out };
};

const parseDetachmentText = (
  value: unknown,
  path: string
): ValidationResult<DataPackDetachmentText> => {
  if (!isRecord(value)) {
    return { ok: false, error: `${path} must be an object.` };
  }
  const out: DataPackDetachmentText = {};
  if (hasOwn(value, 'rules') && value.rules !== undefined) {
    const rules = parseStringRecord(value.rules, `${path}.rules`);
    if (!rules.ok) return rules;
    out.rules = rules.value;
  }
  if (hasOwn(value, 'enhancements') && value.enhancements !== undefined) {
    const enhancements = parseStringRecord(value.enhancements, `${path}.enhancements`);
    if (!enhancements.ok) return enhancements;
    out.enhancements = enhancements.value;
  }
  if (hasOwn(value, 'stratagems') && value.stratagems !== undefined) {
    if (!isRecord(value.stratagems)) {
      return { ok: false, error: `${path}.stratagems must be an object.` };
    }
    const stratagems: Record<string, DataPackStratagemText> = {};
    for (const [key, entry] of Object.entries(value.stratagems)) {
      if (!isSafeKey(key)) {
        return { ok: false, error: `Forbidden key "${clip(key)}" in ${path}.stratagems.` };
      }
      const parsedEntry = parseStratagemText(entry, `${path}.stratagems["${clip(key)}"]`);
      if (!parsedEntry.ok) return parsedEntry;
      stratagems[key] = parsedEntry.value;
    }
    out.stratagems = stratagems;
  }
  return { ok: true, value: out };
};

/** Validates an already-parsed unknown value as a `DataPack`. Never throws. */
export const parseDataPackValue = (value: unknown): ParsedDataPackResult => {
  try {
    if (!isRecord(value)) {
      return { ok: false, error: 'Data Pack must be a JSON object.' };
    }
    const unsafe = findUnsafeKey(value, 0);
    if (unsafe === 'too-deep') {
      return { ok: false, error: 'Data Pack JSON is nested too deeply.' };
    }
    if (unsafe !== null) {
      return { ok: false, error: `Data Pack contains a forbidden key ("${clip(unsafe)}").` };
    }
    if (value.format !== DATAPACK_FORMAT) {
      return { ok: false, error: `Invalid Data Pack format; expected "${DATAPACK_FORMAT}".` };
    }
    if (
      typeof value.schemaVersion !== 'number' ||
      !Number.isInteger(value.schemaVersion) ||
      value.schemaVersion !== DATAPACK_SCHEMA_VERSION
    ) {
      return {
        ok: false,
        error: `Unsupported Data Pack schemaVersion; expected integer ${DATAPACK_SCHEMA_VERSION}.`,
      };
    }
    if (!isArmyEdition(value.edition)) {
      return { ok: false, error: 'Invalid Data Pack edition; expected "10th" or "11th".' };
    }

    const pack: DataPack = {
      format: DATAPACK_FORMAT,
      schemaVersion: DATAPACK_SCHEMA_VERSION,
      edition: value.edition,
    };

    if (hasOwn(value, 'label') && value.label !== undefined) {
      if (typeof value.label !== 'string') {
        return { ok: false, error: 'Data Pack label must be a string.' };
      }
      const trimmed = value.label.trim();
      if (trimmed !== '') pack.label = trimmed;
    }
    if (hasOwn(value, 'exportedAt') && value.exportedAt !== undefined) {
      if (typeof value.exportedAt !== 'string') {
        return { ok: false, error: 'Data Pack exportedAt must be a string.' };
      }
      const trimmed = value.exportedAt.trim();
      if (trimmed !== '') pack.exportedAt = trimmed;
    }
    if (hasOwn(value, 'units') && value.units !== undefined) {
      if (!isRecord(value.units)) {
        return { ok: false, error: 'Data Pack units must be an object.' };
      }
      const units: Record<string, DataPackUnitText> = {};
      for (const [unitKey, unitVal] of Object.entries(value.units)) {
        if (!isSafeKey(unitKey)) {
          return { ok: false, error: `Forbidden key "${clip(unitKey)}" in units.` };
        }
        const parsedUnit = parseUnitText(unitVal, `units["${clip(unitKey)}"]`);
        if (!parsedUnit.ok) return parsedUnit;
        units[unitKey] = parsedUnit.value;
      }
      pack.units = units;
    }
    if (hasOwn(value, 'detachments') && value.detachments !== undefined) {
      if (!isRecord(value.detachments)) {
        return { ok: false, error: 'Data Pack detachments must be an object.' };
      }
      const detachments: Record<string, DataPackDetachmentText> = {};
      for (const [detKey, detVal] of Object.entries(value.detachments)) {
        if (!isSafeKey(detKey)) {
          return { ok: false, error: `Forbidden key "${clip(detKey)}" in detachments.` };
        }
        const parsedDet = parseDetachmentText(detVal, `detachments["${clip(detKey)}"]`);
        if (!parsedDet.ok) return parsedDet;
        detachments[detKey] = parsedDet.value;
      }
      pack.detachments = detachments;
    }

    return { ok: true, pack };
  } catch {
    return { ok: false, error: 'Data Pack could not be validated.' };
  }
};

/** Parses and validates untrusted Data Pack JSON text. Enforces size cap before `JSON.parse`. */
export const parseDataPackJson = (raw: string): ParsedDataPackResult => {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Data Pack input must be text.' };
  }
  if (raw.length > MAX_DATAPACK_JSON_LENGTH) {
    return {
      ok: false,
      error: `Data Pack exceeds the ${MAX_DATAPACK_JSON_LENGTH.toLocaleString('en-US')}-character limit.`,
    };
  }
  if (raw.trim() === '') {
    return { ok: false, error: 'Data Pack JSON is empty.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'Data Pack file is not valid JSON.' };
  }
  return parseDataPackValue(parsed);
};

/** Builds a compact install summary for Profile display. */
export const summarizeDataPack = (edition: ArmyEdition, pack: DataPack | null): DataPackSummary => {
  if (pack === null) {
    return { edition, installed: false, unitCount: 0, detachmentCount: 0 };
  }
  return {
    edition,
    installed: true,
    ...(pack.label !== undefined ? { label: pack.label } : {}),
    ...(pack.exportedAt !== undefined ? { exportedAt: pack.exportedAt } : {}),
    unitCount: Object.keys(pack.units ?? {}).length,
    detachmentCount: Object.keys(pack.detachments ?? {}).length,
  };
};

const lookupOwn = <T>(
  record: Record<string, T> | undefined,
  key: string | undefined
): T | undefined => {
  if (!record || key === undefined || !isSafeKey(key)) return undefined;
  return hasOwn(record, key) ? record[key] : undefined;
};

const lookupByIdOrName = <T>(
  record: Record<string, T> | undefined,
  id: string,
  name: string
): T | undefined => {
  if (!record) return undefined;
  const byId = lookupOwn(record, id);
  if (byId !== undefined) return byId;
  const byName = lookupOwn(record, name);
  if (byName !== undefined) return byName;
  const target = normalizeName(name);
  if (target === '') return undefined;
  for (const key of Object.keys(record)) {
    if (isSafeKey(key) && hasOwn(record, key) && normalizeName(key) === target) {
      return record[key];
    }
  }
  return undefined;
};

const enrichBonuses = (
  bonuses: DetachmentBonus[] | undefined,
  bonusText: Record<string, string> | undefined
): { bonuses: DetachmentBonus[] | undefined; changed: boolean } => {
  if (!bonuses || bonuses.length === 0 || !bonusText) return { bonuses, changed: false };
  let changed = false;
  const next = bonuses.map((bonus) => {
    if (hasNonBlankText(bonus.description)) return bonus;
    const text = lookupOwn(bonusText, bonus.name);
    if (!hasNonBlankText(text)) return bonus;
    changed = true;
    return { ...bonus, description: text };
  });
  return changed ? { bonuses: next, changed: true } : { bonuses, changed: false };
};

const hasInvulnerableSaveValue = (value: unknown): boolean =>
  value !== undefined && value !== null && value !== '' && value !== '-' && value !== '—';

/**
 * Pure, non-mutating enrichment of one display `Unit` with optional Data Pack prose.
 * Skips `missingDatasheet` stubs and never overwrites non-empty existing text.
 */
export const applyDataPackToUnit = (unit: Unit, pack: DataPack | null | undefined): Unit => {
  if (!pack || unit.missingDatasheet === true || !pack.units) return unit;
  const primaryId = unit.datasheetId ?? unit.id;
  const unitText =
    lookupOwn(pack.units, primaryId) ??
    (unit.roster ? lookupOwn(pack.units, `${unit.roster}:${primaryId}`) : undefined);
  if (!unitText) return unit;

  let changed = false;
  let nextAbilities: (string | Ability)[] = unit.abilities;
  if (unitText.abilities && unit.abilities.length > 0) {
    let abilitiesChanged = false;
    const mapped = unit.abilities.map((entry): string | Ability => {
      if (typeof entry === 'string') {
        const text = lookupOwn(unitText.abilities, entry);
        if (!hasNonBlankText(text)) return entry;
        abilitiesChanged = true;
        return { name: entry, description: text };
      }
      if (hasNonBlankText(entry.description)) return entry;
      const text = lookupOwn(unitText.abilities, entry.name);
      if (!hasNonBlankText(text)) return entry;
      abilitiesChanged = true;
      return { ...entry, description: text };
    });
    if (abilitiesChanged) {
      nextAbilities = mapped;
      changed = true;
    }
  }

  const unitBonuses = enrichBonuses(unit.detachmentBonuses, unitText.detachmentBonuses);
  if (unitBonuses.changed) changed = true;

  let nextWeapons: Weapon[] = unit.weapons;
  if (unitText.detachmentBonuses && unit.weapons.length > 0) {
    let weaponsChanged = false;
    const mappedWeapons = unit.weapons.map((weapon): Weapon => {
      const wb = enrichBonuses(weapon.detachmentBonuses, unitText.detachmentBonuses);
      if (!wb.changed) return weapon;
      weaponsChanged = true;
      return { ...weapon, detachmentBonuses: wb.bonuses };
    });
    if (weaponsChanged) {
      nextWeapons = mappedWeapons;
      changed = true;
    }
  }

  let nextStats = unit.stats;
  let nextModelGroups = unit.modelGroups;
  const invCond = unitText.invulnerableSaveCondition;
  if (hasNonBlankText(invCond)) {
    if (!hasNonBlankText(unit.stats.invulnerableSaveCondition)) {
      nextStats = { ...unit.stats, invulnerableSaveCondition: invCond };
      changed = true;
    }
    if (unit.modelGroups) {
      let groupsChanged = false;
      const mappedGroups: Record<string, ModelGroup> = {};
      for (const [groupId, group] of Object.entries(unit.modelGroups)) {
        if (
          hasInvulnerableSaveValue(group.stats.invulnerableSave) &&
          !hasNonBlankText(group.stats.invulnerableSaveCondition)
        ) {
          groupsChanged = true;
          mappedGroups[groupId] = {
            ...group,
            stats: { ...group.stats, invulnerableSaveCondition: invCond },
          };
        } else {
          mappedGroups[groupId] = group;
        }
      }
      if (groupsChanged) {
        nextModelGroups = mappedGroups;
        changed = true;
      }
    }
  }

  if (!changed) return unit;
  return {
    ...unit,
    abilities: nextAbilities,
    ...(unitBonuses.bonuses === undefined ? {} : { detachmentBonuses: unitBonuses.bonuses }),
    weapons: nextWeapons,
    stats: nextStats,
    ...(nextModelGroups === undefined ? {} : { modelGroups: nextModelGroups }),
  };
};

/**
 * Pure, non-mutating enrichment of one `DetachmentMeta` with optional Data Pack prose.
 * Matches by `meta.id` or normalized `meta.name`, and never overwrites non-empty existing text.
 */
export const applyDataPackToDetachmentMeta = (
  meta: DetachmentMeta,
  pack: DataPack | null | undefined
): DetachmentMeta => {
  if (!pack || !pack.detachments) return meta;
  const detText = lookupByIdOrName(pack.detachments, meta.id, meta.name);
  if (!detText) return meta;

  let changed = false;

  let nextRules: readonly DetachmentRuleMeta[] | undefined = meta.rules;
  if (meta.rules && detText.rules) {
    let rulesChanged = false;
    const mapped = meta.rules.map((rule): DetachmentRuleMeta => {
      if (hasNonBlankText(rule.description)) return rule;
      const text = lookupByIdOrName(detText.rules, rule.id, rule.name);
      if (!hasNonBlankText(text)) return rule;
      rulesChanged = true;
      return { ...rule, description: text };
    });
    if (rulesChanged) {
      nextRules = mapped;
      changed = true;
    }
  }

  let nextEnhancements: readonly DetachmentEnhancementMeta[] = meta.enhancements;
  if (detText.enhancements && meta.enhancements.length > 0) {
    let enhChanged = false;
    const mapped = meta.enhancements.map((enh): DetachmentEnhancementMeta => {
      if (hasNonBlankText(enh.description)) return enh;
      const text = lookupByIdOrName(detText.enhancements, enh.id, enh.name);
      if (!hasNonBlankText(text)) return enh;
      enhChanged = true;
      return { ...enh, description: text };
    });
    if (enhChanged) {
      nextEnhancements = mapped;
      changed = true;
    }
  }

  let nextStratagems: readonly DetachmentStratagemMeta[] | undefined = meta.stratagems;
  if (meta.stratagems && detText.stratagems) {
    let stratChanged = false;
    const mapped = meta.stratagems.map((strat): DetachmentStratagemMeta => {
      const stratText = lookupByIdOrName(detText.stratagems, strat.id, strat.name);
      if (!stratText) return strat;
      let entryChanged = false;
      const updated: DetachmentStratagemMeta = { ...strat };
      for (const field of STRATAGEM_TEXT_KEYS) {
        const text = stratText[field];
        if (!hasNonBlankText(updated[field]) && hasNonBlankText(text)) {
          updated[field] = text;
          entryChanged = true;
        }
      }
      if (!entryChanged) return strat;
      stratChanged = true;
      return updated;
    });
    if (stratChanged) {
      nextStratagems = mapped;
      changed = true;
    }
  }

  if (!changed) return meta;
  return {
    ...meta,
    ...(nextRules === undefined ? {} : { rules: nextRules }),
    enhancements: nextEnhancements,
    ...(nextStratagems === undefined ? {} : { stratagems: nextStratagems }),
  };
};
