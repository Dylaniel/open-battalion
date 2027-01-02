// How often a swap may be made: each limit's number at a printed squad and its words, and how
// several combine (FORMAT.md "What each source says of a swap"). Pure.

import type { Composition, SquadSize } from './squads';
import type { Cap } from './printedRules';

export interface Squad {
  /** The squad's models. */
  size: number;
  /** Counts per model type id; null when the printed squad does not say which models it is. */
  composition: Composition | null;
}

export interface SwapLimit {
  /** Uses of the swap the limit allows in a squad, before the number of models is applied. */
  most: (squad: Squad) => number;
  words: string;
}

/** One way of making a swap: the model type it names, and limits that all apply. */
export interface Way {
  /** A model type, or those that share the name a sentence gives; null: any model of the unit. */
  modelId: string | string[] | null;
  limits: SwapLimit[];
}

export const countLimit = (n: number): SwapLimit => ({ most: () => n, words: `at most ${n}` });

export const ratioLimit = (n: number, per: number): SwapLimit => ({
  most: ({ size }) => Math.floor(size / per) * n,
  words: `${n} for every ${per} models`,
});

/** A printed sentence's limit; none when it allows any number. */
export function capLimits(cap: Cap): SwapLimit[] {
  if (cap.kind === 'free') return [];
  return [cap.kind === 'count' ? countLimit(cap.n) : ratioLimit(cap.n, cap.per)];
}

/** The models of a printed squad, read from its text when the composition is unknown. */
function sizeOf({ printed, composition }: SquadSize): number | null {
  if (composition) return Object.values(composition).reduce((a, b) => a + b, 0);
  const counts = printed.split(/,(?: and )?| and /i).map((part) => /^\s*(\d+) /.exec(part)?.[1]);
  return counts.every((n) => n !== undefined) ? counts.reduce((a, n) => a + Number(n), 0) : null;
}

/** The printed squads whose number of models is known. */
export function squadsOf(sizes: SquadSize[]): Squad[] {
  return sizes.flatMap((squad) => {
    const size = sizeOf(squad);
    return size === null ? [] : [{ size, composition: squad.composition }];
  });
}

/** The squad's models of the types; all its models for none named, or when it does not say. */
export const modelsOf = ({ size, composition }: Squad, modelId: Way['modelId']): number =>
  modelId === null || !composition
    ? size
    : [modelId].flat().reduce((sum, id) => sum + (composition[id] ?? 0), 0);

/** The most uses one way allows: its tightest limit, never above the models that can use it. */
export const mostOfWay = ({ modelId, limits }: Way, squad: Squad): number =>
  Math.min(modelsOf(squad, modelId), ...limits.map((limit) => limit.most(squad)));

/**
 * A limit representing the sum of multiple distinct swap allowances of one source.
 * Simplifies pure count limits (`at most 1` + `at most 1` → `at most 2`) and same-step ratio
 * limits (`1 for every 5 models` + `1 for every 5 models` → `2 for every 5 models`).
 */
export function sumLimits(parts: SwapLimit[][]): SwapLimit[] {
  const active = parts.filter((limits) => limits.length > 0);
  if (active.length === 0) return [];
  if (active.length === 1) return active[0];
  const most = (squad: Squad): number =>
    active.reduce(
      (total, limits) => total + Math.min(...limits.map((limit) => limit.most(squad))),
      0
    );
  const perLimitWords = active.map((limits) =>
    Array.from(new Set(limits.map((l) => l.words))).join(' and ')
  );
  const counts = perLimitWords.map((w) => /^at most (\d+)$/.exec(w)?.[1]);
  if (counts.every((c): c is string => c !== undefined)) {
    return [countLimit(counts.reduce((sum, c) => sum + Number(c), 0))];
  }
  const ratios = perLimitWords.map((w) => /^(\d+) for every (\d+) models$/.exec(w));
  if (
    ratios.every((r): r is RegExpExecArray => r !== null) &&
    new Set(ratios.map((r) => r[2])).size === 1
  ) {
    const totalN = ratios.reduce((sum, r) => sum + Number(r[1]), 0);
    return [ratioLimit(totalN, Number(ratios[0][2]))];
  }
  return [{ most, words: perLimitWords.join(' + ') }];
}

/** With several ways to make a swap, the largest of them. */
export const mostAt = (ways: Way[], squad: Squad): number =>
  Math.max(...ways.map((way) => mostOfWay(way, squad)));

/** The limit of the most generous way, in words. */
export function describeWays(ways: Way[], squads: Squad[]): string {
  const total = (way: Way): number => squads.reduce((sum, squad) => sum + mostOfWay(way, squad), 0);
  const best = ways.reduce((a, b) => (total(b) > total(a) ? b : a));
  if (!best.limits.length) return 'no limit';
  // One limit that gives the combined number everywhere stands for all of them.
  const alone = squads.length
    ? best.limits.find((limit) =>
        squads.every(
          (squad) =>
            mostOfWay({ modelId: best.modelId, limits: [limit] }, squad) === mostOfWay(best, squad)
        )
      )
    : undefined;
  return Array.from(new Set((alone ? [alone] : best.limits).map((l) => l.words))).join(' and ');
}
