/**
 * The edition's limits on allied units (`Unit.allyGroup`): the points of Unaligned Forces an army
 * of its size may hold, how many Titans, and no Titan beside an Unaligned unit. The refusals
 * (`armyLimits.ts`) and the warnings both come from `getAllyBreaches`, so they can't disagree.
 */
import type { AllyRules } from '../editions/types';
import type { Army, Unit } from '../types/army';
import { getArmyUnits } from './armyDefinitions';
import { getSafeUnitPoints, normalizeModelGroupComposition } from './unitUtils';

export interface AllyBreach {
  kind: 'unaligned-points' | 'titan-count' | 'titan-with-unaligned';
  /** How far the army goes, so a change that goes further can be told from one that does not. */
  size: number;
  message: string;
}

/**
 * The most points of Unaligned Forces an army with this points limit may hold. A limit that is not a
 * finite number gets the first row's cap, the smallest: the strict side. That includes Infinity,
 * which no army can have; the last row's `Infinity` only says it has no upper bound.
 */
export const getUnalignedPointsCap = (armyPoints: number, rules: AllyRules): number => {
  const caps = rules.unalignedPointsCaps;
  const row = Number.isFinite(armyPoints)
    ? (caps.find((cap) => armyPoints <= cap.armyPointsUpTo) ?? caps[caps.length - 1])
    : caps[0];
  return row.points;
};

const modelCount = (unit: Unit): number =>
  unit.modelGroups === undefined
    ? (unit.quantity ?? 1)
    : Object.values(normalizeModelGroupComposition(unit, unit.composition)).reduce(
        (sum, count) => sum + count,
        0
      );

/** Every ally limit `army` is over. */
export const getAllyBreaches = (army: Army, rules: AllyRules): AllyBreach[] => {
  const units: Unit[] = getArmyUnits(army).filter((unit) => Boolean(unit));
  const titans = units.filter((unit) => unit.allyGroup === 'titan');
  const unaligned = units.filter((unit) => unit.allyGroup === 'unaligned');
  const breaches: AllyBreach[] = [];

  const points = unaligned.reduce((sum, unit) => sum + getSafeUnitPoints(unit), 0);
  const cap = getUnalignedPointsCap(army.points, rules);
  if (points > cap) {
    breaches.push({
      kind: 'unaligned-points',
      size: points,
      message: `An army of this size can have no more than ${cap.toLocaleString('en-US')} points of Unaligned Forces.`,
    });
  }
  if (titans.length > rules.titans) {
    breaches.push({
      kind: 'titan-count',
      size: titans.length,
      message:
        rules.titans === 1
          ? 'An army can have only one Titan.'
          : `An army can have no more than ${rules.titans} Titans.`,
    });
  }
  if (titans.length > 0 && unaligned.length > 0) {
    breaches.push({
      kind: 'titan-with-unaligned',
      size: titans.length + unaligned.reduce((sum, unit) => sum + modelCount(unit), 0),
      message: "A Titan and Unaligned Forces can't be in the same army.",
    });
  }
  return breaches;
};

/**
 * The first limit `next` goes over, or further over than `current`, as a message; else null. Both are
 * measured at `next`'s points limit, so lowering it is never refused: it only brings the warning.
 */
export const getAllyGrowthError = (current: Army, next: Army, rules: AllyRules): string | null => {
  const before = new Map(
    getAllyBreaches({ ...current, points: next.points }, rules).map((b) => [b.kind, b.size])
  );
  const grown = getAllyBreaches(next, rules).find((b) => b.size > (before.get(b.kind) ?? 0));
  return grown === undefined ? null : grown.message;
};
