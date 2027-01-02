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

/**
 * Whether `candidateName` may be added to `selected` (owner decision 2026-12-24: limits refuse,
 * they don't warn). Refuses blank names, duplicates, `UNIQUE:` tag collisions, and DP overages
 * except a single 3DP detachment at Incursion.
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
  if (selected.includes(candidateName)) {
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
