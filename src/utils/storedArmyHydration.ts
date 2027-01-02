import type {
  Army,
  ArmyEdition,
  DetachmentMeta,
  StoredEnhancement,
  Unit,
  UnitEnhancement,
  UnitRole,
} from '../types/army';
import type { StoredArmy, StoredUnit } from '../types/storedArmy';
import { ensureUniqueUnitIds } from './armyUnitIds';
import { repriceArmyUnits } from './armyPricing';
import { CATEGORIES } from './armyDefinitions';
import type { UnitCategory } from './armyDefinitions';
import { findDetachmentMeta } from './battleSize';
import { formatRosterName, loadRoster, rosterKey } from './rosterLoader';
import type { RosterRef } from './rosterLoader';
import {
  KNOWN_ARMY_FIELDS,
  isValidQuantity,
  sanitizeArmyNote,
  sanitizeEnhancement,
  sanitizeUnitWargear,
  sanitizeWargear,
} from './storedArmyShape';
import { getArmyDetachments, getDetachmentMetaList, getStoredRosterName } from './subFactions';
import { normalizeStoredUnit } from './unitNormalize';
import { compositionsMatch } from './unitUtils';

/**
 * Stored (reference) armies <-> in-memory armies (task 6.19, design sections 1 and 2).
 * All pure apart from `hydrateArmy(ies)`, which awaits the roster loader it is given.
 * Used by storage (6.19d) and import (6.19e).
 *
 * A stored unit holds the army's own choices; hydration looks the datasheet up in current data
 * and puts the choices back on it. Prices always come from current data, never from storage.
 * A stored unit with no `roster` is from the army's own (`withRoster`); in memory every unit
 * names its roster. A roster name is only meaningful with the army's edition (`rosterKey`).
 */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// ---------------------------------------------------------------------------
// Dehydration: in-memory -> stored
// ---------------------------------------------------------------------------

/** A composition keeping only finite, non-negative counts; undefined when `value` is not a record. */
const toCounts = (value: unknown): Record<string, number> | undefined => {
  if (!isRecord(value)) return undefined;
  const counts: Record<string, number> = {};
  for (const [groupId, count] of Object.entries(value)) {
    if (typeof count === 'number' && Number.isFinite(count) && count >= 0) counts[groupId] = count;
  }
  return counts;
};

/** Strips derived fields from an in-memory enhancement so only `{ detachment, id, name }` is stored. */
const toStoredEnhancement = (value: unknown): StoredEnhancement | undefined => {
  if (!isRecord(value)) return undefined;
  return sanitizeEnhancement({
    detachment: value.detachment,
    id: value.id,
    name: value.name,
  }).enhancement;
};

/** Optional army-level detachment context used when hydrating stored 11th enhancements. */
export interface EnhancementHydrationContext {
  readonly detachments: readonly string[];
  readonly metaList: readonly DetachmentMeta[];
}

const resolveStoredEnhancement = (
  stored: StoredEnhancement | undefined,
  context: EnhancementHydrationContext | undefined
): UnitEnhancement | undefined => {
  if (stored === undefined || context === undefined) return undefined;
  const detLower = stored.detachment.toLowerCase();
  const isSelected = context.detachments.some((name) => name.toLowerCase() === detLower);
  if (!isSelected) return undefined;
  const meta = findDetachmentMeta(stored.detachment, context.metaList);
  if (meta === undefined) return undefined;
  const enh = meta.enhancements.find((item) => item.id === stored.id);
  if (enh === undefined) return undefined;
  const points =
    typeof enh.points === 'number' && Number.isFinite(enh.points) && enh.points > 0
      ? enh.points
      : 0;
  return {
    detachment: meta.name,
    id: enh.id,
    name: enh.name,
    points,
    ...(enh.upgrade === true ? { upgrade: true } : {}),
    ...(Array.isArray(enh.grantsLeader) && enh.grantsLeader.length > 0
      ? { grantsLeader: [...enh.grantsLeader] }
      : {}),
  };
};

