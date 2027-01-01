/**
 * The prose-free public export of the unit data (task 25.20, design 25.00 §4). Pure: no file
 * access, no clock, nothing read from the environment, so the same input gives the same bytes
 * and Vitest can import it. The CLI (`scripts/export-public-data.ts`) reads and writes the files.
 *
 * What changes in a unit (everything else is copied as it is, key order kept):
 *  - `abilities[]`: an ability object becomes its bare name, or `{ name, phase }` when it has
 *    phases. A bare string stays. The phases are read from the text *before* it is dropped
 *    (`phasesOf`, the same reading Battle Mode uses), so grouping by phase is unchanged.
 *  - `availableOptions[].effect.abilities[]` become `{ name }` or `{ name, phase }`.
 *  - `detachmentBonuses[]` (unit and weapon) lose `description`, keep `phase`.
 *  - `invulnerableSaveCondition` is removed wherever it occurs.
 * Then every unit must pass the schema (`check`), the shared zero-prose checker
 * (`../publicDataShape.mjs`) and a write/read round trip. Any failure throws
 * `PublicExportError`: nothing is returned, so nothing can be half-written.
 */
import type {
  GamePhase,
  ModelGroup,
  PickEffect,
  Unit,
  WargearOption,
  Weapon,
} from '../../src/types/army';
import { GAME_PHASES, isGamePhase, readPhases } from '../../src/utils/rulePhases';
import { checkAbilityGroup, findProse } from '../publicDataShape.mjs';
import type { SchemaCheck } from './schema';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

/** An ability in the public data: its name and, when known, its group and the phases it is used in. */
export interface PublicAbility {
  name: string;
  phase?: GamePhase[];
  group?: string;
}
export interface PublicDetachmentBonus {
  validationKeys: string[];
  name: string;
  phase: GamePhase[];
}
export interface PublicWeapon extends Omit<Weapon, 'detachmentBonuses'> {
  detachmentBonuses?: PublicDetachmentBonus[];
}
export interface PublicPickEffect extends Omit<PickEffect, 'abilities'> {
  abilities?: PublicAbility[];
}
export interface PublicWargearOption extends Omit<WargearOption, 'effect'> {
  effect?: PublicPickEffect;
}
export interface PublicModelGroup extends Omit<ModelGroup, 'availableOptions'> {
  availableOptions: PublicWargearOption[];
}
/** A unit as the public data holds it: the private shape without ability or bonus text. */
export interface PublicUnit
  extends Omit<
    Unit,
    'abilities' | 'detachmentBonuses' | 'weapons' | 'modelGroups' | 'unitWargearOptions'
  > {
  abilities: (string | PublicAbility)[];
  detachmentBonuses?: PublicDetachmentBonus[];
  weapons: PublicWeapon[];
  modelGroups?: Record<string, PublicModelGroup>;
  unitWargearOptions?: PublicWargearOption[];
}

/** What the source holds: one entry per faction file, and the chapter overlays as parsed. */
export interface PublicExportInput {
  factions: { slug: string; units: unknown[] }[];
  overlays: unknown;
}
/** `path` is relative to the output folder: `factions-v3/<slug>.json` or `chapterOverlays.json`. */
export interface PublicExportFile {
  path: string;
  text: string;
}
export interface PublicExportReport {
  files: number;
  units: number;
  /** Ability objects collapsed to a bare name. */
  abilitiesPlain: number;
  /** Ability objects kept as `{ name, phase }`. */
  abilitiesPhased: number;
  /** `effect.abilities` entries (always objects). */
  pickAbilities: number;
  bonuses: number;
  conditionsStripped: number;
}

/** Most problems an error lists. */
export const MAX_PROBLEMS = 50;
const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const ABILITY_KEYS: readonly string[] = ['name', 'description', 'phase', 'group'];
const BONUS_KEYS: readonly string[] = ['validationKeys', 'name', 'description', 'phase'];

const cleanAbilityName = (name: string): string => name.trim().replace(/:\s*$/, '').trim();

export class PublicExportError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    const shown = problems.slice(0, MAX_PROBLEMS);
    super(`Public export failed (${problems.length} problem(s)):\n  ${shown.join('\n  ')}`);
    Object.setPrototypeOf(this, PublicExportError.prototype);
    this.name = 'PublicExportError';
    this.problems = shown;
  }
}

export const newReport = (): PublicExportReport => ({
  files: 0,
  units: 0,
  abilitiesPlain: 0,
  abilitiesPhased: 0,
  pickAbilities: 0,
  bonuses: 0,
  conditionsStripped: 0,
});

/** The exact bytes of every public file: what the parser writes (`JSON.stringify(x, null, 2)`). */
export const serializePublic = (value: unknown): string => JSON.stringify(value, null, 2) + '\n';

