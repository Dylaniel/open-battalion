/**
 * The edition's limits on allied units (`Unit.allyGroup` and `AllyRules.factionAllyCaps`):
 * Unaligned Forces points cap by army size, Titan count, no Titan beside an Unaligned unit, and
 * faction-specific allied points caps. The refusals (`armyLimits.ts`) and the warnings both come
 * from `getAllyBreaches`, so they can't disagree.
 */
import type { AllyPointsCap, AllyRules, FactionAllyCap } from '../editions/types';
import type { Army, Unit } from '../types/army';
import { getArmyUnits } from './armyDefinitions';
import { normalizeName } from './unitCopyLimits';
import { getSafeUnitPoints, normalizeModelGroupComposition } from './unitUtils';

export interface AllyBreach {
  kind: 'unaligned-points' | 'titan-count' | 'titan-with-unaligned' | 'faction-ally-points';
  /** Distinguishes multiple `faction-ally-points` rules when comparing growth. */
  key?: string;
  /** How far the army goes, so a change that goes further can be told from one that does not. */
  size: number;
  message: string;
}

/**
 * The first bracket cap holding `armyPoints`. A limit that is not a finite number gets the first
 * row's cap, the smallest: the strict side. That includes Infinity, which no army can have; the
 * last row's `Infinity` only says it has no upper bound.
 */
const getPointsCap = (armyPoints: number, caps: readonly AllyPointsCap[]): number => {
  const row = Number.isFinite(armyPoints)
    ? (caps.find((cap) => armyPoints <= cap.armyPointsUpTo) ?? caps[caps.length - 1])
    : caps[0];
  return row.points;
};

/** The most points of Unaligned Forces an army with this points limit may hold. */
export const getUnalignedPointsCap = (armyPoints: number, rules: AllyRules): number =>
  getPointsCap(armyPoints, rules.unalignedPointsCaps);

interface CompiledFactionAllyCap {
  readonly key: string;
  readonly label: string;
  readonly pointsCaps: readonly AllyPointsCap[];
  readonly unitKeys: Readonly<Record<string, true>>;
}

const factionCapCache = new WeakMap<
  AllyRules,
  Readonly<Record<string, readonly CompiledFactionAllyCap[]>>
>();

const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

const getFactionAllyLookup = (
  rules: AllyRules
): Readonly<Record<string, readonly CompiledFactionAllyCap[]>> => {
  const cached = factionCapCache.get(rules);
  if (cached !== undefined) return cached;

  const byFaction: Record<string, CompiledFactionAllyCap[]> = Object.create(null) as Record<
    string,
    CompiledFactionAllyCap[]
  >;
  (rules.factionAllyCaps ?? []).forEach((entry: FactionAllyCap, index: number) => {
    const factionKey = normalizeName(entry.faction);
    const unitKeys: Record<string, true> = Object.create(null) as Record<string, true>;
    for (const name of entry.units) {
      unitKeys[normalizeName(name)] = true;
    }
    const compiled: CompiledFactionAllyCap = {
      key: `faction-ally-points:${index}`,
      label: entry.label,
      pointsCaps: entry.pointsCaps,
      unitKeys,
    };
    if (!hasOwn(byFaction, factionKey)) byFaction[factionKey] = [];
    byFaction[factionKey].push(compiled);
  });
  factionCapCache.set(rules, byFaction);
  return byFaction;
};

const breachKey = (breach: AllyBreach): string => breach.key ?? breach.kind;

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

  if (typeof army.faction === 'string' && (rules.factionAllyCaps?.length ?? 0) > 0) {
    const byFaction = getFactionAllyLookup(rules);
    const factionKey = normalizeName(army.faction);
    if (hasOwn(byFaction, factionKey)) {
      for (const rule of byFaction[factionKey]) {
        const allyPoints = units.reduce((sum, unit) => {
          if (typeof unit.name !== 'string') return sum;
          const unitKey = normalizeName(unit.name);
          return hasOwn(rule.unitKeys, unitKey) ? sum + getSafeUnitPoints(unit) : sum;
        }, 0);
        const allyCap = getPointsCap(army.points, rule.pointsCaps);
        if (allyPoints > allyCap) {
          breaches.push({
            kind: 'faction-ally-points',
            key: rule.key,
            size: allyPoints,
            message: `An army of this size can have no more than ${allyCap.toLocaleString('en-US')} points of ${rule.label}.`,
          });
        }
      }
    }
  }

  return breaches;
};

/**
 * The first limit `next` goes over, or further over than `current`, as a message; else null. Both are
 * measured at `next`'s points limit, so lowering it is never refused: it only brings the warning.
 */
export const getAllyGrowthError = (current: Army, next: Army, rules: AllyRules): string | null => {
  const before = new Map(
    getAllyBreaches({ ...current, points: next.points }, rules).map((b) => [breachKey(b), b.size])
  );
  const grown = getAllyBreaches(next, rules).find((b) => b.size > (before.get(breachKey(b)) ?? 0));
  return grown === undefined ? null : grown.message;
};