const buildStoredUnit = (
  unit: Unit,
  datasheetId: string,
  roster: string | undefined
): StoredUnit => {
  const stored: StoredUnit = {
    instanceId: unit.id,
    datasheetId,
    ...(roster === undefined ? {} : { roster }),
    name: unit.name,
  };
  const composition: Record<string, number> | undefined = toCounts(unit.composition);
  if (composition !== undefined) stored.composition = composition;
  const options: string[] = Array.isArray(unit.selectedOptions)
    ? unit.selectedOptions.filter((id: unknown): id is string => typeof id === 'string')
    : [];
  if (options.length > 0) stored.selectedOptions = options;
  // Same rule as `sanitizeStoredUnit`: wargear it would drop is not stored (task 6.9b).
  const wargear = sanitizeWargear(unit.wargear).wargear;
  if (wargear !== undefined) stored.wargear = wargear;
  const unitWargear = sanitizeUnitWargear(unit.unitWargear).wargear;
  if (unitWargear !== undefined) stored.unitWargear = unitWargear;
  // Same rule as `sanitizeStoredUnit`: a quantity it would drop is not stored (it reads as 1).
  if (isValidQuantity(unit.quantity) && unit.quantity !== 1) stored.quantity = unit.quantity;
  if (unit.isWarlord === true) stored.isWarlord = true;
  const enhancement = toStoredEnhancement(unit.enhancement);
  if (enhancement !== undefined) stored.enhancement = enhancement;
  if (typeof unit.attachedToUnitId === 'string' && unit.attachedToUnitId.trim() !== '') {
    stored.attachedToUnitId = unit.attachedToUnitId;
  }
  return stored;
};

const nonBlank = (value: unknown): value is string => typeof value === 'string' && value !== '';

/**
 * Written for a unit with no `datasheetId`. Every army unit has one (`createArmyUnit`, hydration
 * and stubs set it, copies keep it); the field is optional on `Unit` only for catalogue
 * datasheets. No datasheet has this id, so such a unit would be re-found by its name or kept as a
 * stub rather than dropped as malformed.
 */
const UNKNOWN_DATASHEET_ID = 'unknown';

/**
 * The stored form of one army unit: `id` becomes `instanceId`; `datasheetId` and `roster` come
 * from the unit (a unit with no `roster` is taken to be from its `faction`). `roster` is left out
 * when it equals `armyRoster`, the army's own (`toStoredArmy` passes it; without it the roster is
 * always written). `composition` is kept as it is, `selectedOptions` only when not empty,
 * `wargear` as `sanitizeWargear` reads it (task 6.9b), `quantity` only when it is not 1 and
 * `isWarlord` only when true. Nothing derived is stored: no price and no datasheet content. A
 * `missingDatasheet` stand-in gives back the record it was made from.
 */
export const toStoredUnit = (unit: Unit, armyRoster?: string): StoredUnit => {
  const roster: string =
    typeof unit.roster === 'string'
      ? unit.roster
      : typeof unit.faction === 'string'
        ? unit.faction
        : '';
  return buildStoredUnit(
    unit,
    nonBlank(unit.datasheetId) ? unit.datasheetId : UNKNOWN_DATASHEET_ID,
    roster === armyRoster ? undefined : roster
  );
};

/** The stored form of an army (see `toStoredUnit`). Unknown army fields are kept. */
export const toStoredArmy = (army: Army): StoredArmy => {
  // Unknown army fields survive (persistence rule), exactly as `sanitizeStoredArmy` keeps them.
  const extra: Record<string, unknown> = { ...army };
  KNOWN_ARMY_FIELDS.forEach((field: string) => {
    delete extra[field];
  });
  const armyRoster: string = getStoredRosterName(army.faction, army.subFaction, army.edition);
  const toStored = (unit: Unit): StoredUnit => toStoredUnit(unit, armyRoster);
  const stored: StoredArmy = {
    ...extra,
    id: army.id,
    armyName: army.armyName,
    edition: army.edition,
    faction: army.faction,
    detachment: army.detachment,
    points: army.points,
    characters: army.characters.map(toStored),
    battleline: army.battleline.map(toStored),
    dedicatedTransports: army.dedicatedTransports.map(toStored),
    otherDatasheets: army.otherDatasheets.map(toStored),
    alliedUnits: army.alliedUnits.map(toStored),
  };
  if (army.subFaction !== undefined) stored.subFaction = army.subFaction;
  if (army.edition === '11th') {
    if (Array.isArray(army.detachments) && army.detachments.length > 0) {
      stored.detachments = [...army.detachments];
    }
    if (army.battleSize !== undefined) stored.battleSize = army.battleSize;
  }
  const { note } = sanitizeArmyNote(army.note);
  if (note !== undefined) stored.note = note;
  return stored;
};

