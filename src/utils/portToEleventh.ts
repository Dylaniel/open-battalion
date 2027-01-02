/**
 * Non-destructive guided translator from a 10th-edition `Army` (saved or imported JSON) to an
 * 11th-edition `Army` (task 28.70). Never mutates its input army or the loaded roster objects.
 *
 * Produces a `PortPlan` grouping every issue into four explicit gap categories (`detachment`,
 * `datasheet`, `wargear`, `eleventh-rules`), and `finalizePortedArmy` builds a fresh 11th `Army`
 * enforcing `MAX_ARMIES`, detachment DP/`UNIQUE`/duplicate legality, unresolved split picks, and
 * `ARMY_POINTS_CEILING`.
 */
import type {
  Army,
  BattleSize,
  DetachmentMeta,
  ModelGroup,
  Unit,
  WargearChoiceGroup,
  WargearOption,
} from '../types/army';
import { ELEVENTH_EDITION } from '../editions/eleventh';
import type { ArmyCompositionWarning } from './armyCompositionWarnings';
import { get11thCompositionWarnings } from './armyCompositionWarnings11e';
import { isOfferedUnder } from './armyCategories';
import { CATEGORIES, getArmyUnits } from './armyDefinitions';
import type { UnitCategory } from './armyDefinitions';
import { withNewArmyId } from './armyId';
import { importArmy } from './armyImport';
import { parseAndValidateArmyJson } from './armyIO';
import {
  ARMY_LIMIT_MESSAGE,
  getArmyTotalPoints,
  getCeilingGrowthError,
  getPointsLimitError,
  isArmyListFull,
} from './armyLimits';
import { repriceArmyUnits } from './armyPricing';
import { ensureUniqueUnitIds } from './armyUnitIds';
import {
  findDetachmentMeta,
  formatDpStatus,
  getDetachmentBudgetError,
  getDetachmentDpUsed,
  getDpBudget,
  isIncursionSingle3Dp,
} from './battleSize';
import { datasheetKey } from './factionChange';
import type { RosterLoad } from './storedArmyHydration';
import {
  getDetachmentMetaList,
  getDetachmentOptions,
  getParentFaction,
  isSubFactionOf,
} from './subFactions';
import { isSupportUnit } from './unitAttachment';
import {
  calculateUnitPoints,
  getSafeUnitPoints,
  normalizeModelGroupComposition,
} from './unitUtils';
import { stripRedundantDefaults } from './wargearSelection';
import type { WargearCounts } from './wargearSelection';

export type PortGapCategory = 'detachment' | 'datasheet' | 'wargear' | 'eleventh-rules';

export type PortMatchKind = 'exact' | 'renamed' | 'split' | 'removed';

export interface PortFactionMapping {
  sourceFaction: string;
  sourceSubFaction?: string;
  targetFaction: string;
  targetSubFaction?: string;
  mapped: boolean;
  reason?: string;
}

export interface PortGap {
  category: PortGapCategory;
  severity: 'info' | 'action-needed' | 'warning';
  message: string;
  unitId?: string;
}

export interface PortUnitDraft {
  unit: Unit;
  category: UnitCategory;
  sourcePoints: number;
  targetPoints: number;
  modelsClamped: boolean;
  droppedWargear: string[];
  warlordDropped: boolean;
  notes: string[];
}

export interface PortUnitMapping {
  sourceUnit: Unit;
  sourceCategory: UnitCategory;
  matchKind: PortMatchKind;
  /** Mapped 11th datasheet candidates (1 for exact/renamed, >1 for split, 0 for removed). */
  candidates: Unit[];
  /** Built draft for exact/renamed matches, or `null` for split/removed. */
  draft: PortUnitDraft | null;
  /** Pre-built drafts keyed by candidate datasheet id for `'split'` units. */
  candidateDrafts: Readonly<Record<string, PortUnitDraft>>;
}

export interface PortPlan {
  sourceArmy: Army;
  factionMapping: PortFactionMapping;
  battleSize: BattleSize;
  points: number;
  offeredDetachments: string[];
  detachmentMetaList: readonly DetachmentMeta[];
  suggestedDetachments: string[];
  unitMappings: PortUnitMapping[];
  previewArmy: Army;
  sourceTotalPoints: number;
  previewTotalPoints: number;
  gaps: Record<PortGapCategory, PortGap[]>;
}

export interface PortChoices {
  detachments: readonly string[];
  battleSize?: BattleSize;
  points?: number;
  /** Selected 11th datasheet id for each `'split'` source unit id. */
  variantChoices?: Readonly<Record<string, string>>;
  armyName?: string;
  note?: string;
}

export type FinalizePortResult =
  | { ok: true; army: Army; warnings: ArmyCompositionWarning[] }
  | { ok: false; error: string };