const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const jsonEqual = (a: unknown, b: unknown): boolean => {
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((item, i) => jsonEqual(item, b[i]));
  }
  if (isObject(a)) {
    if (!isObject(b)) return false;
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((key, i) => Object.keys(b)[i] === key && jsonEqual(a[key], b[key]))
    );
  }
  return Object.is(a, b);
};

/**
 * The phases an ability or bonus is used in, sorted in turn order, each once. An explicit,
 * non-empty `phase` wins (`'Any'` means no phase); otherwise the text is read, when there is
 * one. Same rule as `resolvePhases` in `src/utils/battleModeRules.ts`.
 */
const phasesOf = (entry: JsonObject, where: string, problems: string[]): GamePhase[] => {
  const { phase, description } = entry;
  if (phase !== undefined && !Array.isArray(phase)) {
    problems.push(`${where}: phase is not an array`);
    return [];
  }
  if (phase !== undefined && phase.length > 0) {
    if (phase.includes('Any')) return [];
    const named = phase.filter(isGamePhase);
    return GAME_PHASES.filter((known) => named.includes(known));
  }
  if (description === undefined) return [];
  if (typeof description !== 'string') {
    problems.push(`${where}: description is not a string`);
    return [];
  }
  return readPhases(description).phases;
};

const unknownKeys = (entry: JsonObject, allowed: readonly string[]): string[] =>
  Object.keys(entry).filter((key) => !allowed.includes(key));

const setOwn = (target: JsonObject, key: string, value: JsonValue): void => {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
};

/** Applies the transform to one unit, recording problems instead of throwing. */
const transformUnit = (
  unit: JsonObject,
  report: PublicExportReport,
  problems: string[]
): JsonObject => {
  const mapAbility = (entry: JsonValue, where: string, pick: boolean): JsonValue => {
    if (typeof entry === 'string' && !pick) return cleanAbilityName(entry);
    if (!isObject(entry)) {
      problems.push(`${where}: an ability must be ${pick ? 'an object' : 'a string or an object'}`);
      return entry;
    }
    for (const key of unknownKeys(entry, ABILITY_KEYS)) {
      problems.push(`${where}: unknown ability key '${key}'`);
    }
    if (typeof entry.name !== 'string') {
      problems.push(`${where}: an ability needs a string name`);
      return entry;
    }
    if (Object.hasOwn(entry, 'group') && entry.group !== undefined) {
      const problem = checkAbilityGroup(entry.group);
      if (problem !== null) {
        problems.push(`${where}: ${problem}`);
        return entry;
      }
    }
    const name = cleanAbilityName(entry.name);
    const group =
      Object.hasOwn(entry, 'group') && typeof entry.group === 'string'
        ? entry.group.trim()
        : undefined;
    const phase = phasesOf(entry, where, problems);
    if (pick) {
      report.pickAbilities += 1;
      const out: JsonObject = { name };
      if (group !== undefined) out.group = group;
      if (phase.length > 0) out.phase = phase;
      return out;
    }
    if (phase.length > 0) {
      report.abilitiesPhased += 1;
      return group !== undefined ? { name, group, phase } : { name, phase };
    }
    report.abilitiesPlain += 1;
    return group !== undefined ? { name, group } : name;
  };

  const mapAbilities = (list: JsonValue, where: string, pick: boolean): JsonValue => {
    if (!Array.isArray(list)) {
      problems.push(`${where}: abilities is not an array`);
      return list;
    }
    return list.map((entry, index) => mapAbility(entry, `${where}[${index}]`, pick));
  };

  const mapBonuses = (list: JsonValue, where: string): JsonValue => {
    if (!Array.isArray(list)) {
      problems.push(`${where}: detachmentBonuses is not an array`);
      return list;
    }
    return list.map((entry, index): JsonValue => {
      const at = `${where}[${index}]`;
      if (!isObject(entry)) {
        problems.push(`${at}: a detachment bonus must be an object`);
        return entry;
      }
      for (const key of unknownKeys(entry, BONUS_KEYS)) {
        problems.push(`${at}: unknown detachment bonus key '${key}'`);
      }
      report.bonuses += 1;
      const phase = phasesOf(entry, at, problems);
      const bonus: JsonObject = {};
      for (const [key, value] of Object.entries(entry)) {
        if (key === 'description') continue;
        setOwn(bonus, key, key === 'phase' ? phase : value);
      }
      if (!Object.hasOwn(bonus, 'phase')) setOwn(bonus, 'phase', phase);
      return bonus;
    });
  };

  const walk = (value: JsonValue, where: string, key: string | null, isUnit: boolean): JsonValue => {
    if (Array.isArray(value)) {
      return value.map((item, index) => walk(item, `${where}[${index}]`, key, false));
    }
    if (!isObject(value)) return value;
    const out: JsonObject = {};
    for (const [name, child] of Object.entries(value)) {
      const at = `${where}.${name}`;
      if (name === 'invulnerableSaveCondition') {
        report.conditionsStripped += 1;
      } else if (name === 'abilities' && isUnit) {
        setOwn(out, name, mapAbilities(child, at, false));
      } else if (name === 'abilities' && key === 'effect') {
        setOwn(out, name, mapAbilities(child, at, true));
      } else if (name === 'detachmentBonuses') {
        setOwn(out, name, mapBonuses(child, at));
      } else {
        setOwn(out, name, walk(child, at, name, false));
      }
    }
    return out;
  };

  const result = walk(unit, '$', null, true);
  return isObject(result) ? result : {};
};