// ---------------------------------------------------------------------------
// Hydration: stored -> in-memory
// ---------------------------------------------------------------------------

/** A stored unit with its roster filled in. */
export type RosteredUnit = StoredUnit & { roster: string };

/**
 * The one place that decides what a missing `roster` means: the army's own roster, from the
 * edition, faction and sub-faction the stored army has (so after the sanitizer or import dropped
 * or resolved one). Every reader of a stored unit's roster goes through this.
 */
export const withRoster = (
  unit: StoredUnit,
  army: Pick<StoredArmy, 'faction' | 'subFaction' | 'edition'>
): RosteredUnit => ({
  ...unit,
  roster: unit.roster ?? getStoredRosterName(army.faction, army.subFaction, army.edition),
});

/** One roster's units, looked up by datasheet id and by name (for the re-link). */
export interface RosterIndex {
  byId: ReadonlyMap<string, Unit>;
  byName: ReadonlyMap<string, readonly Unit[]>;
}

/** Indexes a roster's units. If an id repeats, the first unit wins (rosters have none). */
export const buildRosterIndex = (units: readonly Unit[]): RosterIndex => {
  const byId = new Map<string, Unit>();
  const byName = new Map<string, Unit[]>();
  units.forEach((unit: Unit) => {
    if (!byId.has(unit.id)) byId.set(unit.id, unit);
    byName.set(unit.name, [...(byName.get(unit.name) ?? []), unit]);
  });
  return { byId, byName };
};

/** What happened to one stored unit: found by id, re-linked by name, or turned into a stub. */
export type HydrationStatus =
  | 'found'
  | 'relinked'
  /** The roster loaded, but no datasheet matched the id or (uniquely) the name. */
  | 'missing'
  /** The roster could not be loaded (a transient error, not a missing datasheet). */
  | 'rosterFailed';

export interface HydratedUnit {
  unit: Unit;
  status: HydrationStatus;
  /** Set when normalization clamped one or more saved model-group counts down. */
  shrunk?: { fromModels: number; toModels: number };
}

const CATEGORY_ROLES: Record<UnitCategory, UnitRole> = {
  characters: 'HQ',
  battleline: 'TROOPS',
  dedicatedTransports: 'DEDICATED_TRANSPORT',
  otherDatasheets: 'ELITES',
  alliedUnits: 'ELITES',
};

/**
 * The stand-in for a stored unit whose datasheet is not available (design 2c): zeroed stats,
 * no options, weapons or abilities, 0 points, and the stored choices kept exactly so that
 * `toStoredUnit` gives the stored record back.
 */
const buildStub = (stored: RosteredUnit, category: UnitCategory): Unit => {
  const stub: Unit = {
    id: stored.instanceId,
    name: stored.name,
    faction: stored.roster,
    role: CATEGORY_ROLES[category],
    basePoints: 0,
    stats: {
      movement: 0,
      toughness: 0,
      save: 0,
      wounds: 0,
      leadership: 0,
      objectiveControl: 0,
    },
    options: [],
    weapons: [],
    abilities: [],
    selectedOptions: [...(stored.selectedOptions ?? [])],
    totalPoints: 0,
    datasheetId: stored.datasheetId,
    roster: stored.roster,
    missingDatasheet: true,
  };
  if (stored.composition !== undefined) stub.composition = { ...stored.composition };
  if (stored.wargear !== undefined) stub.wargear = structuredClone(stored.wargear);
  if (stored.unitWargear !== undefined) stub.unitWargear = { ...stored.unitWargear };
  if (stored.quantity !== undefined) stub.quantity = stored.quantity;
  if (stored.isWarlord === true) stub.isWarlord = true;
  if (stored.enhancement !== undefined) {
    stub.enhancement = { ...stored.enhancement, points: 0 };
  }
  if (stored.attachedToUnitId !== undefined) stub.attachedToUnitId = stored.attachedToUnitId;
  return stub;
};

