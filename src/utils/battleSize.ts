import type { Army, BattleSize, DetachmentMeta } from '../types/army';

/**
 * Pure 11th-edition Battle Size, Detachment Points (DP) budget, and multi-detachment legality
 * helpers. Leaf module: never imports `editions/registry.ts` so there are no import cycles.
 */

export interface BattleSizePreset {
  readonly id: BattleSize;
  readonly label: string;
  readonly points: number | null;
}

export const BATTLE_SIZE_PRESETS: readonly BattleSizePreset[] = [
  { id: 'incursion', label: 'Incursion', points: 1000 },
  { id: 'strike-force', label: 'Strike Force', points: 2000 },
  { id: 'custom', label: 'Custom', points: null },
];

export interface BattleSizeRules {
  readonly id: 'incursion' | 'strike-force' | 'custom-unbounded';
  readonly label: string;
  readonly points: number | null;
  readonly dpBudget: number | null;
  readonly allowSingle3Dp: boolean;
  readonly enhancementLimit: number | null;
  readonly unitLimit: number | null;
  readonly battlelineOrTransportLimit: number | null;
  readonly epicHeroLimit: number | null;
}

const INCURSION_RULES: BattleSizeRules = {
  id: 'incursion',
  label: 'Incursion',
  points: 1000,
  dpBudget: 2,
  allowSingle3Dp: true,
  enhancementLimit: 2,
  unitLimit: 2,
  battlelineOrTransportLimit: 4,
  epicHeroLimit: 1,
};

const STRIKE_FORCE_RULES: BattleSizeRules = {
  id: 'strike-force',
  label: 'Strike Force',
  points: 2000,
  dpBudget: 3,
  allowSingle3Dp: false,
  enhancementLimit: 4,
  unitLimit: 3,
  battlelineOrTransportLimit: 6,
  epicHeroLimit: 1,
};

/** Custom games above 2,000 pts have no DP, enhancement or copy limits (owner decision 2026-12-21). */
const CUSTOM_UNBOUNDED_RULES: BattleSizeRules = {
  id: 'custom-unbounded',
  label: 'Custom',
  points: null,
  dpBudget: null,
  allowSingle3Dp: false,
  enhancementLimit: null,
  unitLimit: null,
  battlelineOrTransportLimit: null,
  epicHeroLimit: null,
};

/** Resolves the ruleset caps for a battle size preset and optional army points limit. */
export const resolveBattleSizeRules = (
  battleSize?: BattleSize,
  points?: number
): BattleSizeRules => {
  if (battleSize === 'incursion') return INCURSION_RULES;
  if (battleSize === 'strike-force') return STRIKE_FORCE_RULES;
  if (points === undefined) {
    return battleSize === 'custom' ? CUSTOM_UNBOUNDED_RULES : STRIKE_FORCE_RULES;
  }
  if (!Number.isFinite(points) || points > 2000) return CUSTOM_UNBOUNDED_RULES;
  return points <= 1000 ? INCURSION_RULES : STRIKE_FORCE_RULES;
};

/** The DP budget for a battle size and points limit, or `null` when unlimited (custom > 2,000). */
export const getDpBudget = (battleSize?: BattleSize, points?: number): number | null =>
  resolveBattleSizeRules(battleSize, points).dpBudget;

/** Finds metadata for a detachment name (exact match, then case-insensitive). */
export const findDetachmentMeta = (
  name: string,
  metaList: readonly DetachmentMeta[]
): DetachmentMeta | undefined => {
  const exact = metaList.find((meta) => meta.name === name);
  if (exact !== undefined) return exact;
  const lower = name.toLowerCase();
  return metaList.find((meta) => meta.name.toLowerCase() === lower);
};

/** Total DP spent by the selected detachments according to `metaList`. */
export const getDetachmentDpUsed = (
  selected: readonly string[],
  metaList: readonly DetachmentMeta[]
): number =>
  selected.reduce((sum, name) => sum + (findDetachmentMeta(name, metaList)?.dpCost ?? 0), 0);

