/**
 * What a click takes away (task 21.93), for the type layer (`typeWargear.ts`, `unitTypeWargear.ts`):
 *
 * - **Which model leaves** on a header "-" (owner decision 2026-12-29, `leavingModels`): the app
 *   stores counts, not models, so every model that could leave is listed (a member, and the picks
 *   that model holds), best first: the model holding the weapon most models of the type have,
 *   chosen or standard; on a tie a standard weapon before a chosen one, then data order, last
 *   first. A weapon every model carries (`fixed`) tells nothing apart. The caller takes the first
 *   that breaks no limit, so a limited weapon's model leaves only when the others would.
 * - **What else has to come off** (`trimExcess`): one pick at a time (a model picks or a unit-level
 *   one; where a variant member is over, one of its models goes back to the base), only what
 *   brings down the excess the click made, last in data order first. An excess the state already
 *   had stays.
 * - **What to name** (`lostNames`): the chosen weapons and picks that are gone.
 *
 * Pure, no React.
 */

import type { ModelGroup, Unit } from '@/types/army';
import { itemKeyOf } from './itemPrice';
import { getBaseMember, getMemberPriority, getModelTypes } from './modelTypes';
import type { ModelType } from './modelTypes';
import { collectFindings, excessAdded } from './typeFindings';
import type { Finding } from './typeFindings';
import { buildItems, countItem } from './typeItems';
import type { ItemModel } from './typeItems';
import type { TypeState } from './typeWargear';
import { effectiveUnitWargear } from './unitGear';
import { applyModelGroupDelta, moveModel } from './unitUtils';
import {
  countAt,
  derivedDefaults,
  effectiveWargear,
  modelsOf,
  orderedGroups,
  shiftStartPicks,
} from './wargearSelection';
import type { WargearCounts } from './wargearSelection';

/** Most loadouts listed per member, and most copies one model holds of one choice group. */
const HOLDING_CAP = 60;
const SLOT_CAP = 3;

const asUnit = (unit: Unit, s: TypeState): Unit => ({
  ...unit,
  composition: s.composition,
  wargear: s.wargear,
});

/** `picks` with `delta` added to one option's count; empty groups and an empty record are left out. */
const bumped = (
  picks: WargearCounts | undefined,
  groupId: string,
  optionId: string,
  delta: number
): WargearCounts | undefined => {
  const group = { ...(picks?.[groupId] ?? {}) };
  const count = countAt(picks, groupId, optionId) + delta;
  if (count > 0) group[optionId] = count;
  else delete group[optionId];
  const next: WargearCounts = { ...(picks ?? {}), [groupId]: group };
  if (Object.keys(group).length === 0) delete next[groupId];
  return Object.keys(next).length > 0 ? next : undefined;
};

/** The items a newly added model of the base member has: they are standard, the rest is chosen. */
const standardKeys = (unit: Unit, type: ModelType, items: ItemModel[]): Set<string> => {
  const base = getBaseMember(unit, type);
  return new Set(
    items
      .filter(
        (item) =>
          item.equippedBy.includes(base) ||
          item.labelOf === base ||
          item.options.some(({ member, option }) => {
            const group = member.wargearGroups?.find((g) => g.id === option.groupId);
            return (
              member === base &&
              group !== undefined &&
              (group.defaultOptionIds.includes(option.id) ||
                group.startOptionIds?.includes(option.id) === true)
            );
          })
      )
      .map((item) => item.key)
  );
};

/** One way a model of a member can be armed: the picks that are its own, and every option it holds. */
interface Holding {
  taken: string[];
  held: Set<string>;
}

/** Every selection of up to `slots` picks out of the stored counts, the fewest first. */
const picksOfOne = (stored: [string, number][], slots: number): string[][] => {
  let result: string[][] = [[]];
  stored.forEach(([id, count]) => {
    result = result.flatMap((chosen) => {
      const more: string[][] = [chosen];
      for (let n = 1; n <= Math.min(count, slots - chosen.length); n += 1) {
        more.push(chosen.concat(Array<string>(n).fill(id)));
      }
      return more;
    });
  });
  return result.sort((a, b) => a.length - b.length);
};