/** The datasheet for a stored unit: by id, else by name when exactly one unit has it. */
const findDatasheet = (
  stored: StoredUnit,
  index: RosterIndex
): { sheet: Unit; relinked: boolean } | null => {
  const byId: Unit | undefined = index.byId.get(stored.datasheetId);
  if (byId !== undefined) return { sheet: byId, relinked: false };
  const sameName: readonly Unit[] = index.byName.get(stored.name) ?? [];
  return sameName.length === 1 ? { sheet: sameName[0], relinked: true } : null;
};

/** Whether any model group present in `modelGroups` had its count clamped down by normalization. */
const findCompositionShrink = (
  before: Record<string, number> | undefined,
  after: Record<string, number> | undefined,
  modelGroups: Unit['modelGroups']
): { fromModels: number; toModels: number } | undefined => {
  if (before === undefined || after === undefined || modelGroups === undefined) return undefined;
  let clampedDown = false;
  for (const groupId of Object.keys(modelGroups)) {
    const raw = Object.prototype.hasOwnProperty.call(before, groupId) ? before[groupId] : undefined;
    const kept = Object.prototype.hasOwnProperty.call(after, groupId) ? after[groupId] : undefined;
    if (
      typeof raw === 'number' &&
      Number.isFinite(raw) &&
      typeof kept === 'number' &&
      Number.isFinite(kept) &&
      kept < Math.floor(raw)
    ) {
      clampedDown = true;
      break;
    }
  }
  if (!clampedDown) return undefined;
  return { fromModels: totalModels(before), toModels: totalModels(after) };
};

/** The current datasheet with the stored instance state on it, then repaired by `normalizeStoredUnit`. */
const applyStoredState = (
  stored: RosteredUnit,
  sheet: Unit,
  enhancementContext?: EnhancementHydrationContext
): { unit: Unit; shrunk?: { fromModels: number; toModels: number } } => {
  // Share the cached datasheet's nested objects (no deep copy), but never inherit instance state.
  const unit: Unit = { ...sheet };
  delete unit.composition;
  delete unit.selectedOptions;
  delete unit.wargear;
  delete unit.unitWargear;
  delete unit.totalPoints;
  delete unit.quantity;
  delete unit.isWarlord;
  delete unit.missingDatasheet;
  delete unit.enhancement;
  delete unit.attachedToUnitId;
  unit.id = stored.instanceId;
  unit.datasheetId = sheet.id;
  unit.roster = stored.roster;
  if (stored.composition !== undefined) unit.composition = { ...stored.composition };
  // None stored means none selected, as on a newly added unit. An option the datasheet no longer
  // has resets to its default: it is dropped.
  const knownOptions = new Set<string>(
    (Array.isArray(sheet.options) ? sheet.options : []).map((o) => o.id)
  );
  unit.selectedOptions = (stored.selectedOptions ?? []).filter((id: string) =>
    knownOptions.has(id)
  );
  if (stored.wargear !== undefined) {
    // A pick for a model group or option the datasheet no longer has goes back to the default
    // (or to unpicked); counts above the current limits are kept and warned about, not clamped.
    const kept: Record<string, Record<string, number>> = {};
    Object.entries(stored.wargear).forEach(([groupId, counts]) => {
      const group = Object.prototype.hasOwnProperty.call(sheet.modelGroups ?? {}, groupId)
        ? sheet.modelGroups?.[groupId]
        : undefined;
      if (group === undefined || !Array.isArray(group.availableOptions)) return;
      const known = new Set<string>(group.availableOptions.map((o) => o.id));
      const present: Record<string, number> = {};
      Object.entries(counts).forEach(([optionId, count]) => {
        if (known.has(optionId)) present[optionId] = count;
      });
      if (Object.keys(present).length > 0) kept[groupId] = present;
    });
    if (Object.keys(kept).length > 0) unit.wargear = kept;
  }
  if (stored.unitWargear !== undefined) {
    const knownUnit = new Set<string>(
      (Array.isArray(sheet.unitWargearOptions) ? sheet.unitWargearOptions : []).map((o) => o.id)
    );
    const keptUnit: Record<string, number> = {};
    Object.entries(stored.unitWargear).forEach(([optionId, count]) => {
      if (knownUnit.has(optionId)) keptUnit[optionId] = count;
    });
    if (Object.keys(keptUnit).length > 0) unit.unitWargear = keptUnit;
  }
  const beforeComposition = unit.composition;
  unit.quantity = stored.quantity ?? 1;
  if (stored.isWarlord === true) unit.isWarlord = true;
  const resolvedEnhancement = resolveStoredEnhancement(stored.enhancement, enhancementContext);
  if (resolvedEnhancement !== undefined) unit.enhancement = resolvedEnhancement;
  if (stored.attachedToUnitId !== undefined) unit.attachedToUnitId = stored.attachedToUnitId;
  const normalized = normalizeStoredUnit(unit);
  const shrunk = findCompositionShrink(
    beforeComposition,
    normalized.composition,
    sheet.modelGroups
  );
  return shrunk === undefined ? { unit: normalized } : { unit: normalized, shrunk };
};

