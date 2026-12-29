/**
 * BSData's `add error` messages read as caps (task 21.13). A message forbids a state: "more than K
 * of X, while the unit has fewer than N models". Its condition is read as alternatives, each a cap
 * of K on X under the other tests. `sharedLimits.ts` turns the caps into one shared limit over
 * whatever X is: picks, carried items or whole models. No side effects.
 */

import type { LimitWhen } from '../../src/types/army';
import { attr, toNumber } from './common';
import type { XmlNode } from './common';
import type { CondTree } from './limits';

/** One alternative: at most `max` of the entry while every test of `when` holds. */
export interface CapStep {
  max: number;
  when: XmlNode[];
}

export interface ErrorCap {
  /** The BSData id of what is counted. */
  childId: string;
  steps: CapStep[];
}

/** The alternatives of a condition: each a list of tests that must all hold. */
const alternatives = (tree: CondTree): XmlNode[][] => {
  if ('test' in tree) return [[tree.test]];
  if ('any' in tree) return tree.any.flatMap(alternatives);
  return tree.all.reduce<XmlNode[][]>(
    (held, part) =>
      alternatives(part).flatMap((next) => held.map((list) => [...list, ...next])),
    [[]]
  );
};

/**
 * The most of the counted entry a test leaves. "Exactly K" is "more than K - 1" only where K is
 * all there can be (`mostOf`).
 */
const capOf = (
  test: XmlNode,
  mostOf: (childId: string) => number,
  scopeOk: (scope: string | undefined) => boolean
): number | undefined => {
  const type = attr(test, 'type');
  const value = toNumber(attr(test, 'value'));
  if (value === undefined || attr(test, 'field') !== 'selections') return undefined;
  if (!scopeOk(attr(test, 'scope'))) return undefined;
  if (type === 'greaterThan') return value;
  if (type === 'atLeast' && value >= 1) return value - 1;
  if (type === 'equalTo' && value >= 1 && mostOf(attr(test, 'childId') ?? '') === value) {
    return value - 1;
  }
  return undefined;
};

/** A test of the unit's size, or of any models: a condition of a cap, never what it counts. */
const countsAnyModel = (test: XmlNode): boolean => attr(test, 'childId') === 'model';

/**
 * The caps a condition states, or `undefined` when it is no such rule: every alternative must
 * count the same one entry. Beside it, tests of the unit's size and "holds at least one of"
 * another entry are the cap's condition; two "at least one of" are a rule about mixing, not a cap.
 */
export const errorCapOf = (
  tree: CondTree | undefined,
  mostOf: (childId: string) => number,
  scopeOk: (scope: string | undefined) => boolean = () => true,
  countsModels: (test: XmlNode) => boolean = countsAnyModel
): ErrorCap | undefined => {
  if (tree === undefined) return undefined;
  let childId: string | undefined;
  const steps: CapStep[] = [];
  for (const tests of alternatives(tree)) {
    const items = tests.filter((t) => !countsAnyModel(t));
    const above = items.filter((t) => (capOf(t, mostOf, scopeOk) ?? 0) >= 1);
    const nonUpperModel = items.filter(
      (t) => !(countsModels(t) && (attr(t, 'type') === 'lessThan' || attr(t, 'type') === 'atMost'))
    );
    const counted =
      items.length === 1
        ? items[0]
        : nonUpperModel.length === 1
          ? nonUpperModel[0]
          : above.length === 1
            ? above[0]
            : undefined;
    if (counted === undefined) return undefined;
    const rest = tests.filter((t) => t !== counted);
    if (
      rest.some(
        (t) => !countsModels(t) && !(attr(t, 'type') === 'atLeast' && attr(t, 'value') === '1')
      )
    ) {
      return undefined;
    }
    const max = capOf(counted, mostOf, scopeOk);
    const id = attr(counted, 'childId');
    if (max === undefined || id === undefined) return undefined;
    if (childId !== undefined && childId !== id) return undefined;
    childId = id;
    steps.push({ max, when: rest });
  }
  return childId === undefined ? undefined : { childId, steps };
};

/**
 * The caps as a base and `set` steps. The loosest step comes first, so that where several hold the
 * tightest is the one left standing.
 */
export const capModifiers = (
  steps: readonly { max: number; when?: LimitWhen }[]
): { max?: number; modifiers: { field: 'max'; op: 'set'; value: number; when: LimitWhen }[] } => {
  const flat = steps.filter((s) => s.when === undefined).map((s) => s.max);
  const max = flat.length === 0 ? undefined : Math.min(...flat);
  const modifiers = steps
    .flatMap((s) =>
      s.when === undefined || (max !== undefined && s.max >= max)
        ? []
        : [{ field: 'max' as const, op: 'set' as const, value: s.max, when: s.when }]
    )
    .sort((a, b) => b.value - a.value);
  return { max, modifiers };
};
