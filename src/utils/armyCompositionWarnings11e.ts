import type { Army, DetachmentEnhancementMeta, DetachmentMeta, Unit } from '../types/army';
import type { ArmyCompositionWarning } from './armyCompositionWarnings';
import { CATEGORIES, getArmyUnits } from './armyDefinitions';
import type { UnitCategory } from './armyDefinitions';
import {
  findDetachmentMeta,
  getDetachmentDpUsed,
  getDpBudget,
  isIncursionSingle3Dp,
  resolveBattleSizeRules,
} from './battleSize';
import {
  getAttachedGroupEnhancements,
  getAttachedUnits,
  getAttachmentRole,
  isEligibleBodyguard,
  isSupportUnit,
} from './unitAttachment';
import { getWarlordStatus } from './unitUtils';

/**
 * Pure 11th-edition enhancement predicates, Battle Size copy limits, and non-blocking composition
 * warnings. Leaf module: never imports `editions/registry.ts` or `subFactions.ts` so
 * `editions/eleventh.ts` can call it without import cycles.
 */

export interface AvailableEnhancement extends DetachmentEnhancementMeta {
  detachment: string;
}

const getSelectedDetachments = (army: Pick<Army, 'detachment' | 'detachments'>): string[] =>
  Array.isArray(army.detachments) && army.detachments.length > 0
    ? [...army.detachments]
    : army.detachment
      ? [army.detachment]
      : [];

const hasKeyword = (unit: Unit, target: string): boolean => {
  if (!Array.isArray(unit.keywords)) return false;
  const upper = target.toUpperCase();
  return unit.keywords.some((kw) => typeof kw === 'string' && kw.trim().toUpperCase() === upper);
};

/** True when `unit` is a Character (`army.characters` membership or `CHARACTER` keyword). */
export const isCharacterUnit = (unit: Unit, army?: Pick<Army, 'characters'>): boolean =>
  (army !== undefined &&
    Array.isArray(army.characters) &&
    army.characters.some((entry) => entry?.id === unit.id)) ||
  hasKeyword(unit, 'CHARACTER');

/** True when `unit` is an Epic Hero (`unit.isEpicHero === true` or `EPIC HERO` keyword). */
export const isEpicHeroUnit = (unit: Unit): boolean =>
  unit.isEpicHero === true || hasKeyword(unit, 'EPIC HERO');

/** Key identifying an enhancement within its detachment (case-insensitive detachment name). */
export const getEnhancementKey = (detachment: string, id: string): string =>
  `${detachment.trim().toLowerCase()}::${id}`;

/** Enhancements offered by the army's selected detachments from `metaList`. */
export const getAvailableEnhancementsFromMeta = (
  army: Pick<Army, 'detachment' | 'detachments'>,
  metaList: readonly DetachmentMeta[]
): AvailableEnhancement[] => {
  const selected = getSelectedDetachments(army);
  const seenDetachments = new Set<string>();
  const results: AvailableEnhancement[] = [];
  for (const name of selected) {
    const lower = name.trim().toLowerCase();
    if (lower === '' || seenDetachments.has(lower)) continue;
    seenDetachments.add(lower);
    const meta = findDetachmentMeta(name, metaList);
    if (meta === undefined) continue;
    for (const enhancement of meta.enhancements) {
      results.push({ ...enhancement, detachment: meta.name });
    }
  }
  return results;
};

/**
 * Counts assigned enhancements toward the Battle Size cap, exempting the 2nd and 3rd copies of
 * the same `(Upgrade)` enhancement (`upgrade === true`).
 */
export const countEnhancementsForCap = (army: Army): number => {
  const upgradeSeen = new Map<string, number>();
  let total = 0;
  for (const unit of getArmyUnits(army)) {
    if (!unit || typeof unit !== 'object' || unit.missingDatasheet === true) continue;
    const enh = unit.enhancement;
    if (enh === undefined) continue;
    if (enh.upgrade === true) {
      const key = getEnhancementKey(enh.detachment, enh.id);
      const next = (upgradeSeen.get(key) ?? 0) + 1;
      upgradeSeen.set(key, next);
      if (next === 2 || next === 3) continue;
    }
    total += 1;
  }
  return total;
};

const normalizeCopyName = (name: string): string =>
  name
    .trim()
    .replace(/\s*\[Legends\]$/i, '')
    .toLowerCase();

const get11thUnitCopyKey = (unit: Unit): string => {
  if (typeof unit.datasheetId === 'string' && unit.datasheetId.trim() !== '') {
    return unit.datasheetId.trim().toLowerCase();
  }
  if (typeof unit.name === 'string' && unit.name.trim() !== '') {
    return normalizeCopyName(unit.name);
  }
  return typeof unit.id === 'string' ? unit.id.trim().toLowerCase() : '';
};

