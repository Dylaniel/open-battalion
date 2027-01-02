/**
 * What a click takes away (task 21.93), for the type layer (`typeWargear.ts`, `unitTypeWargear.ts`):
 *
 * - **Which model leaves** on a header "-" (owner decision 2026-12-29, `leavingModels`): the app
 *   stores counts, not models, so every model that could leave is listed (a member, and the picks
 *   that model holds), best first. Each is ranked by the copies that go in the state it leads to,
 *   so the rank and the state cannot disagree: the model taking the weapon most models of the
 *   type have, chosen or standard; on a tie a standard weapon before a chosen one, then data
 *   order, last first. A weapon every model carries (`fixed`) tells nothing apart. The caller
 *   takes the first that breaks no limit, so a limited weapon's model leaves only when the
 *   others would.
 *   There can be thousands of loadouts, and a click and a redraw each look at all of them, so:
 *   where no group has a default, the copies that go are counted from the picks that go; a state
 *   is built only when asked for; and loadouts no limit can tell apart (`alikeOptions`,
 *   `LeavingModel.kind`) are judged once, as `trimExcess` tries one of alike picks. Held by
 *   `typeRemoval.cost.test.ts`.
 * - **What else has to come off** (`trimExcess`): picks (a model's or a unit-level one; where a
 *   variant member is over, one of its models goes back to the base), only what brings down the
 *   excess the click made, last in data order first. An excess the state already had stays.
 * - **What to name** (`lostNames`, then `namesGone`): the chosen weapons and picks that are gone
 *   and that the unit, or a model type the click was not on, has fewer copies of. A header "-"
 *   says them twice from one place (`removalNames`): the button's hint before the click and the
 *   screen's line after it.
 *
 * Pure, no React.
 */

import type { ModelGroup, Unit } from '@/types/army';
import { itemKeyOf } from './itemPrice';
import { getBaseMember, getMemberPriority, getModelTypes } from './modelTypes';
import type { ModelType } from './modelTypes';
import { collectFindings, excessAdded } from './typeFindings';
import type { Finding } from './typeFindings';
import { buildItems, countItem, countUnitItems } from './typeItems';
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

/** The fields an option may have and still be like any other: none of them is read by a limit. */
const PLAIN_FIELDS = ['id', 'description', 'name', 'groupId', 'exclusiveWith'];

/** Every text the unit's limits, groups and models hold, but the options' own ids. */
const namedByRules = (unit: Unit): Set<string> => {
  const named = new Set<string>();
  const walk = (value: unknown, isOption: boolean): void => {
    if (typeof value === 'string') named.add(value);
    if (typeof value !== 'object' || value === null) return;
    Object.entries(value).forEach(([key, inner]) => {
      if (isOption && key === 'id') return;
      if (key === 'availableOptions') (inner as unknown[]).forEach((o) => walk(o, true));
      else walk(inner, false);
    });
  };
  walk(
    [unit.modelGroups, unit.sharedLimits, unit.unitWargearGroups, unit.unitWargearOptions],
    false
  );
  return named;
};

/**
 * The options no limit can tell apart, per member: option id to its choice group. Such an option
 * has no limit of its own on any ModelGroup (a unit-wide cap counts an id's copies on all of
 * them), no rule or group names its id, and its group has no default, so its copies are only ever
 * read in the group's total of picks.
 */