export type PortJsonResult =
  | { ok: true; army: Army; warning?: string }
  | { ok: false; error: string };

/** Explicit cross-edition faction renames between 10th and 11th. */
const FACTION_RENAMES: Readonly<Record<string, string>> = {
  'agents of the imperium': 'Imperial Agents',
};

const normalizeFactionKey = (name: string): string =>
  datasheetKey(name)
    .replace(/[\u2018\u2019\u201b`´]/g, "'")
    .replace(/\s+/g, ' ');

/**
 * Maps a 10th-edition faction and optional sub-faction to their 11th-edition equivalents.
 * Handles `Agents of the Imperium` -> `Imperial Agents`, curly/straight apostrophes, and
 * Space Marine chapters (passed either as `subFaction` or legacy `faction`).
 */
export const mapFactionToEleventh = (faction: string, subFaction?: string): PortFactionMapping => {
  const sourceFaction = faction.trim();
  const sourceSubFaction = subFaction?.trim() || undefined;
  const fKey = normalizeFactionKey(sourceFaction);
  const subKey = sourceSubFaction ? normalizeFactionKey(sourceSubFaction) : undefined;

  if (fKey === '') {
    return {
      sourceFaction,
      ...(sourceSubFaction ? { sourceSubFaction } : {}),
      targetFaction: '',
      mapped: false,
      reason: 'Source army has no faction specified.',
    };
  }

  const findEleventhFaction = (key: string): string | undefined => {
    const renamed = FACTION_RENAMES[key];
    if (renamed !== undefined && ELEVENTH_EDITION.factions.includes(renamed)) return renamed;
    return ELEVENTH_EDITION.factions.find((entry) => normalizeFactionKey(entry) === key);
  };

  // Legacy shape: chapter passed directly as `faction` (e.g. `faction: 'Blood Angels'`).
  const directParent = getParentFaction(sourceFaction, '11th');
  if (directParent !== undefined) {
    return {
      sourceFaction,
      ...(sourceSubFaction ? { sourceSubFaction } : {}),
      targetFaction: directParent,
      targetSubFaction: sourceFaction,
      mapped: true,
    };
  }

  const matchedFaction = findEleventhFaction(fKey);
  if (matchedFaction !== undefined) {
    if (sourceSubFaction === undefined) {
      return { sourceFaction, targetFaction: matchedFaction, mapped: true };
    }
    const subOptions = ELEVENTH_EDITION.subFactions[matchedFaction] ?? [];
    const matchedSub = subOptions.find((entry) => normalizeFactionKey(entry) === subKey);
    if (matchedSub !== undefined) {
      return {
        sourceFaction,
        sourceSubFaction,
        targetFaction: matchedFaction,
        targetSubFaction: matchedSub,
        mapped: true,
      };
    }
    return {
      sourceFaction,
      sourceSubFaction,
      targetFaction: matchedFaction,
      mapped: true,
      reason: `Sub-faction "${sourceSubFaction}" is not available under ${matchedFaction} in 11th edition.`,
    };
  }

  // Case-insensitive match against 11th sub-factions passed as `faction`.
  for (const [parent, chapters] of Object.entries(ELEVENTH_EDITION.subFactions)) {
    const matchedChapter = chapters.find((entry) => normalizeFactionKey(entry) === fKey);
    if (matchedChapter !== undefined) {
      return {
        sourceFaction,
        ...(sourceSubFaction ? { sourceSubFaction } : {}),
        targetFaction: parent,
        targetSubFaction: matchedChapter,
        mapped: true,
      };
    }
  }

  return {
    sourceFaction,
    ...(sourceSubFaction ? { sourceSubFaction } : {}),
    targetFaction: '',
    mapped: false,
    reason: `Faction "${sourceFaction}" has no matching 11th-edition faction.`,
  };
};

/** Infers the 11th-edition Battle Size preset from a 10th-edition points limit. */
export const inferBattleSize = (points: number): BattleSize => {
  if (!Number.isFinite(points) || points <= 0) return 'strike-force';
  if (points <= 1000) return 'incursion';
  if (points <= 2000) return 'strike-force';
  return 'custom';
};

/** Loose normalized datasheet name: strips `[Legends]`, apostrophe style, and punctuation. */
const looseUnitKey = (name: string): string =>
  datasheetKey(name)
    .replace(/[\u2018\u2019\u201b`´]/g, "'")
    .replace(/\s*\[legends\]\s*/gi, ' ')
    .replace(/^the\s+/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const singularizeWord = (word: string): string => {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ses') || word.endsWith('xes') || word.endsWith('zes')) {
    return word.slice(0, -2);
  }
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
};

const singularUnitKey = (name: string): string =>
  looseUnitKey(name).split(' ').filter(Boolean).map(singularizeWord).join(' ');