const isBattlelineOrTransport = (category: UnitCategory, unit: Unit): boolean =>
  category === 'battleline' ||
  category === 'dedicatedTransports' ||
  unit.role === 'TROOPS' ||
  unit.role === 'DEDICATED_TRANSPORT';

interface EleventhCopyCount {
  name: string;
  count: number;
  limit: number;
}

/** Counts units per datasheet key against the 11th Battle Size copy limits (`null` when unlimited). */
export const count11thUnitCopies = (army: Army): Map<string, EleventhCopyCount> | null => {
  const rules = resolveBattleSizeRules(army.battleSize, army.points);
  if (
    rules.unitLimit === null ||
    rules.battlelineOrTransportLimit === null ||
    rules.epicHeroLimit === null
  ) {
    return null;
  }
  const counts = new Map<string, EleventhCopyCount>();
  for (const category of CATEGORIES) {
    const list = army[category];
    if (!Array.isArray(list)) continue;
    for (const unit of list) {
      if (!unit || typeof unit !== 'object') continue;
      const key = get11thUnitCopyKey(unit);
      if (key === '') continue;
      const limit = isEpicHeroUnit(unit)
        ? rules.epicHeroLimit
        : isBattlelineOrTransport(category, unit)
          ? rules.battlelineOrTransportLimit
          : rules.unitLimit;
      const existing = counts.get(key);
      if (existing === undefined) {
        counts.set(key, { name: unit.name || key, count: 1, limit });
      } else {
        existing.count += 1;
        existing.limit = Math.min(existing.limit, limit);
      }
    }
  }
  return counts;
};

/** Refuses adding a unit that pushes an 11th army over its Battle Size datasheet copy cap. */
export const get11thCopyGrowthError = (current: Army, next: Army): string | null => {
  const nextCounts = count11thUnitCopies(next);
  if (nextCounts === null) return null;
  const beforeCounts = count11thUnitCopies(current);
  for (const [key, { name, count, limit }] of Array.from(nextCounts.entries())) {
    const prev = beforeCounts?.get(key);
    if (count > limit && count > (prev?.count ?? 0)) {
      return limit === 1
        ? `An army can have only one ${name}.`
        : `An army can have no more than ${limit} ${name} units.`;
    }
  }
  return null;
};

const addDetachmentWarnings = (
  army: Army,
  metaList: readonly DetachmentMeta[],
  warnings: ArmyCompositionWarning[]
): void => {
  const selected = getSelectedDetachments(army);
  const seen = new Set<string>();
  const duplicateNames = new Set<string>();
  for (let i = 0; i < selected.length; i += 1) {
    const name = selected[i];
    const lower = name.toLowerCase();
    if (seen.has(lower) && !duplicateNames.has(lower)) {
      duplicateNames.add(lower);
      warnings.push({
        kind: 'detachment-duplicate',
        datasheetName: name,
        message: `${name} is selected more than once.`,
      });
    } else {
      seen.add(lower);
    }
    const metaI = findDetachmentMeta(name, metaList);
    if (metaI === undefined || metaI.uniqueTags.length === 0) continue;
    const tagsI = new Set(metaI.uniqueTags.map((tag) => tag.toUpperCase()));
    for (let j = i + 1; j < selected.length; j += 1) {
      const otherName = selected[j];
      const metaJ = findDetachmentMeta(otherName, metaList);
      if (metaJ === undefined) continue;
      const shared = metaJ.uniqueTags.find((tag) => tagsI.has(tag.toUpperCase()));
      if (shared !== undefined) {
        warnings.push({
          kind: 'detachment-unique',
          datasheetName: `${name} / ${otherName}`,
          message: `Conflicts between ${name} and ${otherName} (UNIQUE: ${shared}).`,
        });
      }
    }
  }

  const dpBudget = getDpBudget(army.battleSize, army.points);
  if (dpBudget !== null) {
    const dpUsed = getDetachmentDpUsed(selected, metaList);
    if (
      dpUsed > dpBudget &&
      !isIncursionSingle3Dp(selected, metaList, army.battleSize, army.points)
    ) {
      warnings.push({
        kind: 'detachment-dp-limit',
        count: dpUsed,
        limit: dpBudget,
        message: `Selected detachments require ${dpUsed} DP, exceeding the ${dpBudget} DP budget.`,
      });
    }
  }
};