const alikeOptions = (unit: Unit): Map<string, Map<string, string>> => {
  const named = namedByRules(unit);
  const groupsOfUnit = Object.values(unit.modelGroups ?? {});
  groupsOfUnit.forEach((member) =>
    member.availableOptions.forEach((o) => {
      if (!Object.keys(o).every((key) => PLAIN_FIELDS.includes(key))) named.add(o.id);
    })
  );
  return new Map(
    groupsOfUnit.map((member) => {
      const groups = new Set(
        (member.wargearGroups ?? []).filter((g) => g.defaultOptionIds.length === 0).map((g) => g.id)
      );
      const ids = member.availableOptions.map((o) => o.id);
      const alike = new Map<string, string>();
      member.availableOptions.forEach((o) => {
        const { groupId } = o;
        if (groupId === undefined || !groups.has(groupId) || named.has(o.id)) return;
        if (ids.indexOf(o.id) !== ids.lastIndexOf(o.id) || (o.exclusiveWith?.length ?? 0) > 0)
          return;
        alike.set(o.id, groupId);
      });
      return [member.id, alike];
    })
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

/**
 * Every way one model of `member` can be armed out of its stored picks, all of them: the
 * datasheet's options and slots bound the list, never a stored count. The last model (`left` 0)
 * takes every pick with it whatever it holds, so it has one way.
 */
const holdingsOf = (
  member: ModelGroup,
  picks: WargearCounts | undefined,
  defaults: WargearCounts,
  left: number
): Holding[] => {
  let holdings: Holding[] = [{ taken: [], held: new Set<string>() }];
  if (left === 0) return holdings;
  const add = (optionIds: string[], slots: number, fallback: string[], parent?: string): void => {
    const stored = optionIds
      .map((id): [string, number] => [id, countAt(picks, member.id, id)])
      .filter(([, count]) => count > 0);
    holdings = holdings.flatMap((h) => {
      if (parent !== undefined && !h.held.has(parent)) return [h];
      return picksOfOne(stored, slots).map((chosen) => ({
        taken: h.taken.concat(chosen),
        held: new Set(Array.from(h.held).concat(chosen, chosen.length < slots ? fallback : [])),
      }));
    });
  };
  const grouped = new Set<string>();
  orderedGroups(member).forEach((group) => {
    const options = member.availableOptions.filter((o) => o.groupId === group.id);
    options.forEach((o) => grouped.add(o.id));
    add(
      options.map((o) => o.id),
      group.perModels ? 1 : Math.max(group.max ?? 1, 1),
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
  state: () => TypeState;
  /** The same for the models whose leaving no limit can tell apart (`alikeOptions`). */
  kind: string;
}

/** The starting picks `member` can have. */
const startPicksOf = (member: ModelGroup): string[] =>
  Array.from(new Set((member.wargearGroups ?? []).flatMap((g) => g.startOptionIds ?? [])));

/**
 * The picks a leaving model takes, sorted: those `taken`, and a starting pick that goes besides
 * (`withoutModel`, read here on the starting picks alone).
 */
const picksGone = (
  picks: WargearCounts | undefined,
  member: ModelGroup,
  starts: string[],
  taken: string[],
  left: number
): string[] => {
  if (starts.length === 0) return [...taken].sort();
  const held = Object.fromEntries(
    starts.map((id) => [id, countAt(picks, member.id, id) - taken.filter((t) => t === id).length])
  );
  const kept = shiftStartPicks(member, left, { [member.id]: held }, -1);
  const gone = taken.filter((id) => !starts.includes(id));
  starts.forEach((id) => {
    const n = countAt(picks, member.id, id) - countAt(kept, member.id, id);
    for (let i = 0; i < n; i += 1) gone.push(id);
  });
  return gone.sort();
};

/** Every model of the type that could leave, the one to take first. */
export const leavingModels = (
  unit: Unit,
  type: ModelType,
  items: ItemModel[],
  start: TypeState
): LeavingModel[] => {
  const carried = (s: TypeState): number[] => {
    const effective = effectiveWargear(unit, s.composition, s.wargear);
    return items.map((item) => countItem(item, s.composition, effective));
  };
  const before = carried(start);
  const defaults = derivedDefaults(unit, start.composition, start.wargear);
  const standard = standardKeys(unit, type, items);
  const weights = items.map((item, index) => ({
    count: item.itemClass === 'fixed' ? 0 : before[index],
    chosen: standard.has(item.key) ? 0 : 1,
    index,
  }));
  const ordered = [...weights].sort(compareWeights);
  /** The rank of a model whose leaving leaves `after` copies of each item. */
  const rankOf = (after: number[]): Weight[] =>
    ordered.filter((w) => w.count > 0 && after[w.index] < before[w.index]);
  const found: (LeavingModel & { rank: Weight[] })[] = [];
  const seen = new Set<string>();
  // With no default anywhere, the picks stored are the picks in effect.
  const plain = Object.values(unit.modelGroups ?? {}).every((member) =>
    (member.wargearGroups ?? []).every((group) => group.defaultOptionIds.length === 0)
  );
  const alike = alikeOptions(unit);
  getMemberPriority(unit, type)
    .reverse()
    .forEach((member) => {
      const composition = applyModelGroupDelta(asUnit(unit, start), member, -1);
      const left = composition[member.id];
      if (left === start.composition[member.id]) return;
      const stored = Object.values(start.wargear?.[member.id] ?? {}).reduce((sum, n) => sum + n, 0);
      // A starting pick goes besides only where more are stored than models stay.
      const starts = startPicksOf(member).filter(
        (id) => countAt(start.wargear, member.id, id) > left
      );
      // With picks in effect as stored, one that goes takes one copy off its item: counting every
      // loadout's state apart is then not needed. The last model takes picks by another route.
      const unpicked =
        !plain || left === 0
          ? undefined
          : items.map((item) => countItem(item, composition, start.wargear ?? {}));
      const itemsOf = new Map<string, number[]>();
      items.forEach((item, index) => {
        item.options.forEach(({ member: of, option }) => {
          if (of === member) itemsOf.set(option.id, (itemsOf.get(option.id) ?? []).concat(index));
        });
      });
      const groups = alike.get(member.id);
      holdingsOf(member, start.wargear, defaults, left).forEach(({ taken }) => {
        // Every pick that goes, in one order: the same ones give the same state.
        const gone = picksGone(start.wargear, member, starts, taken, left);
        const key = [member.id, ...gone].join('\n');
        if (seen.has(key)) return;
        seen.add(key);
        // Built only when asked for: most of many loadouts are never looked at.
        const state = (): TypeState => ({
          ...start,
          composition,
          wargear: withoutModel(start.wargear, member, taken, left),
        });
        let after: number[];
        if (unpicked === undefined) after = carried(state());
        else {
          const copies = unpicked.slice();
          gone.forEach((id) => itemsOf.get(id)?.forEach((index) => (copies[index] -= 1)));
          after = copies;
        }
        const rank = rankOf(after);
        // A model with nothing that tells it apart counts as the models with no pick.
        if (rank.length === 0) {
          const bare = modelsOf(start.composition, member.id) - stored;
          rank.push({ count: Math.max(0, bare), chosen: 0, index: -1 });
        }
        // A group's total is marked with a character no option id has.
        const marked = taken.map((id) => {
          const group = groups?.get(id);
          return group === undefined ? id : `\t${group}`;
        });
        const kind = [member.id, ...marked.sort()].join('\n');
        found.push({ member, state, rank, kind });
      });
    });
  return found.sort((a, b) => compareModels(a.rank, b.rank));
};

/**
 * `picks` without the sub-picks of `member` that taking `from` to `picks` left with no parent pick
 * to sit on. Sub-picks already past their parents in `from` stay.
 */
const dropOrphans = (
  unit: Unit,
  composition: Record<string, number>,
  from: WargearCounts | undefined,
  picks: WargearCounts | undefined,
  member: ModelGroup
): WargearCounts | undefined => {
  let result = picks;
  orderedGroups(member).forEach((group) => {
    const { parentOptionId, max } = group;
    if (parentOptionId === undefined || max === null) return;
    const options = member.availableOptions.filter((o) => o.groupId === group.id).reverse();
    const past = (w: WargearCounts | undefined): number => {
      const parents = countAt(effectiveWargear(unit, composition, w), member.id, parentOptionId);
      return options.reduce((sum, o) => sum + countAt(w, member.id, o.id), 0) - max * parents;
    };
    let over = past(result) - Math.max(0, past(from));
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

/** One thing that can come off a state: up to `copies` of it, at once. */
interface Step {
  copies: number;
  take: (n: number) => TypeState;
  /** The same for steps that take one of a member's alike options of one group (`alikeOptions`). */
  kind?: string;
}

/**
 * Every single thing that could come off `s`, in the order they are preferred: a model's pick,
 * then a unit-level one, then a variant model going back to the base (what takes off a weapon no
 * pick names), each last in data order first.
 */
const takeOffSteps = (
  unit: Unit,
  s: TypeState,
  kept: string | undefined,
  alike: ReturnType<typeof alikeOptions>
): Step[] => {
  const picks: Step[] = [];
  Object.values(unit.modelGroups ?? {})
    .filter((member) => modelsOf(s.composition, member.id) > 0)
    .forEach((member) => {
      member.availableOptions.forEach((option) => {
        if (`${member.id}|${option.id}` === kept) return;
        const copies = countAt(s.wargear, member.id, option.id);
        if (copies === 0) return;
        const group = alike.get(member.id)?.get(option.id);
        picks.push({
          copies,
          ...(group === undefined ? {} : { kind: `${member.id}\n${group}` }),
          take: (n) => ({
            ...s,
            wargear: dropOrphans(
              unit,
              s.composition,
              s.wargear,
              bumped(s.wargear, member.id, option.id, -n),
              member
            ),
          }),
        });
      });
    });
  const gear: Step[] = [];
  const unitPicks = s.unitWargear ?? unit.unitWargear ?? {};
  (unit.unitWargearOptions ?? []).forEach((option) => {
    const copies = unitPicks[option.id] ?? 0;
    if (copies <= 0) return;
    gear.push({
      copies,
      take: (n) => {
        const next = { ...unitPicks, [option.id]: copies - n };
        if (next[option.id] <= 0) delete next[option.id];
        return { ...s, unitWargear: next };
      },
    });
  });
  const moves: Step[] = [];
  const defaults = derivedDefaults(unit, s.composition, s.wargear);
  getModelTypes(unit).forEach((type) => {
    const base = getBaseMember(unit, type);
    type.members.forEach((member) => {
      if (member === base || modelsOf(s.composition, member.id) === 0) return;
      const composition = moveModel(asUnit(unit, s), s.composition, member.id, base.id);
      if (composition === s.composition) return;
      const left = composition[member.id];
      // Reversed below: the fewest picks are tried first.
      holdingsOf(member, s.wargear, defaults, left)
        .reverse()
        .forEach(({ taken }) =>
          moves.push({
            copies: 1,
            take: () => ({
              ...s,
              composition,
              wargear: withoutModel(s.wargear, member, taken, left),
            }),
          })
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
 * The most copies of `step` that each bring the excess down as far as the first did (`each`, from
 * `over`), found by halving: the work grows with the digits of a stored count, not with it.
 */
const copiesAtOnce = (
  step: Step,
  over: number,
  each: number,
  excess: (s: TypeState) => number
): number => {
  const holds = (n: number): boolean => excess(step.take(n)) === over - n * each;
  let low = 1;
  let high = Math.min(step.copies, Math.floor(over / each));
  if (high <= low || holds(high)) return Math.max(low, high);
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (holds(middle)) low = middle;
    else high = middle;
  }
  return low;
};

/**
 * `state` with things taken off until nothing is further past a limit than `before` was (`counts`
 * says which findings matter), or nothing left would bring it down: the thing that brings the
 * excess down most for one copy goes first, on a tie the one last in data order, as many copies
 * of it at once as go on doing so. `kept` (`groupId|optionId`) is never taken. `state` itself
 * when there is no such excess.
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
  // Read only once something has to come off: most clicks ask and take nothing.
  let alike: ReturnType<typeof alikeOptions> | undefined;
  // Every round takes a pick off or a model back to the base, so this ends.
  while (over > 0) {
    let best: Step | undefined;
    let least = over;
    let cost = 0;
    const tried = new Set<string>();
    alike ??= alikeOptions(unit);
    for (const step of takeOffSteps(unit, current, kept, alike)) {
      // One of a kind stands for all: the others bring the same, at the same price, and come later.
      if (step.kind !== undefined) {
        if (tried.has(step.kind)) continue;
        tried.add(step.kind);
      }
      const next = step.take(1);
      const value = excess(next);
      if (value >= over) continue;
      const price = Math.max(1, pickCount(unit, current) - pickCount(unit, next));
      if (best === undefined || value < least || (value === least && price < cost)) {
        least = value;
        cost = price;
        best = step;
      }
    }
    if (best === undefined) break;
    const next = best.take(copiesAtOnce(best, over, over - least, excess));
    taken += Math.max(1, pickCount(unit, current) - pickCount(unit, next));
    current = next;
    over = excess(current);
  }
  return { state: current, taken };
};

/** What `lostNames` leaves out. */
export interface LostSkip {
  /** Item keys of one type that the click itself takes or replaces. */
  typeId?: string;
  /** Absent with a `typeId`: all of that type, and the unit gear; what other types lost. */
  keys?: ReadonlySet<string>;
  /** One copy of each starting pick: a model that leaves takes its own. */
  startGear?: boolean;
}

/**
 * The names of the chosen weapons and picks that `from` has and `to` no longer does, in data
 * order, each once: a stored pick that is gone and no longer carried, and a weapon that left with
 * a variant model. A standard weapon a model simply takes with it is not named, and a pick that
 * only moved to another model, one with no models before included, is not gone. Whether the unit
 * has fewer of it at all is for `namesGone` to say.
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
      if (skip.typeId === type.id && (skip.keys?.has(item.key) ?? true)) return;
      let stored = 0;
      let carried = 0;
      let own = 0;
      item.options.forEach(({ member, option }) => {
        // A member with no models holds nothing before, whatever is stored for it.
        if (modelsOf(from.composition, member.id) === 0) {
          stored -= countAt(to.wargear, member.id, option.id);
          carried -= countAt(effTo, member.id, option.id);
          return;
        }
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
  if (skip.typeId !== undefined && skip.keys === undefined) return Array.from(names.values());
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

/** Copies of each item the unit carries, unit gear included, by item key. */
const unitCopies = (unit: Unit): Map<string, number> => {
  const composition = unit.composition ?? {};
  const counts = countUnitItems(
    unit,
    composition,
    effectiveWargear(unit, composition, unit.wargear)
  );
  const gear = effectiveUnitWargear(unit, unit.unitWargear);
  (unit.unitWargearOptions ?? []).forEach((option) => {
    const key = itemKeyOf(option.name ?? option.description);
    counts.set(key, (counts.get(key) ?? 0) + (gear[option.id] ?? 0));
  });
  return counts;
};

/**
 * Those of `names` that `to` has fewer copies of than `from`, over every model type and the unit
 * gear: a weapon that only changed hands, or that another model now has as its own, did not go.
 * `elsewhere` are the names a model type the click was not on lost: they went from their models,
 * whatever the unit's total.
 */
export const namesGone = (
  names: string[],
  from: Unit,
  to: Unit,
  elsewhere: readonly string[] = []
): string[] => {
  if (names.length === 0) return names;
  const was = unitCopies(from);
  const now = unitCopies(to);
  const moved = new Set(elsewhere.map(itemKeyOf));
  return names.filter((name) => {
    const key = itemKeyOf(name);
    return moved.has(key) || (was.get(key) ?? 0) > (now.get(key) ?? 0);
  });
};

/** The same names once each, whatever their case. */
export const onceEach = (names: string[]): string[] =>
  Array.from(new Map(names.map((name) => [itemKeyOf(name), name])).values());

/**
 * What a header "-" on `typeId` takes away, by name: with the leaving model, and off by a limit.
 * `from` is the unit as it stands, `left` has only that model and its gear gone, `to` is the unit
 * after the click.
 */
export const removalNames = (
  from: Unit,
  left: TypeState,
  to: Unit,
  typeId: string
): { withModel: string[]; takenOff: string[] } => {
  // `{}`: an absent record would read as "as before" (`lostNames`).
  const stateOf = (unit: Unit): TypeState => ({
    composition: unit.composition ?? {},
    wargear: unit.wargear,
    unitWargear: unit.unitWargear ?? {},
  });
  const before = stateOf(from);
  const after = stateOf(to);
  const takenOff = onceEach(lostNames(from, left, after));
  return {
    withModel: namesGone(lostNames(from, before, left, { startGear: true }), from, to),
    takenOff:
      takenOff.length === 0
        ? []
        : namesGone(takenOff, from, to, lostNames(from, before, after, { typeId })),
  };
};

/** How many copies of each of `names` the unit has fewer of in `to`, at least 1. */
export const copiesGone = (names: string[], from: Unit, to: Unit): number[] => {
  if (names.length === 0) return [];
  const was = unitCopies(from);
  const now = unitCopies(to);
  return names.map((name) =>
    Math.max(1, (was.get(itemKeyOf(name)) ?? 0) - (now.get(itemKeyOf(name)) ?? 0))
  );
};