const normalizeItemName = (name: string): string =>
  datasheetKey(name)
    .replace(/[\u2018\u2019\u201b`´]/g, "'")
    .replace(/\btwo\b/g, '2')
    .replace(/[^a-z0-9+,]+/g, ' ')
    .split(/\s*(?:,|\+|\band\b)\s*/)
    .map((part) => part.trim())
    .filter(Boolean)
    .sort()
    .join('+');

const matchesSplitPrefix = (sourceLoose: string, candidateName: string): boolean => {
  if (sourceLoose === '') return false;
  const normalizedRaw = datasheetKey(candidateName)
    .replace(/[\u2018\u2019\u201b`´]/g, "'")
    .replace(/\s*\[legends\]\s*/gi, ' ')
    .replace(/^the\s+/i, '')
    .trim();
  const escaped = sourceLoose.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`^${escaped}\\s+(?:with\\s+|\\(|[-–—]\\s*)`, 'i').test(normalizedRaw);
};

/** Classifies how a single 10th unit matches against the loaded 11th roster. */
export const matchUnitInRoster = (
  sourceName: string,
  roster: readonly Unit[]
): { matchKind: PortMatchKind; candidates: Unit[] } => {
  const strict = datasheetKey(sourceName);
  const exact = roster.filter((unit) => datasheetKey(unit.name) === strict);
  if (exact.length === 1) return { matchKind: 'exact', candidates: exact };
  if (exact.length > 1) return { matchKind: 'split', candidates: exact };

  const loose = looseUnitKey(sourceName);
  if (loose !== '') {
    const looseMatches = roster.filter((unit) => looseUnitKey(unit.name) === loose);
    if (looseMatches.length === 1) return { matchKind: 'renamed', candidates: looseMatches };
    if (looseMatches.length > 1) return { matchKind: 'split', candidates: looseMatches };

    const singular = singularUnitKey(sourceName);
    const singularMatches = roster.filter((unit) => singularUnitKey(unit.name) === singular);
    if (singularMatches.length === 1) return { matchKind: 'renamed', candidates: singularMatches };
    if (singularMatches.length > 1) return { matchKind: 'split', candidates: singularMatches };

    const prefixMatches = roster.filter((unit) => matchesSplitPrefix(loose, unit.name));
    if (prefixMatches.length === 1) return { matchKind: 'renamed', candidates: prefixMatches };
    if (prefixMatches.length > 1) return { matchKind: 'split', candidates: prefixMatches };
  }

  return { matchKind: 'removed', candidates: [] };
};

const equipmentKey = (group: ModelGroup): string =>
  [...(group.equippedWargear ?? [])].sort().join('|');

const mapModelGroups = (
  fromGroups: readonly ModelGroup[],
  toGroups: readonly ModelGroup[]
): Map<string, string> => {
  const map = new Map<string, string>();
  const used = new Set<string>();
  const tests: ReadonlyArray<(a: ModelGroup, b: ModelGroup) => boolean> = [
    (a, b) => a.id === b.id,
    (a, b) => datasheetKey(a.name) === datasheetKey(b.name),
    (a, b) => equipmentKey(a) !== '' && equipmentKey(a) === equipmentKey(b),
  ];
  for (const test of tests) {
    for (const oldGroup of fromGroups) {
      if (map.has(oldGroup.id)) continue;
      const found = toGroups.filter((group) => !used.has(group.id) && test(oldGroup, group));
      if (found.length !== 1) continue;
      map.set(oldGroup.id, found[0].id);
      used.add(found[0].id);
    }
  }
  return map;
};

const optionNameOf = (option: WargearOption): string => option.name ?? option.id;

const findMatchingOption = (
  oldId: string,
  oldOptions: readonly WargearOption[],
  newOptions: readonly WargearOption[],
  newGroups: readonly WargearChoiceGroup[]
): WargearOption | undefined => {
  const byId = newOptions.find((option) => option.id === oldId);
  if (byId !== undefined) return byId;
  const oldOption = oldOptions.find((option) => option.id === oldId);
  const targetKey = normalizeItemName(oldOption ? optionNameOf(oldOption) : oldId);
  if (targetKey === '') return undefined;
  const matches = newOptions.filter(
    (option) => normalizeItemName(optionNameOf(option)) === targetKey
  );
  if (matches.length <= 1) return matches[0];
  // Prefer a non-default option inside a choice group.
  return (
    matches.find((option) => {
      const group = newGroups.find((g) => g.id === option.groupId);
      return group !== undefined && !group.defaultOptionIds.includes(option.id);
    }) ?? matches[0]
  );
};

const sumCounts = (counts: Readonly<Record<string, number>> | undefined): number =>
  counts === undefined ? 0 : Object.values(counts).reduce((sum, n) => sum + (n > 0 ? n : 0), 0);