const holdingsOf = (
  member: ModelGroup,
  picks: WargearCounts | undefined,
  defaults: WargearCounts
): Holding[] => {
  let holdings: Holding[] = [{ taken: [], held: new Set<string>() }];
  const add = (optionIds: string[], slots: number, fallback: string[], parent?: string): void => {
    const stored = optionIds
      .map((id): [string, number] => [id, countAt(picks, member.id, id)])
      .filter(([, count]) => count > 0);
    holdings = holdings
      .flatMap((h) => {
        if (parent !== undefined && !h.held.has(parent)) return [h];
        return picksOfOne(stored, slots).map((chosen) => ({
          taken: h.taken.concat(chosen),
          held: new Set(Array.from(h.held).concat(chosen, chosen.length < slots ? fallback : [])),
        }));
      })
      .slice(0, HOLDING_CAP);
  };
  const grouped = new Set<string>();
  orderedGroups(member).forEach((group) => {
    const options = member.availableOptions.filter((o) => o.groupId === group.id);
    options.forEach((o) => grouped.add(o.id));
    add(
      options.map((o) => o.id),
      group.perModels ? 1 : Math.min(Math.max(group.max ?? 1, 1), SLOT_CAP),
      group.defaultOptionIds.filter((id) => countAt(defaults, member.id, id) > 0),
      group.parentOptionId
    );
  });
  member.availableOptions.forEach((o) => {
    if (!grouped.has(o.id)) add([o.id], 1, []);
  });
  return holdings;
};

/** How one weapon ranks: more models first, then standard before chosen, then later in the data. */
interface Weight {
  count: number;
  chosen: number;
  index: number;
}

const compareWeights = (a: Weight, b: Weight): number =>
  b.count - a.count || a.chosen - b.chosen || b.index - a.index;

/** Models compared by their most common weapon, then the next; then the fewer chosen weapons. */
const compareModels = (a: Weight[], b: Weight[]): number => {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    const order = compareWeights(a[i], b[i]);
    if (order !== 0) return order;
  }
  const chosen = (w: Weight[]): number => w.reduce((sum, x) => sum + x.chosen, 0);
  return chosen(a) - chosen(b) || a.length - b.length;
};

/** A model that could leave on a "-": its member, and the state without it. */
export interface LeavingModel {
  member: ModelGroup;
  state: TypeState;
}

/** Every model of the type that could leave, the one to take first. */
export const leavingModels = (
  unit: Unit,
  type: ModelType,
  items: ItemModel[],
  start: TypeState
): LeavingModel[] => {
  const effective = effectiveWargear(unit, start.composition, start.wargear);
  const defaults = derivedDefaults(unit, start.composition, start.wargear);
  const standard = standardKeys(unit, type, items);
  const weights = items.map((item, index) => ({
    count: item.itemClass === 'fixed' ? 0 : countItem(item, start.composition, effective),
    chosen: standard.has(item.key) ? 0 : 1,
    index,
  }));
  const found: (LeavingModel & { rank: Weight[] })[] = [];
  const seen = new Set<string>();
  getMemberPriority(unit, type)
    .reverse()
    .forEach((member) => {
      const composition = applyModelGroupDelta(asUnit(unit, start), member, -1);
      const left = composition[member.id];
      if (left === start.composition[member.id]) return;
      const stored = Object.values(start.wargear?.[member.id] ?? {}).reduce((sum, n) => sum + n, 0);
      holdingsOf(member, start.wargear, defaults).forEach(({ taken, held }) => {
        const wargear = withoutModel(start.wargear, member, taken, left);
        const key = JSON.stringify([member.id, wargear ?? {}]);
        if (seen.has(key)) return;
        seen.add(key);
        const rank = items
          .flatMap((item, i) => {
            const has =
              item.equippedBy.includes(member) ||
              item.labelOf === member ||
              item.options.some((o) => o.member === member && held.has(o.option.id));
            return has && weights[i].count > 0 ? [weights[i]] : [];
          })
          .sort(compareWeights);
        // A model with nothing that tells it apart counts as the models with no pick.
        if (rank.length === 0) {
          const bare = modelsOf(start.composition, member.id) - stored;
          rank.push({ count: Math.max(0, bare), chosen: 0, index: -1 });
        }
        found.push({ member, state: { ...start, composition, wargear }, rank });
      });
    });
  return found.sort((a, b) => compareModels(a.rank, b.rank));
};

