/**
 * Limits shared over several model groups or options (task 21.11): "at most two of these weapons
 * in the unit, whichever model carries them", "at least five of these two kinds of model
 * together". Read from `Unit.sharedLimits`: `count` is summed over the unit's state and `min` /
 * `max` are taken through their `limitModifiers`, as every other limit is (`wargearLimits.ts`).
 * The wargear read is the effective one, derived defaults included. A unit with no shared limit
 * returns at once. Imports only types and `wargearLimits.ts`.
 *
 * The app stores counts, not which model holds what, so a shared limit says nothing about a
 * single model.
 */

import type { LimitWhen, SharedLimit, Unit } from '@/types/army';
import { countOf, effectiveLimit, limitEnvOf } from './wargearLimits';
import type { LimitContext } from './wargearLimits';

type SharedSheet = Pick<Unit, 'modelGroups' | 'sharedLimits'>;

const testsModelsOnly = (when: LimitWhen): boolean => {
  if ('all' in when) return when.all.every(testsModelsOnly);
  if ('any' in when) return when.any.every(testsModelsOnly);
  return when.count.kind === 'models';
};

/** Whether the limit's count and bounds read model counts only, so that no pick can move them. */
export const readsModelsOnly = (limit: SharedLimit): boolean =>
  limit.count.every((count) => count.kind === 'models') &&
  (limit.limitModifiers ?? []).every(
    ({ perCount, when }) =>
      (perCount === undefined || perCount.kind === 'models') &&
      (when === undefined || testsModelsOnly(when))
  );

/** One shared limit in a state of the unit. */
export interface SharedLimitState {
  id: string;
  name: string;
  count: number;
  /** The fewest and the most allowed now (`null`: none). */
  min: number | null;
  max: number | null;
}

/** A shared limit that the state is outside of, and the limit it breaks. */
export interface SharedBreach {
  kind: 'sharedOver' | 'sharedUnder';
  limitId: string;
  name: string;
  count: number;
  limit: number;
}

export const evaluateSharedLimits = (unit: SharedSheet, ctx: LimitContext): SharedLimitState[] => {
  if (unit.sharedLimits === undefined || unit.sharedLimits.length === 0) return [];
  const env = limitEnvOf(unit, ctx);
  return unit.sharedLimits.map((shared) => ({
    id: shared.id,
    name: shared.name,
    count: shared.count.reduce((sum, count) => sum + countOf(count, env), 0),
    min: effectiveLimit(shared.min, shared.limitModifiers, 'min', env),
    max: effectiveLimit(shared.max, shared.limitModifiers, 'max', env),
  }));
};

/** The shared limits the state is over or under, in data order; one entry per limit and side. */
export const findSharedBreaches = (unit: SharedSheet, ctx: LimitContext): SharedBreach[] => {
  const breaches: SharedBreach[] = [];
  evaluateSharedLimits(unit, ctx).forEach(({ id, name, count, min, max }) => {
    if (max !== null && count > max) {
      breaches.push({ kind: 'sharedOver', limitId: id, name, count, limit: max });
    }
    if (min !== null && count < min) {
      breaches.push({ kind: 'sharedUnder', limitId: id, name, count, limit: min });
    }
  });
  return breaches;
};

/** The warning for a breach, worded as the unit-wide option cap's is. */
export const formatSharedBreach = (b: SharedBreach): string =>
  b.kind === 'sharedOver'
    ? `${b.name}: ${b.count} in the unit, over its limit of ${b.limit} per unit`
    : `${b.name}: ${b.count} in the unit, below its minimum of ${b.limit}`;

/**
 * Whether `after` is over a shared maximum that `before` was not over, or further over it. A
 * shared minimum is never a reason to refuse a pick here.
 */
export const growsSharedOver = (
  unit: SharedSheet,
  before: LimitContext,
  after: LimitContext
): boolean => {
  if (unit.sharedLimits === undefined || unit.sharedLimits.length === 0) return false;
  const excess = (ctx: LimitContext): Map<string, number> =>
    new Map(
      findSharedBreaches(unit, ctx)
        .filter((b) => b.kind === 'sharedOver')
        .map((b) => [b.limitId, b.count - b.limit])
    );
  const was = excess(before);
  return Array.from(excess(after)).some(([id, over]) => over > (was.get(id) ?? 0));
};