const targetCategoryFor = (
  sheet: Unit,
  sourceCategory: UnitCategory,
  isAlliedSource: boolean
): UnitCategory => {
  if (isAlliedSource || sheet.alliedRule !== undefined || sheet.alliedPoints !== undefined) {
    return 'alliedUnits';
  }
  if (isOfferedUnder(sheet, 'Characters')) return 'characters';
  if (isOfferedUnder(sheet, 'Battleline')) return 'battleline';
  if (isOfferedUnder(sheet, 'Dedicated Transports')) return 'dedicatedTransports';
  if (isOfferedUnder(sheet, 'Other Datasheets')) return 'otherDatasheets';
  return sourceCategory;
};

const isAllowedWarlordInEleventh = (unit: Unit, category: UnitCategory): boolean =>
  unit.cannotBeWarlord !== true &&
  (category === 'characters' ||
    unit.role === 'HQ' ||
    (Array.isArray(unit.keywords) &&
      unit.keywords.some(
        (kw) => typeof kw === 'string' && kw.trim().toUpperCase() === 'CHARACTER'
      )));

const buildUnitDraft = (
  sourceUnit: Unit,
  sourceCategory: UnitCategory,
  sheet: Unit,
  targetRoster: string
): PortUnitDraft => {
  const sourcePoints = getSafeUnitPoints(sourceUnit);
  const category = targetCategoryFor(sheet, sourceCategory, sourceCategory === 'alliedUnits');
  const notes: string[] = [];
  const droppedWargear: string[] = [];
  let modelsClamped = false;

  const oldGroups = Object.values(sourceUnit.modelGroups ?? {});
  const newGroups = Object.values(sheet.modelGroups ?? {});
  let composition: Record<string, number> | undefined;

  if (newGroups.length > 0) {
    const rawComp: Record<string, number> = {};
    for (const group of newGroups) rawComp[group.id] = group.minQuantity;
    if (oldGroups.length > 0) {
      const groupMap = mapModelGroups(oldGroups, newGroups);
      for (const oldGroup of oldGroups) {
        const mappedId = groupMap.get(oldGroup.id);
        if (mappedId === undefined) continue;
        const oldCount = sourceUnit.composition?.[oldGroup.id];
        if (typeof oldCount === 'number' && Number.isFinite(oldCount)) {
          rawComp[mappedId] = oldCount;
        }
      }
    }
    const normalized = normalizeModelGroupComposition(sheet, rawComp);
    composition = normalized;
    const oldTotal = oldGroups.length > 0 ? sumCounts(sourceUnit.composition) : 0;
    const newTotal = sumCounts(normalized);
    if (oldGroups.length > 0 && oldTotal > 0 && oldTotal !== newTotal) {
      modelsClamped = true;
      notes.push(`Models adjusted from ${oldTotal} to ${newTotal} to fit 11th squad bounds.`);
    }
  }

  let wargear: WargearCounts | undefined;
  if (sourceUnit.wargear !== undefined && oldGroups.length > 0 && newGroups.length > 0) {
    const groupMap = mapModelGroups(oldGroups, newGroups);
    const nextWargear: WargearCounts = {};
    for (const [oldGroupId, picks] of Object.entries(sourceUnit.wargear)) {
      const oldGroup = sourceUnit.modelGroups?.[oldGroupId];
      const newGroupId = groupMap.get(oldGroupId);
      const newGroup = newGroupId !== undefined ? sheet.modelGroups?.[newGroupId] : undefined;
      for (const [oldOptId, count] of Object.entries(picks)) {
        if (!Number.isFinite(count) || count <= 0) continue;
        const oldOpt = oldGroup?.availableOptions?.find((opt) => opt.id === oldOptId);
        const label = oldOpt?.name ?? oldOptId;
        if (newGroup === undefined || newGroupId === undefined) {
          droppedWargear.push(label);
          continue;
        }
        const matched = findMatchingOption(
          oldOptId,
          oldGroup?.availableOptions ?? [],
          newGroup.availableOptions ?? [],
          newGroup.wargearGroups ?? []
        );
        if (matched === undefined) {
          droppedWargear.push(label);
          continue;
        }
        nextWargear[newGroupId] = {
          ...nextWargear[newGroupId],
          [matched.id]: (nextWargear[newGroupId]?.[matched.id] ?? 0) + Math.floor(count),
        };
      }
    }
    wargear =
      composition !== undefined
        ? stripRedundantDefaults(sheet, composition, nextWargear)
        : nextWargear;
  } else if (sourceUnit.wargear !== undefined && oldGroups.length > 0) {
    for (const [oldGroupId, picks] of Object.entries(sourceUnit.wargear)) {
      const oldGroup = sourceUnit.modelGroups?.[oldGroupId];
      for (const [oldOptId, count] of Object.entries(picks)) {
        if (!Number.isFinite(count) || count <= 0) continue;
        droppedWargear.push(
          oldGroup?.availableOptions?.find((opt) => opt.id === oldOptId)?.name ?? oldOptId
        );
      }
    }
  }

  let unitWargear: Record<string, number> | undefined;
  if (sourceUnit.unitWargear !== undefined) {
    const nextUnitWargear: Record<string, number> = {};
    for (const [oldOptId, count] of Object.entries(sourceUnit.unitWargear)) {
      if (!Number.isFinite(count) || count <= 0) continue;
      const oldOpt = sourceUnit.unitWargearOptions?.find((opt) => opt.id === oldOptId);
      const matched = findMatchingOption(
        oldOptId,
        sourceUnit.unitWargearOptions ?? [],
        sheet.unitWargearOptions ?? [],
        sheet.unitWargearGroups ?? []
      );
      if (matched === undefined) {
        droppedWargear.push(oldOpt?.name ?? oldOptId);
        continue;
      }
      nextUnitWargear[matched.id] = (nextUnitWargear[matched.id] ?? 0) + Math.floor(count);
    }
    if (Object.keys(nextUnitWargear).length > 0) unitWargear = nextUnitWargear;
  }

  const selectedOptions: string[] = [];
  for (const oldOptId of sourceUnit.selectedOptions ?? []) {
    const oldOpt = sourceUnit.options?.find((opt) => opt.id === oldOptId);
    const byId = sheet.options.find((opt) => opt.id === oldOptId);
    const matched =
      byId ??
      (oldOpt
        ? sheet.options.find(
            (opt) => normalizeItemName(opt.name) === normalizeItemName(oldOpt.name)
          )
        : undefined);
    if (matched !== undefined) selectedOptions.push(matched.id);
    else droppedWargear.push(oldOpt?.name ?? oldOptId);
  }

  const quantity =
    newGroups.length === 0 && typeof sourceUnit.quantity === 'number' && sourceUnit.quantity >= 1
      ? Math.floor(sourceUnit.quantity)
      : undefined;

  let isWarlord = sourceUnit.isWarlord === true;
  let warlordDropped = false;
  if (isWarlord && !isAllowedWarlordInEleventh(sheet, category)) {
    isWarlord = false;
    warlordDropped = true;
    notes.push(`${sheet.name} cannot keep Warlord in 11th edition.`);
  }

  if (droppedWargear.length > 0) {
    notes.push(`Unmatched wargear dropped: ${Array.from(new Set(droppedWargear)).join(', ')}.`);
  }

  const built: Unit = {
    ...sheet,
    id: sourceUnit.id,
    datasheetId: sheet.id,
    roster: targetRoster,
    selectedOptions,
    ...(composition !== undefined ? { composition } : {}),
    ...(wargear !== undefined && Object.keys(wargear).length > 0 ? { wargear } : {}),
    ...(unitWargear !== undefined ? { unitWargear } : {}),
    ...(quantity !== undefined ? { quantity } : {}),
    ...(isWarlord ? { isWarlord: true } : {}),
  };
  delete built.enhancement;
  delete built.attachedToUnitId;
  built.totalPoints = calculateUnitPoints(built, selectedOptions);

  const targetPoints = getSafeUnitPoints(built);
  if (targetPoints !== sourcePoints) {
    const delta = targetPoints - sourcePoints;
    notes.push(
      `Points changed: ${sourcePoints} → ${targetPoints} (${delta > 0 ? `+${delta}` : `${delta}`}).`
    );
  }

  return {
    unit: built,
    category,
    sourcePoints,
    targetPoints,
    modelsClamped,
    droppedWargear: Array.from(new Set(droppedWargear)),
    warlordDropped,
    notes,
  };
};