/** True when a single 3DP detachment is selected under Incursion's 2DP budget exception (`25.04`). */
export const isIncursionSingle3Dp = (
  selected: readonly string[],
  metaList: readonly DetachmentMeta[],
  battleSize?: BattleSize,
  points?: number
): boolean => {
  const rules = resolveBattleSizeRules(battleSize, points);
  if (!rules.allowSingle3Dp || selected.length !== 1) return false;
  return findDetachmentMeta(selected[0], metaList)?.dpCost === 3;
};

export interface CanAddDetachmentResult {
  allowed: boolean;
  reason: string | null;
}

/** True when `candidateName` already appears in `selected` (case-insensitive). */
const hasDuplicateName = (selected: readonly string[], candidateName: string): boolean => {
  const lower = candidateName.toLowerCase();
  return selected.some((name) => name.toLowerCase() === lower);
};

/**
 * Whether `candidateName` may be added to `selected` (owner decision 2026-12-24: limits refuse,
 * they don't warn). Refuses blank names, duplicates (case-insensitive), `UNIQUE:` tag collisions,
 * and DP overages except a single 3DP detachment at Incursion.
 */
export const canAddDetachment = (
  selected: readonly string[],
  candidateName: string,
  metaList: readonly DetachmentMeta[],
  battleSize?: BattleSize,
  points?: number
): CanAddDetachmentResult => {
  if (candidateName.trim() === '') {
    return { allowed: false, reason: 'Select a detachment.' };
  }
  if (hasDuplicateName(selected, candidateName)) {
    return { allowed: false, reason: `${candidateName} is already selected.` };
  }
  const candidateMeta = findDetachmentMeta(candidateName, metaList);
  if (candidateMeta !== undefined && candidateMeta.uniqueTags.length > 0) {
    const candidateTags = new Set(candidateMeta.uniqueTags.map((tag) => tag.toUpperCase()));
    for (const existingName of selected) {
      const existingMeta = findDetachmentMeta(existingName, metaList);
      if (existingMeta === undefined) continue;
      const shared = existingMeta.uniqueTags.find((tag) => candidateTags.has(tag.toUpperCase()));
      if (shared !== undefined) {
        return {
          allowed: false,
          reason: `Conflicts with ${existingName} (UNIQUE: ${shared}).`,
        };
      }
    }
  }
  const budget = getDpBudget(battleSize, points);
  if (budget !== null) {
    const nextSelected = [...selected, candidateName];
    const nextDp = getDetachmentDpUsed(nextSelected, metaList);
    if (nextDp > budget && !isIncursionSingle3Dp(nextSelected, metaList, battleSize, points)) {
      return {
        allowed: false,
        reason: `Requires ${nextDp} DP, exceeding the ${budget} DP budget.`,
      };
    }
  }
  return { allowed: true, reason: null };
};

/** Selection + battle-size inputs checked for detachment legality. */
export interface DetachmentSelectionState {
  readonly detachments: readonly string[];
  readonly battleSize?: BattleSize;
  readonly points?: number;
}

interface DetachmentBreaches {
  duplicateCount: number;
  duplicateName: string | null;
  uniqueCount: number;
  uniquePair: { first: string; second: string; tag: string } | null;
  dpUsed: number;
  dpBudget: number | null;
  dpOverage: number;
}

const measureDetachmentBreaches = (
  selected: readonly string[],
  metaList: readonly DetachmentMeta[],
  battleSize?: BattleSize,
  points?: number
): DetachmentBreaches => {
  const seen = new Set<string>();
  let duplicateCount = 0;
  let duplicateName: string | null = null;
  let uniqueCount = 0;
  let uniquePair: { first: string; second: string; tag: string } | null = null;

  for (let i = 0; i < selected.length; i += 1) {
    const name = selected[i];
    const lower = name.toLowerCase();
    if (seen.has(lower)) {
      duplicateCount += 1;
      duplicateName ??= name;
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
        uniqueCount += 1;
        uniquePair ??= { first: name, second: otherName, tag: shared };
      }
    }
  }

  const dpUsed = getDetachmentDpUsed(selected, metaList);
  const dpBudget = getDpBudget(battleSize, points);
  const dpOverage =
    dpBudget !== null &&
    dpUsed > dpBudget &&
    !isIncursionSingle3Dp(selected, metaList, battleSize, points)
      ? dpUsed - dpBudget
      : 0;
  return { duplicateCount, duplicateName, uniqueCount, uniquePair, dpUsed, dpBudget, dpOverage };
};