/** `picks` without the sub-picks of `member` that have no parent pick left to sit on. */
const dropOrphans = (
  unit: Unit,
  composition: Record<string, number>,
  picks: WargearCounts | undefined,
  member: ModelGroup
): WargearCounts | undefined => {
  let result = picks;
  orderedGroups(member).forEach((group) => {
    if (group.parentOptionId === undefined || group.max === null) return;
    const options = member.availableOptions.filter((o) => o.groupId === group.id).reverse();
    const parents = countAt(
      effectiveWargear(unit, composition, result),
      member.id,
      group.parentOptionId
    );
    let over =
      options.reduce((sum, o) => sum + countAt(result, member.id, o.id), 0) - group.max * parents;
    options.forEach((o) => {
      const take = Math.min(Math.max(over, 0), countAt(result, member.id, o.id));
      if (take > 0) result = bumped(result, member.id, o.id, -take);
      over -= take;
    });
  });
  return result;
};

/**
 * `picks` without one model of `member` that holds `taken`, `left` models of it staying: the last
 * one takes everything picked for the member, and a starting pick goes when more are stored than
 * models are left.
 */
const withoutModel = (
  picks: WargearCounts | undefined,
  member: ModelGroup,
  taken: string[],
  left: number
): WargearCounts | undefined => {
  let result = picks;
  taken.forEach((id) => (result = bumped(result, member.id, id, -1)));
  if (left === 0) {
    member.availableOptions.forEach((o) => {
      result = bumped(result, member.id, o.id, -countAt(result, member.id, o.id));
    });
  }
  return shiftStartPicks(member, left, result, -1);
};

/**
 * Every single thing that could come off `s`, in the order they are preferred: a model's pick,
 * then a unit-level one, then a variant model going back to the base (what takes off a weapon no
 * pick names), each last in data order first.
 */
const takeOffSteps = (unit: Unit, s: TypeState, kept: string | undefined): (() => TypeState)[] => {
  const picks: (() => TypeState)[] = [];
  Object.values(unit.modelGroups ?? {})
    .filter((member) => modelsOf(s.composition, member.id) > 0)
    .forEach((member) => {
      member.availableOptions.forEach((option) => {
        if (`${member.id}|${option.id}` === kept) return;
        if (countAt(s.wargear, member.id, option.id) === 0) return;
        picks.push(() => ({
          ...s,
          wargear: dropOrphans(
            unit,
            s.composition,
            bumped(s.wargear, member.id, option.id, -1),
            member
          ),
        }));
      });
    });
  const gear: (() => TypeState)[] = [];
  const unitPicks = s.unitWargear ?? unit.unitWargear ?? {};
  (unit.unitWargearOptions ?? []).forEach((option) => {
    const count = unitPicks[option.id] ?? 0;
    if (count <= 0) return;
    gear.push(() => {
      const next = { ...unitPicks, [option.id]: count - 1 };
      if (next[option.id] === 0) delete next[option.id];
      return { ...s, unitWargear: next };
    });
  });
  const moves: (() => TypeState)[] = [];
  const defaults = derivedDefaults(unit, s.composition, s.wargear);
  getModelTypes(unit).forEach((type) => {
    const base = getBaseMember(unit, type);
    type.members.forEach((member) => {
      if (member === base || modelsOf(s.composition, member.id) === 0) return;
      const composition = moveModel(asUnit(unit, s), s.composition, member.id, base.id);
      if (composition === s.composition) return;
      // Reversed below: the fewest picks are tried first.
      holdingsOf(member, s.wargear, defaults)
        .reverse()
        .forEach(({ taken }) =>
          moves.push(() => ({
            ...s,
            composition,
            wargear: withoutModel(s.wargear, member, taken, composition[member.id]),
          }))
        );
    });
  });
  return [...picks.reverse(), ...gear.reverse(), ...moves.reverse()];
};

export interface Trimmed {
  state: TypeState;
  /** How many picks came off, a model going back to the base counting as one at least. */
  taken: number;
}

const pickCount = (unit: Unit, s: TypeState): number =>
  [...Object.values(s.wargear ?? {}), s.unitWargear ?? unit.unitWargear ?? {}]
    .flatMap((picks) => Object.values(picks))
    .reduce((sum, n) => sum + n, 0);