/**
 * One unit as the public data holds it. Pure: does not change `unit`. Throws
 * `PublicExportError` for a unit it cannot read (an ability with an unknown key).
 */
export const toPublicUnit = (
  unit: Unit | PublicUnit | JsonObject,
  report: PublicExportReport
): PublicUnit => {
  const copy = JSON.parse(JSON.stringify(unit)) as JsonValue;
  if (!isObject(copy)) throw new PublicExportError(['a unit must be an object']);
  const problems: string[] = [];
  const result = transformUnit(copy, report, problems);
  if (problems.length > 0) throw new PublicExportError(problems);
  return result as unknown as PublicUnit;
};

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Builds every public file. The files are sorted by slug, then the overlays. Throws
 * `PublicExportError` listing every problem (at most `MAX_PROBLEMS`, as
 * "<slug> | <unit id>: <problem>") when any unit or the overlays do not build and validate.
 */
export const buildPublicExport = (
  input: PublicExportInput,
  check: SchemaCheck
): { files: PublicExportFile[]; report: PublicExportReport } => {
  const problems: string[] = [];
  const report = newReport();
  const files: PublicExportFile[] = [];
  const seenSlugs = new Set<string>();

  const factions = [...input.factions].sort((a, b) => byCodeUnit(a.slug, b.slug));
  for (const faction of factions) {
    const { slug } = faction;
    if (!SLUG.test(slug)) {
      problems.push(`${slug} | -: the file name is not a valid slug`);
      continue;
    }
    if (seenSlugs.has(slug)) problems.push(`${slug} | -: two faction files share this slug`);
    seenSlugs.add(slug);
    if (faction.units.length === 0) {
      problems.push(`${slug} | -: the faction file has no units`);
      continue;
    }

    const units: JsonObject[] = [];
    const ids = new Set<string>();
    faction.units.forEach((rawSource, index) => {
      if (!isObject(rawSource)) {
        problems.push(`${slug} | #${index}: a unit must be an object`);
        return;
      }
      const source = JSON.parse(JSON.stringify(rawSource)) as JsonObject;
      const id = typeof source.id === 'string' ? source.id : `#${index}`;
      const local: string[] = [];
      const unit = transformUnit(source, report, local) as unknown as JsonObject;
      report.units += 1;
      if (ids.has(id)) local.push('duplicate unit id');
      ids.add(id);
      for (const message of check(unit)) local.push(`schema: ${message}`);
      for (const message of local) problems.push(`${slug} | ${id}: ${message}`);
      units.push(unit);
    });

    for (const message of findProse('faction', units)) {
      const at = /^\$?\[(\d+)\]/.exec(message);
      const unit = at === null ? undefined : units[Number(at[1])];
      const id = unit !== undefined && typeof unit.id === 'string' ? unit.id : '-';
      problems.push(`${slug} | ${id}: prose: ${message}`);
    }

    const text = serializePublic(units);
    if (!jsonEqual(JSON.parse(text), units)) {
      problems.push(`${slug} | -: the file does not read back as written`);
    }
    files.push({ path: `factions-v3/${slug}.json`, text });
  }

  const overlays =
    input.overlays === undefined ? undefined : (JSON.parse(JSON.stringify(input.overlays)) as unknown);
  const overlayProblems = findProse('overlays', overlays);
  for (const message of overlayProblems) problems.push(`chapterOverlays | -: ${message}`);
  const overlayText = overlayProblems.length > 0 ? '' : serializePublic(overlays);
  if (overlayText !== '' && !jsonEqual(JSON.parse(overlayText), overlays)) {
    problems.push('chapterOverlays | -: the file does not read back as written');
  }
  files.push({ path: 'chapterOverlays.json', text: overlayText });

  if (problems.length > 0) throw new PublicExportError(problems);
  report.files = files.length;
  return { files, report };
};