/**
 * One stored unit as a full in-memory unit. `index` is the unit's roster, or null when that roster
 * failed to load. Found by `datasheetId`; if absent, re-linked by exact name when the name
 * matches one unit in the roster (the new `datasheetId` is used); otherwise a stub
 * (`missingDatasheet`, 0 points) keeps the stored choices. Prices come from current data.
 */
export const hydrateUnit = (
  stored: RosteredUnit,
  index: RosterIndex | null,
  category: UnitCategory,
  enhancementContext?: EnhancementHydrationContext
): HydratedUnit => {
  if (index === null) return { unit: buildStub(stored, category), status: 'rosterFailed' };
  const found = findDatasheet(stored, index);
  if (found === null) return { unit: buildStub(stored, category), status: 'missing' };
  const applied = applyStoredState(stored, found.sheet, enhancementContext);
  return {
    unit: applied.unit,
    status: found.relinked ? 'relinked' : 'found',
    ...(applied.shrunk === undefined ? {} : { shrunk: applied.shrunk }),
  };
};

/** A unit that was re-linked or could not be found, for notices. */
export interface UnitReport {
  armyId: string;
  armyName: string;
  unitName: string;
  roster: string;
  /** The id that was stored. */
  datasheetId: string;
}

/** Rosters by `rosterKey`; one that failed to load is `null` (an absent one counts as failed). */
export type RosterIndexes = ReadonlyMap<string, RosterIndex | null>;

/** A saved unit whose model counts were clamped down during hydration. */
export interface CompositionShrink {
  armyId: string;
  armyName: string;
  unitName: string;
  fromModels: number;
  toModels: number;
}

/** Human-readable load notice for units whose saved composition was clamped down. */
export const describeCompositionShrinks = (
  shrinks: readonly CompositionShrink[]
): string | null => {
  if (shrinks.length === 0) return null;
  const byArmy = new Map<string, CompositionShrink[]>();
  shrinks.forEach((shrink) => {
    const list = byArmy.get(shrink.armyId) ?? [];
    list.push(shrink);
    byArmy.set(shrink.armyId, list);
  });
  const parts: string[] = [];
  byArmy.forEach((list) => {
    const details = list.map((s) =>
      s.fromModels !== s.toModels
        ? `${s.unitName} (${s.fromModels} to ${s.toModels} models)`
        : `${s.unitName} (model counts adjusted)`
    );
    parts.push(`In "${list[0].armyName}": ${details.join(', ')}.`);
  });
  return `Some units had model counts lowered to fit the current datasheet limits. ${parts.join(' ')}`;
};

export interface HydratedArmy {
  army: Army;
  /** Units whose roster loaded but whose datasheet was not found (stubs). */
  missing: UnitReport[];
  /** Units found again by name after their id was not found. */
  relinked: UnitReport[];
  /** Units whose saved model counts were clamped down during hydration. */
  shrunk: CompositionShrink[];
}