const addEnhancementWarnings = (army: Army, warnings: ArmyCompositionWarning[]): void => {
  const rules = resolveBattleSizeRules(army.battleSize, army.points);
  const byEnhancement = new Map<string, { name: string; upgrade: boolean; count: number }>();

  for (const unit of getArmyUnits(army)) {
    if (!unit || typeof unit !== 'object' || unit.missingDatasheet === true) continue;
    const enh = unit.enhancement;
    if (enh === undefined) continue;

    if (isEpicHeroUnit(unit)) {
      warnings.push({
        kind: 'enhancement-rule',
        datasheetName: unit.name,
        message: `${unit.name} is an Epic Hero and cannot take ${enh.name}.`,
      });
    }
    if (enh.upgrade !== true && !isCharacterUnit(unit, army)) {
      warnings.push({
        kind: 'enhancement-rule',
        datasheetName: unit.name,
        message: `${unit.name} is not a Character and cannot take ${enh.name}.`,
      });
    }

    const key = getEnhancementKey(enh.detachment, enh.id);
    const entry = byEnhancement.get(key);
    if (entry === undefined) {
      byEnhancement.set(key, { name: enh.name, upgrade: enh.upgrade === true, count: 1 });
    } else {
      entry.count += 1;
    }
  }

  byEnhancement.forEach(({ name, upgrade, count }) => {
    const max = upgrade ? 3 : 1;
    if (count > max) {
      warnings.push({
        kind: 'enhancement-rule',
        datasheetName: name,
        count,
        limit: max,
        message: upgrade
          ? `${name}: ${count} copies assigned (limit is 3 for (Upgrade) enhancements).`
          : `${name}: ${count} copies assigned (limit is 1).`,
      });
    }
  });

  if (rules.enhancementLimit !== null) {
    const counted = countEnhancementsForCap(army);
    if (counted > rules.enhancementLimit) {
      warnings.push({
        kind: 'enhancement-limit',
        count: counted,
        limit: rules.enhancementLimit,
        message: `${counted} enhancements assigned (${rules.label} limit is ${rules.enhancementLimit}; 2nd and 3rd (Upgrade) copies are exempt).`,
      });
    }
  }
};

const addAttachmentWarnings = (army: Army, warnings: ArmyCompositionWarning[]): void => {
  const units = getArmyUnits(army).filter(
    (unit): unit is Unit => Boolean(unit) && typeof unit === 'object'
  );
  const byId = new Map<string, Unit>();
  for (const unit of units) byId.set(unit.id, unit);
  const reportedEnhGroups = new Set<string>();

  for (const unit of units) {
    if (unit.missingDatasheet === true) continue;
    const role = getAttachmentRole(unit);
    if (isSupportUnit(unit) && unit.attachedToUnitId === undefined) {
      warnings.push({
        kind: 'attachment-rule',
        datasheetName: unit.name,
        message: `${unit.name} is a Support unit and must be attached to a Bodyguard unit.`,
      });
    }
    if (unit.attachedToUnitId !== undefined) {
      const target = byId.get(unit.attachedToUnitId);
      if (target === undefined || target.missingDatasheet === true) {
        warnings.push({
          kind: 'attachment-rule',
          datasheetName: unit.name,
          message: `${unit.name} is attached to a unit that is no longer available.`,
        });
      } else if (role === null) {
        warnings.push({
          kind: 'attachment-rule',
          datasheetName: unit.name,
          message: `${unit.name} is not a Leader or Support unit and cannot attach to ${target.name}.`,
        });
      } else if (!isEligibleBodyguard(unit, target)) {
        warnings.push({
          kind: 'attachment-rule',
          datasheetName: unit.name,
          message: `${unit.name} cannot attach to ${target.name}.`,
        });
      }
    }

    const attached = getAttachedUnits(army, unit.id);
    const leaders = attached.all.filter((u) => getAttachmentRole(u) === 'leader');
    const supports = attached.all.filter((u) => getAttachmentRole(u) === 'support');
    if (leaders.length > 1) {
      warnings.push({
        kind: 'attachment-rule',
        datasheetName: unit.name,
        count: leaders.length,
        limit: 1,
        message: `${unit.name} has ${leaders.length} Leaders attached (limit is 1).`,
      });
    }
    if (supports.length > 1) {
      warnings.push({
        kind: 'attachment-rule',
        datasheetName: unit.name,
        count: supports.length,
        limit: 1,
        message: `${unit.name} has ${supports.length} Support units attached (limit is 1).`,
      });
    }

    const groupRootId =
      unit.attachedToUnitId !== undefined && byId.has(unit.attachedToUnitId)
        ? unit.attachedToUnitId
        : unit.id;
    if (!reportedEnhGroups.has(groupRootId)) {
      reportedEnhGroups.add(groupRootId);
      const groupEnhancements = getAttachedGroupEnhancements(army, groupRootId);
      if (groupEnhancements.length > 1) {
        const rootName = byId.get(groupRootId)?.name ?? unit.name;
        warnings.push({
          kind: 'attachment-rule',
          datasheetName: rootName,
          count: groupEnhancements.length,
          limit: 1,
          message: `${rootName}'s attached unit has ${groupEnhancements.length} enhancements (limit is 1).`,
        });
      }
    }
  }
};