const emptyCategories = (): Pick<Army, UnitCategory> => ({
  characters: [],
  battleline: [],
  dedicatedTransports: [],
  otherDatasheets: [],
  alliedUnits: [],
});

const assembleArmyFromDrafts = (
  sourceArmy: Army,
  factionMapping: PortFactionMapping,
  battleSize: BattleSize,
  points: number,
  detachments: readonly string[],
  drafts: readonly PortUnitDraft[],
  armyName?: string,
  note?: string
): Army => {
  const buckets = emptyCategories();
  for (const draft of drafts) {
    buckets[draft.category].push({ ...draft.unit });
  }
  const trimmedName = (armyName ?? sourceArmy.armyName).trim() || sourceArmy.armyName;
  const trimmedNote = (note ?? sourceArmy.note ?? '').trim();
  const base: Army = {
    id: sourceArmy.id,
    armyName: trimmedName,
    edition: '11th',
    faction: factionMapping.targetFaction,
    ...(factionMapping.targetSubFaction !== undefined
      ? { subFaction: factionMapping.targetSubFaction }
      : {}),
    detachment: detachments[0] ?? '',
    detachments: [...detachments],
    battleSize,
    points,
    ...(trimmedNote !== '' ? { note: trimmedNote } : {}),
    ...buckets,
  };
  return ensureUniqueUnitIds(repriceArmyUnits(base));
};