/** Synchronous core of `hydrateArmy`: every roster the army uses must already be in `indexes`. */
export const hydrateArmyWithRosters = (
  stored: StoredArmy,
  indexes: RosterIndexes
): HydratedArmy => {
  const missing: UnitReport[] = [];
  const relinked: UnitReport[] = [];
  const shrunk: CompositionShrink[] = [];
  const enhancementContext: EnhancementHydrationContext = {
    detachments: getArmyDetachments(stored),
    metaList: getDetachmentMetaList(stored.faction, stored.subFaction, stored.edition),
  };
  const hydrateCategory = (category: UnitCategory): Unit[] =>
    stored[category].map((entry: StoredUnit): Unit => {
      const unit: RosteredUnit = withRoster(entry, stored);
      const result: HydratedUnit = hydrateUnit(
        unit,
        indexes.get(rosterKey(stored.edition, unit.roster)) ?? null,
        category,
        enhancementContext
      );
      const report: UnitReport = {
        armyId: stored.id,
        armyName: stored.armyName,
        unitName: unit.name,
        roster: unit.roster,
        datasheetId: unit.datasheetId,
      };
      if (result.status === 'missing') missing.push(report);
      if (result.status === 'relinked') relinked.push(report);
      if (result.shrunk !== undefined) {
        shrunk.push({
          armyId: stored.id,
          armyName: stored.armyName,
          unitName: unit.name,
          fromModels: result.shrunk.fromModels,
          toModels: result.shrunk.toModels,
        });
      }
      return result.unit;
    });
  const extra: Record<string, unknown> = { ...stored };
  KNOWN_ARMY_FIELDS.forEach((field: string) => {
    delete extra[field];
  });
  const army: Army = {
    ...extra,
    id: stored.id,
    armyName: stored.armyName,
    edition: stored.edition,
    faction: stored.faction,
    detachment: stored.detachment,
    points: stored.points,
    characters: hydrateCategory('characters'),
    battleline: hydrateCategory('battleline'),
    dedicatedTransports: hydrateCategory('dedicatedTransports'),
    otherDatasheets: hydrateCategory('otherDatasheets'),
    alliedUnits: hydrateCategory('alliedUnits'),
  };
  if (stored.subFaction !== undefined) army.subFaction = stored.subFaction;
  if (stored.detachments !== undefined) army.detachments = [...stored.detachments];
  if (stored.battleSize !== undefined) army.battleSize = stored.battleSize;
  if (stored.note !== undefined) army.note = stored.note;
  // Stored instance ids are unique; this repairs a hand-edited duplicate (silent, like load).
  const uniqueArmy = ensureUniqueUnitIds(army);
  return {
    army: repriceArmyUnits(clearDanglingAttachments(uniqueArmy)),
    missing,
    relinked,
    shrunk,
  };
};

/**
 * Clears dangling `attachedToUnitId` references on non-stub units only. Stubs keep their exact
 * saved record so a transient roster load failure never loses user data.
 */
const clearDanglingAttachments = (army: Army): Army => {
  const presentIds = new Set<string>();
  for (const category of CATEGORIES) {
    for (const unit of army[category]) presentIds.add(unit.id);
  }
  let nextArmy: Army | null = null;
  for (const category of CATEGORIES) {
    const list = army[category];
    let nextList: Unit[] | null = null;
    for (let i = 0; i < list.length; i += 1) {
      const unit = list[i];
      if (
        unit.missingDatasheet === true ||
        unit.attachedToUnitId === undefined ||
        presentIds.has(unit.attachedToUnitId)
      ) {
        continue;
      }
      const cleaned: Unit = { ...unit };
      delete cleaned.attachedToUnitId;
      if (nextList === null) nextList = list.slice();
      nextList[i] = cleaned;
    }
    if (nextList !== null) {
      if (nextArmy === null) nextArmy = { ...army };
      nextArmy[category] = nextList;
    }
  }
  return nextArmy ?? army;
};

export interface HydrationResult {
  armies: Army[];
  /** Rosters that failed to load (transient: "couldn't load", not "missing"). Their units are stubs. */
  failedRosters: RosterRef[];
  /** Units whose roster loaded but whose datasheet was not found. */
  missing: UnitReport[];
  /** Units re-linked by name. */
  relinked: UnitReport[];
  /** Units whose saved model counts were clamped down during hydration. */
  shrunk: CompositionShrink[];
}

export type RosterLoad = (roster: string, edition: ArmyEdition) => Promise<Unit[]>;