/**
 * `state` with things taken off, one at a time, until nothing is further past a limit than
 * `before` was (`counts` says which findings matter), or nothing left would bring it down: the
 * step that brings the excess down most goes first, on a tie the one last in data order. `kept`
 * (`groupId|optionId`) is never taken. `state` itself when there is no such excess.
 */
export const trimExcess = (
  unit: Unit,
  before: Finding[],
  state: TypeState,
  counts?: (f: Finding) => boolean,
  kept?: string
): Trimmed => {
  const excess = (s: TypeState): number =>
    excessAdded(
      before,
      collectFindings(unit, s.composition, s.wargear, undefined, s.unitWargear),
      counts
    );
  let current = state;
  let over = excess(current);
  let taken = 0;
  // Every step takes a pick off or a model back to the base, so this ends.
  while (over > 0) {
    let best: TypeState | undefined;
    let least = over;
    let cost = 0;
    for (const step of takeOffSteps(unit, current, kept)) {
      const next = step();
      const value = excess(next);
      if (value >= over) continue;
      const price = Math.max(1, pickCount(unit, current) - pickCount(unit, next));
      if (best === undefined || value < least || (value === least && price < cost)) {
        least = value;
        cost = price;
        best = next;
      }
    }
    if (best === undefined) break;
    current = best;
    over = least;
    taken += cost;
  }
  return { state: current, taken };
};

/** What `lostNames` leaves out. */
export interface LostSkip {
  /** Item keys of one type that the click itself takes or replaces. */
  typeId?: string;
  keys?: ReadonlySet<string>;
  /** One copy of each starting pick: a model that leaves takes its own. */
  startGear?: boolean;
}

/**
 * The names of the chosen weapons and picks that `from` has and `to` no longer does, in data
 * order, each once: a stored pick that is gone and no longer carried, and a weapon that left with
 * a variant model. A standard weapon a model simply takes with it is not named, and a pick that
 * only moved to another model is not gone.
 */
export const lostNames = (
  unit: Unit,
  from: TypeState,
  to: TypeState,
  skip: LostSkip = {}
): string[] => {
  const names = new Map<string, string>();
  const effFrom = effectiveWargear(unit, from.composition, from.wargear);
  const effTo = effectiveWargear(unit, to.composition, to.wargear);
  getModelTypes(unit).forEach((type) => {
    const items = buildItems(unit, type);
    const standard = standardKeys(unit, type, items);
    items.forEach((item) => {
      if (skip.typeId === type.id && skip.keys?.has(item.key)) return;
      let stored = 0;
      let carried = 0;
      let own = 0;
      item.options.forEach(({ member, option }) => {
        if (modelsOf(from.composition, member.id) === 0) return;
        const group = member.wargearGroups?.find((g) => g.id === option.groupId);
        // A second copy of a starting weapon was chosen, and is named.
        if (skip.startGear && group?.startOptionIds?.includes(option.id)) own = 1;
        stored += countAt(from.wargear, member.id, option.id);
        stored -= countAt(to.wargear, member.id, option.id);
        carried += countAt(effFrom, member.id, option.id) - countAt(effTo, member.id, option.id);
      });
      const gone =
        !standard.has(item.key) &&
        (item.itemClass === 'option' || item.itemClass === 'label') &&
        countItem(item, from.composition, effFrom) - countItem(item, to.composition, effTo) > own;
      if ((stored > own && carried > own) || gone) names.set(item.key, item.name);
    });
  });
  const unitFrom = from.unitWargear ?? unit.unitWargear;
  const unitTo = to.unitWargear ?? unit.unitWargear;
  const gearFrom = effectiveUnitWargear(unit, unitFrom);
  const gearTo = effectiveUnitWargear(unit, unitTo);
  (unit.unitWargearOptions ?? []).forEach((option) => {
    const stored = (unitFrom?.[option.id] ?? 0) - (unitTo?.[option.id] ?? 0);
    if (stored <= 0 || (gearFrom[option.id] ?? 0) <= (gearTo[option.id] ?? 0)) return;
    const name = option.name ?? option.description;
    names.set(itemKeyOf(name), name);
  });
  return Array.from(names.values());
};