const getAllowedFactionKeywords = (mapping: PortFactionMapping): readonly string[] | undefined => {
  const table = ELEVENTH_EDITION.armyFactionKeywords;
  if (table === undefined) return undefined;
  if (mapping.targetSubFaction && table[mapping.targetSubFaction] !== undefined) {
    return table[mapping.targetSubFaction];
  }
  return mapping.targetFaction && table[mapping.targetFaction] !== undefined
    ? table[mapping.targetFaction]
    : undefined;
};

const collectPlanGaps = (
  sourceArmy: Army,
  factionMapping: PortFactionMapping,
  battleSize: BattleSize,
  points: number,
  detachmentMetaList: readonly DetachmentMeta[],
  suggestedDetachments: readonly string[],
  unitMappings: readonly PortUnitMapping[],
  previewArmy: Army
): Record<PortGapCategory, PortGap[]> => {
  const gaps: Record<PortGapCategory, PortGap[]> = {
    detachment: [],
    datasheet: [],
    wargear: [],
    'eleventh-rules': [],
  };

  if (!factionMapping.mapped) {
    gaps.detachment.push({
      category: 'detachment',
      severity: 'action-needed',
      message:
        factionMapping.reason ??
        `Could not map "${factionMapping.sourceFaction}" to an 11th-edition faction.`,
    });
  } else {
    if (factionMapping.reason) {
      gaps.detachment.push({
        category: 'detachment',
        severity: 'warning',
        message: factionMapping.reason,
      });
    }
    const dpLabel = formatDpStatus(suggestedDetachments, detachmentMetaList, battleSize, points);
    if (suggestedDetachments.length > 0) {
      gaps.detachment.push({
        category: 'detachment',
        severity: 'info',
        message: `Matched detachment "${suggestedDetachments[0]}" (${dpLabel}). You may adjust within your DP budget.`,
      });
    } else {
      const budget = getDpBudget(battleSize, points);
      const budgetText = budget === null ? 'no DP limit' : `${budget} DP budget`;
      gaps.detachment.push({
        category: 'detachment',
        severity: 'action-needed',
        message: `10th detachment "${sourceArmy.detachment}" is not offered in 11th ${factionMapping.targetSubFaction ?? factionMapping.targetFaction}. Choose one or more detachments (${budgetText}).`,
      });
    }
  }

  for (const mapping of unitMappings) {
    const id = mapping.sourceUnit.id;
    if (mapping.matchKind === 'renamed') {
      const targetName = mapping.candidates[0]?.name ?? '';
      gaps.datasheet.push({
        category: 'datasheet',
        severity: 'warning',
        unitId: id,
        message: `"${mapping.sourceUnit.name}" mapped to "${targetName}". Review before saving.`,
      });
    } else if (mapping.matchKind === 'split') {
      gaps.datasheet.push({
        category: 'datasheet',
        severity: 'action-needed',
        unitId: id,
        message: `"${mapping.sourceUnit.name}" split into ${mapping.candidates.length} 11th variants. Pick one below.`,
      });
    } else if (mapping.matchKind === 'removed') {
      gaps.datasheet.push({
        category: 'datasheet',
        severity: 'warning',
        unitId: id,
        message: `"${mapping.sourceUnit.name}" has no matching 11th datasheet and will be omitted.`,
      });
    }

    if (mapping.draft !== null) {
      for (const note of mapping.draft.notes) {
        gaps.wargear.push({
          category: 'wargear',
          severity:
            mapping.draft.modelsClamped || mapping.draft.droppedWargear.length > 0
              ? 'warning'
              : 'info',
          unitId: id,
          message: `${mapping.draft.unit.name}: ${note}`,
        });
      }
    }
  }

  const previewUnits = getArmyUnits(previewArmy);
  const supportUnattached = previewUnits.filter(
    (unit) => isSupportUnit(unit) && unit.attachedToUnitId === undefined
  );
  for (const unit of supportUnattached) {
    gaps['eleventh-rules'].push({
      category: 'eleventh-rules',
      severity: 'warning',
      unitId: unit.id,
      message: `${unit.name} is a Support unit and must be attached to a Bodyguard unit after saving.`,
    });
  }

  const warnings = get11thCompositionWarnings(
    previewArmy,
    detachmentMetaList,
    getAllowedFactionKeywords(factionMapping)
  );
  for (const warning of warnings) {
    if (warning.kind === 'attachment-rule' && warning.message.includes('Support unit')) continue;
    if (warning.kind === 'detachment-dp-limit') continue;
    gaps['eleventh-rules'].push({
      category: 'eleventh-rules',
      severity:
        warning.kind === 'datasheet-limit' || warning.kind === 'no-warlord-designated'
          ? 'warning'
          : 'info',
      message: warning.message,
    });
  }

  const enhancementCount = suggestedDetachments.reduce(
    (sum, name) => sum + (findDetachmentMeta(name, detachmentMetaList)?.enhancements.length ?? 0),
    0
  );
  if (enhancementCount > 0) {
    gaps['eleventh-rules'].push({
      category: 'eleventh-rules',
      severity: 'info',
      message: `${enhancementCount} optional Enhancements / (Upgrade) options are available in the selected detachment(s) after saving.`,
    });
  }

  return gaps;
};