/** The distinct edition rosters the stored units name, in first-use order. */
const collectRosters = (armies: readonly StoredArmy[]): RosterRef[] => {
  const rosters = new Map<string, RosterRef>();
  armies.forEach((army: StoredArmy) =>
    CATEGORIES.forEach((category: UnitCategory) =>
      army[category].forEach((unit: StoredUnit) => {
        const { roster } = withRoster(unit, army);
        rosters.set(rosterKey(army.edition, roster), { edition: army.edition, roster });
      })
    )
  );
  return Array.from(rosters.values());
};

/**
 * Hydrates stored armies. Loads each distinct roster once (`Promise.allSettled`), so one failed
 * roster never blocks the others; its units become stubs and the roster is listed in
 * `failedRosters`. The default loader is the cached `loadRoster`.
 */
export const hydrateArmies = async (
  stored: readonly StoredArmy[],
  load: RosterLoad = loadRoster
): Promise<HydrationResult> => {
  const rosters: RosterRef[] = collectRosters(stored);
  const settled = await Promise.allSettled(
    rosters.map(({ roster, edition }: RosterRef) => load(roster, edition))
  );
  const indexes = new Map<string, RosterIndex | null>();
  const failedRosters: RosterRef[] = [];
  settled.forEach((result, position: number) => {
    const ref: RosterRef = rosters[position];
    const key: string = rosterKey(ref.edition, ref.roster);
    if (result.status === 'fulfilled') {
      indexes.set(key, buildRosterIndex(result.value));
    } else {
      indexes.set(key, null);
      failedRosters.push(ref);
    }
  });
  const hydrated: HydratedArmy[] = stored.map((army: StoredArmy) =>
    hydrateArmyWithRosters(army, indexes)
  );
  return {
    armies: hydrated.map((entry: HydratedArmy) => entry.army),
    failedRosters,
    missing: hydrated.flatMap((entry: HydratedArmy) => entry.missing),
    relinked: hydrated.flatMap((entry: HydratedArmy) => entry.relinked),
    shrunk: hydrated.flatMap((entry: HydratedArmy) => entry.shrunk),
  };
};

/** One stored army, hydrated the same way as `hydrateArmies` (the import step, 6.19e). */
export const hydrateArmy = async (
  stored: StoredArmy,
  load: RosterLoad = loadRoster
): Promise<Omit<HydrationResult, 'armies'> & { army: Army }> => {
  const { armies, ...rest } = await hydrateArmies([stored], load);
  return { army: armies[0], ...rest };
};

// ---------------------------------------------------------------------------
// Did every choice carry over? (owner Q3)
// ---------------------------------------------------------------------------

export type ChoiceLossKind =
  /** The unit's roster loaded but its datasheet was not found. */
  | 'datasheet-missing'
  /** The unit's roster could not be loaded, so its choices could not be checked. */
  | 'roster-unavailable'
  | 'model-counts'
  | 'options'
  /** A wargear pick whose model group or option the datasheet no longer has. */
  | 'wargear'
  | 'enhancement'
  | 'warlord';

export interface ChoiceLoss {
  armyId: string;
  armyName: string;
  unitName: string;
  kind: ChoiceLossKind;
  /** A short sentence for a notice, e.g. "its datasheet was not found". */
  reason: string;
}

const totalModels = (counts: Record<string, number>): number =>
  Object.values(counts).reduce((sum: number, n: number) => sum + (Number.isFinite(n) ? n : 0), 0);

/** The name of the option `id` on `unit`, or the id itself when the unit does not list it. */
const optionName = (unit: Unit, id: string): string =>
  unit.options.find((option) => option.id === id)?.name ?? id;

/** How many (model group, option) picks `before` has that `after` lacks (counts are not compared). */
const countLostWargear = (before: unknown, after: unknown): number => {
  if (!isRecord(before)) return 0;
  let lost = 0;
  Object.entries(before).forEach(([groupId, counts]) => {
    if (!isRecord(counts)) return;
    const kept: unknown = isRecord(after)
      ? Object.getOwnPropertyDescriptor(after, groupId)?.value
      : undefined;
    Object.keys(counts).forEach((optionId: string) => {
      const found = isRecord(kept) && Object.prototype.hasOwnProperty.call(kept, optionId);
      if (!found) lost += 1;
    });
  });
  return lost;
};