const addAllyWarnings = (army: Army, warnings: ArmyCompositionWarning[]): void => {
  for (const unit of getArmyUnits(army)) {
    if (!unit || typeof unit !== 'object' || unit.missingDatasheet === true) continue;
    if (unit.isWarlord === true && unit.cannotBeWarlord === true) {
      warnings.push({
        kind: 'ally-rule',
        datasheetName: unit.name,
        message: `${unit.name} cannot be your Warlord.`,
      });
    }
    if (unit.enhancement !== undefined && unit.cannotTakeEnhancements === true) {
      warnings.push({
        kind: 'ally-rule',
        datasheetName: unit.name,
        message: `${unit.name} cannot take enhancements.`,
      });
    }
  }
};

/**
 * Pure, non-blocking 11th-edition composition warnings:
 * - Warlord presence (`no-characters`, `no-warlord-designated`)
 * - Army Faction keyword match (when `unit.factionKeywords` is populated)
 * - Detachment duplicates, `UNIQUE:` collisions, and DP overage (Incursion single-3DP allowed)
 * - Battle Size datasheet copy caps (`2/4/1` Incursion, `3/6/1` Strike Force, none Custom `> 2,000`)
 * - Enhancement caps (`2` Incursion, `4` Strike Force, none Custom `> 2,000`) with 2nd/3rd
 *   `(Upgrade)` exemption, plus duplicate / >3 / Epic Hero / non-Character violations
 * - Attachment rules (unattached Support, dangling/ineligible target, >1 Leader/Support, >1
 *   enhancement per attached unit group)
 * - Allied rules (`cannotBeWarlord`, `cannotTakeEnhancements`)
 * Omits 10th edition's `no-battleline` warning completely.
 */
export const get11thCompositionWarnings = (
  army: Army,
  detachmentMetaList: readonly DetachmentMeta[] = [],
  allowedFactionKeywords?: readonly string[]
): ArmyCompositionWarning[] => {
  const warnings: ArmyCompositionWarning[] = [];

  const armyForWarlord: Army = Array.isArray(army.characters) ? army : { ...army, characters: [] };
  const warlordStatus = getWarlordStatus(armyForWarlord);
  if (warlordStatus.state === 'no-characters') {
    warnings.push({
      kind: 'no-characters',
      message:
        'No Warlord designated. Add a Character unit to the Characters section — one of them will need to be your Warlord.',
    });
  } else if (warlordStatus.state === 'no-warlord-designated') {
    warnings.push({
      kind: 'no-warlord-designated',
      message:
        'No Warlord designated. Open a Character unit’s ⋮ menu and select "Make Warlord (HQ)" to designate one.',
    });
  }

  const allowedSet = new Set(
    (allowedFactionKeywords !== undefined && allowedFactionKeywords.length > 0
      ? allowedFactionKeywords
      : army.faction.trim() !== ''
        ? [army.faction]
        : []
    )
      .map((kw) => kw.trim().toLowerCase())
      .filter((kw) => kw !== '')
  );
  if (allowedSet.size > 0) {
    const alliedIds = new Set(
      (Array.isArray(army.alliedUnits) ? army.alliedUnits : [])
        .filter((u): u is Unit => Boolean(u) && typeof u === 'object')
        .map((u) => u.id)
    );
    for (const unit of getArmyUnits(army)) {
      if (!unit || typeof unit !== 'object' || unit.missingDatasheet === true) continue;
      if (alliedIds.has(unit.id)) continue;
      if (!Array.isArray(unit.factionKeywords) || unit.factionKeywords.length === 0) continue;
      const matches = unit.factionKeywords.some(
        (kw) => typeof kw === 'string' && allowedSet.has(kw.trim().toLowerCase())
      );
      if (!matches) {
        warnings.push({
          kind: 'faction-keyword',
          datasheetName: unit.name,
          message: `${unit.name} does not share the ${army.faction} Army Faction keyword.`,
        });
      }
    }
  }

  addDetachmentWarnings(army, detachmentMetaList, warnings);

  const copyCounts = count11thUnitCopies(army);
  if (copyCounts !== null) {
    const rules = resolveBattleSizeRules(army.battleSize, army.points);
    copyCounts.forEach(({ name, count, limit }) => {
      if (count > limit) {
        warnings.push({
          kind: 'datasheet-limit',
          datasheetName: name,
          count,
          limit,
          message: `${name}: ${count} copies in army (${rules.label} limit is ${limit}).`,
        });
      }
    });
  }

  addEnhancementWarnings(army, warnings);
  addAttachmentWarnings(army, warnings);
  addAllyWarnings(army, warnings);

  return warnings;
};