/**
 * Builds a non-destructive `PortPlan` translating a hydrated 10th-edition `Army` against a loaded
 * 11th-edition roster (`readonly Unit[]`).
 */
export const planPortToEleventh = (sourceArmy: Army, eleventhRoster: readonly Unit[]): PortPlan => {
  const factionMapping = mapFactionToEleventh(sourceArmy.faction, sourceArmy.subFaction);
  const battleSize = inferBattleSize(sourceArmy.points);
  const points =
    Number.isFinite(sourceArmy.points) && sourceArmy.points > 0
      ? Math.round(sourceArmy.points)
      : 2000;

  const offeredDetachments = factionMapping.mapped
    ? getDetachmentOptions(factionMapping.targetFaction, factionMapping.targetSubFaction, '11th')
    : [];
  const detachmentMetaList = factionMapping.mapped
    ? getDetachmentMetaList(factionMapping.targetFaction, factionMapping.targetSubFaction, '11th')
    : [];

  const sourceDetKey = datasheetKey(sourceArmy.detachment);
  const matchedDet = offeredDetachments.find((name) => datasheetKey(name) === sourceDetKey);
  const canAutoSelect =
    matchedDet !== undefined &&
    (() => {
      const dpUsed = getDetachmentDpUsed([matchedDet], detachmentMetaList);
      const budget = getDpBudget(battleSize, points);
      return (
        budget === null ||
        dpUsed <= budget ||
        isIncursionSingle3Dp([matchedDet], detachmentMetaList, battleSize, points)
      );
    })();
  const suggestedDetachments = canAutoSelect && matchedDet !== undefined ? [matchedDet] : [];

  const targetRoster =
    factionMapping.targetSubFaction &&
    isSubFactionOf(factionMapping.targetFaction, factionMapping.targetSubFaction, '11th')
      ? factionMapping.targetSubFaction
      : factionMapping.targetFaction;

  const unitMappings: PortUnitMapping[] = [];
  for (const category of CATEGORIES) {
    const units = sourceArmy[category];
    if (!Array.isArray(units)) continue;
    for (const sourceUnit of units) {
      const { matchKind, candidates } = matchUnitInRoster(sourceUnit.name, eleventhRoster);
      let draft: PortUnitDraft | null = null;
      const candidateDrafts: Record<string, PortUnitDraft> = {};
      if ((matchKind === 'exact' || matchKind === 'renamed') && candidates[0] !== undefined) {
        draft = buildUnitDraft(sourceUnit, category, candidates[0], targetRoster);
      } else if (matchKind === 'split') {
        for (const candidate of candidates) {
          candidateDrafts[candidate.id] = buildUnitDraft(
            sourceUnit,
            category,
            candidate,
            targetRoster
          );
        }
      }
      unitMappings.push({
        sourceUnit,
        sourceCategory: category,
        matchKind,
        candidates,
        draft,
        candidateDrafts,
      });
    }
  }

  const fixedDrafts = unitMappings
    .map((mapping) => mapping.draft)
    .filter((draft): draft is PortUnitDraft => draft !== null);

  const previewArmy = assembleArmyFromDrafts(
    sourceArmy,
    factionMapping,
    battleSize,
    points,
    suggestedDetachments,
    fixedDrafts
  );
  const sourceTotalPoints = getArmyTotalPoints(sourceArmy);
  const previewTotalPoints = getArmyTotalPoints(previewArmy);

  const gaps = collectPlanGaps(
    sourceArmy,
    factionMapping,
    battleSize,
    points,
    detachmentMetaList,
    suggestedDetachments,
    unitMappings,
    previewArmy
  );

  return {
    sourceArmy,
    factionMapping,
    battleSize,
    points,
    offeredDetachments,
    detachmentMetaList,
    suggestedDetachments,
    unitMappings,
    previewArmy,
    sourceTotalPoints,
    previewTotalPoints,
    gaps,
  };
};