/** How many `unitWargear` picks `before` has that `after` lacks (counts are not compared). */
const countLostUnitWargear = (before: unknown, after: unknown): number => {
  if (!isRecord(before)) return 0;
  let lost = 0;
  Object.keys(before).forEach((optionId: string) => {
    const found = isRecord(after) && Object.prototype.hasOwnProperty.call(after, optionId);
    if (!found) lost += 1;
  });
  return lost;
};

/** Compares one unit's choices with its hydrated counterpart. Prices are not choices and are not compared. */
const compareUnitChoices = (
  chosen: Unit,
  hydrated: Unit,
  failedRosters: readonly RosterRef[],
  at: { armyId: string; armyName: string },
  edition: ArmyEdition
): ChoiceLoss[] => {
  const loss = (kind: ChoiceLossKind, reason: string): ChoiceLoss => ({
    ...at,
    unitName: chosen.name,
    kind,
    reason,
  });
  if (hydrated.missingDatasheet === true) {
    const roster: string = hydrated.roster ?? '';
    const failed: boolean = failedRosters.some(
      (ref: RosterRef) => ref.edition === edition && ref.roster === roster
    );
    return failed
      ? [
          loss(
            'roster-unavailable',
            `the ${formatRosterName({ edition, roster })} data could not be loaded`
          ),
        ]
      : [loss('datasheet-missing', 'its datasheet was not found')];
  }
  const losses: ChoiceLoss[] = [];
  const before: Record<string, number> | undefined = toCounts(chosen.composition);
  if (before !== undefined && Object.keys(before).length > 0) {
    const after: Record<string, number> = toCounts(hydrated.composition) ?? {};
    if (!compositionsMatch(before, after)) {
      losses.push(
        loss(
          'model-counts',
          `its model counts changed (${totalModels(before)} to ${totalModels(after)} models)`
        )
      );
    }
  }
  const kept = new Set<string>(hydrated.selectedOptions ?? []);
  const gone: string[] = (Array.isArray(chosen.selectedOptions) ? chosen.selectedOptions : [])
    .filter((id: unknown): id is string => typeof id === 'string' && !kept.has(id))
    .map((id: string) => optionName(chosen, id));
  if (gone.length > 0) losses.push(loss('options', `no longer available: ${gone.join(', ')}`));
  const goneWargear: number =
    countLostWargear(chosen.wargear, hydrated.wargear) +
    countLostUnitWargear(chosen.unitWargear, hydrated.unitWargear);
  if (goneWargear > 0) {
    losses.push(
      loss(
        'wargear',
        `${goneWargear} wargear ${goneWargear === 1 ? 'choice is' : 'choices are'} no longer available and went back to the default`
      )
    );
  }
  if (chosen.isWarlord === true && hydrated.isWarlord !== true) {
    losses.push(loss('warlord', 'it is no longer the Warlord'));
  }
  if (chosen.enhancement !== undefined && hydrated.enhancement === undefined) {
    losses.push(
      loss(
        'enhancement',
        `enhancement "${chosen.enhancement.name}" is no longer available and was removed`
      )
    );
  }
  return losses;
};

/**
 * Did every choice of `chosen` carry over to its hydrated form? Returns what did not, as a list
 * for a warning; empty means yes. Both armies must come from the same stored army, so only units
 * are compared: hydration copies the army details and keeps every unit in its category and
 * position. Checks only the army's own choices, never datasheet text or prices: per unit its
 * datasheet was found, its model counts are equal (zero counts ignored), every selected option
 * still exists and the Warlord is kept. `failedRosters` is the `HydrationResult` field: a stub
 * from a failed roster is reported as unavailable, not missing.
 */
export const compareArmyChoices = (
  chosen: Army,
  hydrated: Army,
  failedRosters: readonly RosterRef[] = []
): ChoiceLoss[] => {
  const at = { armyId: hydrated.id, armyName: chosen.armyName };
  const losses: ChoiceLoss[] = [];
  CATEGORIES.forEach((category: UnitCategory) => {
    chosen[category].forEach((unit: Unit, position: number) => {
      losses.push(
        ...compareUnitChoices(
          unit,
          hydrated[category][position],
          failedRosters,
          at,
          hydrated.edition
        )
      );
    });
  });
  return losses;
};