const formatBreachError = (breaches: DetachmentBreaches): string | null => {
  if (breaches.duplicateName !== null) {
    return `${breaches.duplicateName} is selected more than once.`;
  }
  if (breaches.uniquePair !== null) {
    const { first, second, tag } = breaches.uniquePair;
    return `Conflicts between ${first} and ${second} (UNIQUE: ${tag}).`;
  }
  if (breaches.dpOverage > 0 && breaches.dpBudget !== null) {
    return `Selected detachments require ${breaches.dpUsed} DP, exceeding the ${breaches.dpBudget} DP budget.`;
  }
  return null;
};

/**
 * Refuses duplicate detachments (case-insensitive), `UNIQUE:` tag collisions, and DP overages
 * (except a single 3DP detachment at Incursion; no DP limit on custom `> 2,000` pts).
 */
export const getDetachmentBudgetError = (
  selected: readonly string[],
  metaList: readonly DetachmentMeta[],
  battleSize?: BattleSize,
  points?: number
): string | null =>
  formatBreachError(measureDetachmentBreaches(selected, metaList, battleSize, points));

/**
 * Edit variant of `getDetachmentBudgetError`: refuses an edit only when it introduces or worsens
 * duplicates, `UNIQUE:` collisions, or DP overage compared to the previously saved army.
 */
export const getDetachmentEditError = (
  previous: DetachmentSelectionState,
  next: DetachmentSelectionState,
  nextMetaList: readonly DetachmentMeta[],
  previousMetaList: readonly DetachmentMeta[] = nextMetaList
): string | null => {
  const prevB = measureDetachmentBreaches(
    previous.detachments,
    previousMetaList,
    previous.battleSize,
    previous.points
  );
  const nextB = measureDetachmentBreaches(
    next.detachments,
    nextMetaList,
    next.battleSize,
    next.points
  );
  if (nextB.duplicateCount > prevB.duplicateCount && nextB.duplicateName !== null) {
    return `${nextB.duplicateName} is selected more than once.`;
  }
  if (nextB.uniqueCount > prevB.uniqueCount && nextB.uniquePair !== null) {
    const { first, second, tag } = nextB.uniquePair;
    return `Conflicts between ${first} and ${second} (UNIQUE: ${tag}).`;
  }
  if (nextB.dpOverage > prevB.dpOverage && nextB.dpBudget !== null) {
    return `Selected detachments require ${nextB.dpUsed} DP, exceeding the ${nextB.dpBudget} DP budget.`;
  }
  return null;
};

/** Compact DP counter label for the detachment picker. */
export const formatDpStatus = (
  selected: readonly string[],
  metaList: readonly DetachmentMeta[],
  battleSize?: BattleSize,
  points?: number
): string => {
  const used = getDetachmentDpUsed(selected, metaList);
  const budget = getDpBudget(battleSize, points);
  if (budget === null) return `${used} DP (no limit)`;
  if (isIncursionSingle3Dp(selected, metaList, battleSize, points)) {
    return `${used} / ${budget} DP (single 3DP allowed)`;
  }
  return `${used} / ${budget} DP`;
};

/** Comma-separated detachment list for army cards and header cards. */
export const formatDetachmentSummary = (army: Pick<Army, 'detachment' | 'detachments'>): string => {
  const list =
    Array.isArray(army.detachments) && army.detachments.length > 0
      ? army.detachments
      : army.detachment
        ? [army.detachment]
        : [];
  return list.join(', ');
};

/** Display label for a stored battle size preset, if present. */
export const formatBattleSizeLabel = (battleSize?: BattleSize): string | null => {
  if (battleSize === undefined) return null;
  return BATTLE_SIZE_PRESETS.find((preset) => preset.id === battleSize)?.label ?? null;
};