/** Resolves the army preview for a set of in-progress user choices in the port dialog. */
export const buildPortPreviewArmy = (plan: PortPlan, choices: PortChoices): Army => {
  const drafts: PortUnitDraft[] = [];
  for (const mapping of plan.unitMappings) {
    if (mapping.draft !== null) {
      drafts.push(mapping.draft);
    } else if (mapping.matchKind === 'split') {
      const chosenId = choices.variantChoices?.[mapping.sourceUnit.id];
      const chosen = chosenId !== undefined ? mapping.candidateDrafts[chosenId] : undefined;
      if (chosen !== undefined) drafts.push(chosen);
    }
  }
  const battleSize = choices.battleSize ?? plan.battleSize;
  const points = choices.points ?? plan.points;
  return assembleArmyFromDrafts(
    plan.sourceArmy,
    plan.factionMapping,
    battleSize,
    points,
    choices.detachments,
    drafts,
    choices.armyName,
    choices.note
  );
};

/**
 * Validates user choices and builds the final brand-new 11th-edition `Army` with a fresh id.
 * Refuses when the army list is full (`MAX_ARMIES`), faction is unmapped, a split unit is
 * unresolved, no detachment is selected, detachment DP/UNIQUE/duplicate rules fail, or the total
 * exceeds `ARMY_POINTS_CEILING` (4,000 pts).
 */
export const finalizePortedArmy = (
  plan: PortPlan,
  choices: PortChoices,
  armyCount: number
): FinalizePortResult => {
  if (isArmyListFull(armyCount)) {
    return { ok: false, error: ARMY_LIMIT_MESSAGE };
  }
  if (!plan.factionMapping.mapped || plan.factionMapping.targetFaction === '') {
    return {
      ok: false,
      error:
        plan.factionMapping.reason ??
        `Cannot port "${plan.sourceArmy.faction}": no matching 11th-edition faction.`,
    };
  }

  for (const mapping of plan.unitMappings) {
    if (mapping.matchKind !== 'split') continue;
    const pickedId = choices.variantChoices?.[mapping.sourceUnit.id];
    if (pickedId === undefined || mapping.candidateDrafts[pickedId] === undefined) {
      return {
        ok: false,
        error: `Choose an 11th-edition variant for "${mapping.sourceUnit.name}" before saving.`,
      };
    }
  }

  const detachments = choices.detachments.filter((det) => det.trim() !== '');
  if (detachments.length === 0) {
    return { ok: false, error: 'Select at least one detachment before saving.' };
  }

  const battleSize = choices.battleSize ?? plan.battleSize;
  const points = choices.points ?? plan.points;
  const pointsError = getPointsLimitError(points);
  if (pointsError !== null) {
    return { ok: false, error: pointsError };
  }

  const detError = getDetachmentBudgetError(
    detachments,
    plan.detachmentMetaList,
    battleSize,
    points
  );
  if (detError !== null) {
    return { ok: false, error: detError };
  }

  const built = buildPortPreviewArmy(plan, { ...choices, detachments, battleSize, points });
  const totalPoints = getArmyTotalPoints(built);
  const ceilingError = getCeilingGrowthError(0, totalPoints);
  if (ceilingError !== null) {
    return { ok: false, error: ceilingError };
  }

  const { id: _discardedId, ...withoutId } = built;
  void _discardedId;
  const finalArmy = withNewArmyId(withoutId);
  const warnings = get11thCompositionWarnings(
    finalArmy,
    plan.detachmentMetaList,
    getAllowedFactionKeywords(plan.factionMapping)
  );
  return { ok: true, army: finalArmy, warnings };
};

/**
 * Sync check whether pasted/picked JSON text is a valid 10th-edition single-army export.
 * Never throws; safe for UI gating on the `11th Ed` import panel.
 */
export const isTenthArmyJson = (jsonText: string): boolean => {
  if (jsonText.trim() === '') return false;
  const parsed = parseAndValidateArmyJson(jsonText);
  return parsed.ok && parsed.army.edition === '10th';
};

/**
 * Parses and hydrates a 10th-edition single-army JSON export for direct porting on the `11th Ed`
 * tab without saving a 10th copy first. Reuses `importArmy` and never throws or rejects.
 */
export const portArmyFromJson = async (
  jsonText: string,
  load?: RosterLoad
): Promise<PortJsonResult> => {
  try {
    const imported = await importArmy(jsonText, load);
    if (!imported.ok) return imported;
    if (imported.army.edition !== '10th') {
      return {
        ok: false,
        error: `This file is already an ${imported.army.edition}-edition army. Use "Import Army" to import it directly.`,
      };
    }
    return imported.warning !== undefined
      ? { ok: true, army: imported.army, warning: imported.warning }
      : { ok: true, army: imported.army };
  } catch {
    return {
      ok: false,
      error: 'Something went wrong reading this army JSON. Please check the file and try again.',
    };
  }
};
