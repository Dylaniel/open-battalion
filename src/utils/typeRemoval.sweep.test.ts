import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

import type { LimitCount, LimitModifier, Unit, WargearOption } from '@/types/army';
import { itemKeyOf } from './itemPrice';
import { isSwapClick } from './testMakeupUnits';
import { findModelType, getModelTypes, getModelTypeTotals, isSingleModelType } from './modelTypes';
import { betterRemoval, isRaisedOnly, wrongNames } from './testRemovalOracle';
import { HAS_REAL_DATA, REAL_DATA_DIR } from './testRealData';
import { collectFindings, excessAdded } from './typeFindings';
import type { Finding } from './typeFindings';
import { buildItems, isTradedDefault } from './typeItems';
import type { TypeView } from './typeWargear';
import type { UnitGearGroupView } from './unitGear';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  applyTypeWargearChange,
  applyUnitGearChange,
  getUnitGearView,
  getUnitTypeView,
} from './unitTypeWargear';
import type { OnPicksRemoved } from './unitTypeWargear';
import {
  calculateUnitPoints,
  createArmyUnit,
  getUnitMinModels,
  hasSizeRaisedMin,
  moveModel,
} from './unitUtils';

/**
 * The sweep of task 21.93 over every real datasheet with model groups (identical ones once), from
 * several states each: a header "-" from a legal state gives a legal squad one model smaller; a
 * "-" is disabled only where no smaller legal squad exists; no enabled click makes a new or larger
 * "over" finding; the model that leaves is the one the owner's rule names, and the names told are
 * of the weapons that went (`testRemovalOracle.ts`, which shares no code with the rule); every
 * change is repriced. Besides those states, a full squad with one option added (every option in
 * turn) and seeded random clicks from the squad as added are swept too.
 *
 * "Disabled only where no smaller legal squad exists" rests on a search that knows none of the
 * app's rules for a "-" (`smallerSquad`). It proves nothing unless it finds the squads that do
 * exist, so it is checked against enabled "-" clicks: a tenth of them, chosen by the squad alone
 * so that new data does not move the choice, or every one with `SWEEP=full`, which also adds
 * the in-between states. A squad short only of a base member's size-raised minimum is judged like
 * a legal one. A search that runs out of room is "undecided", never "none". Neither may
 * the oracle's list of removals be cut short without the sweep failing on it by name.
 */

const FULL = process.env.SWEEP === 'full';

/** The squads the search may look at before it gives up. */
const SEARCH_CAP = 4000;

/** A matching model follows its squad and is only warned about (task 21.24, the Yaegir Theyn). */
const FOLLOWS = ['Hernkyn Yaegirs'];

type Order = <T>(items: readonly T[]) => T[];
const FIRST: Order = (items) => [...items];
const LAST: Order = (items) => [...items].reverse();
/** Every other one from the end, then the rest: neither all first nor all last options. */
const MIXED: Order = (items) => {
  const last = [...items].reverse();
  return [...last.filter((_, i) => i % 2 === 1), ...last.filter((_, i) => i % 2 === 0)];
};

const sheets = (): Unit[] => {
  const seen = new Set<string>();
  return readdirSync(REAL_DATA_DIR)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .flatMap((file) => JSON.parse(readFileSync(path.join(REAL_DATA_DIR, file), 'utf8')) as Unit[])
    .filter((unit) => {
      if (unit.modelGroups === undefined) return false;
      const { name, modelGroups, pointTiers, sharedLimits, unitWargearOptions } = unit;
      const key = JSON.stringify([name, modelGroups, pointTiers, sharedLimits, unitWargearOptions]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

const totalOf = (unit: Unit): number =>
  Object.values(unit.composition ?? {}).reduce((sum, n) => sum + n, 0);

const findingsOf = (unit: Unit): Finding[] =>
  collectFindings(unit, unit.composition!, unit.wargear);

/** A minimum a larger size raised, which a squad may be below while it shrinks (task 21.13). */
const sizeRaised = (unit: Unit, f: Finding): boolean =>
  f.kind === 'modelsUnder' && hasSizeRaisedMin(unit.modelGroups![f.groupId]);

const grow = (start: Unit): Unit => {
  let unit = start;
  for (let i = 0; i < 60; i += 1) {
    let next = unit;
    for (const type of getModelTypes(unit)) {
      next = applyTypeCountChange(next, type.id, 1);
      if (next !== unit) break;
    }
    if (next === unit) return unit;
    unit = next;
  }
  return unit;
};

/** The squad with its picks taken in `order`: unit gear, then every type's items or choices. */
const fill = (start: Unit, order: Order): Unit => {
  let unit = start;
  getUnitGearView(unit).forEach((group) => {
    order(group.options).forEach((option) => {
      unit = applyUnitGearChange(unit, option.id, group.kind === 'select' ? 'select' : 'add');
      unit = applyUnitGearChange(unit, option.id, 'add');
    });
  });
  getModelTypes(unit).forEach(({ id }) => {
    const view = getUnitTypeView(unit, id)[0];
    if (view.groups !== undefined) {
      view.groups.forEach((group) => {
        for (const option of order(group.options)) {
          const select = group.kind === 'select';
          unit = applyTypeWargearChange(unit, id, option.id, select ? 'select' : 'add');
          if (select) break;
        }
      });
      return;
    }
    order(view.items).forEach((item) => {
      for (let i = 0; i < 40; i += 1) {
        const next = applyTypeItemChange(unit, id, item.key, 'add');
        if (next === unit) break;
        unit = next;
      }
    });
  });
  return unit;
};

interface Click {
  what: string;
  header?: -1 | 1;
  typeId?: string;
  /** A unit gear click: it says nothing about what it replaces. */
  gear?: boolean;
  /** Whether it adds a pick. */
  adds?: boolean;
  /** Item keys of what the click itself takes or replaces. */
  asked: Set<string>;
  shown: (types: TypeView[], gear: UnitGearGroupView[]) => boolean;
  run: (unit: Unit, onRemoved: OnPicksRemoved) => Unit;
}

const keyOf = (o: WargearOption): string => itemKeyOf(o.name ?? o.description);

/** What a pick on `option` takes or replaces: itself, or its whole choice group. */
const askedBy = (options: WargearOption[], option: WargearOption, action: string): Set<string> =>
  new Set(
    options
      .filter((o) =>
        action === 'remove' || option.groupId === undefined
          ? o.id === option.id
          : o.groupId === option.groupId
      )
      .map(keyOf)
  );

const headerClick = (typeId: string, delta: 1 | -1): Click => ({
  what: `${typeId} header ${delta}`,
  header: delta,
  typeId,
  asked: new Set(),
  shown: (types) =>
    types.some((v) => v.id === typeId && (delta > 0 ? v.canIncrease : v.canDecrease)),
  run: (unit, on) => applyTypeCountChange(unit, typeId, delta, on),
});

/** Every click the screen can have on the squad, shown or not. */
const allClicks = (sheet: Unit): Click[] => {
  const clicks: Click[] = [];
  getModelTypes(sheet).forEach((type) => {
    const typeId = type.id;
    clicks.push(headerClick(typeId, 1), headerClick(typeId, -1));
    if (!isSingleModelType(sheet, type)) {
      const items = buildItems(sheet, type);
      const traded = items.filter(isTradedDefault).map((item) => item.key);
      items
        .filter((item) => item.providers.length > 0)
        .forEach((item) => {
          (['add', 'remove'] as const).forEach((action) => {
            clicks.push({
              what: `${typeId} ${action} ${item.key}`,
              typeId,
              adds: action === 'add',
              asked: new Set(traded.includes(item.key) ? traded : [item.key]),
              shown: (types) =>
                types.some((v) =>
                  v.id !== typeId
                    ? false
                    : v.items.some(
                        (i) => i.key === item.key && (action === 'add' ? i.canAdd : i.canRemove)
                      )
                ),
              run: (unit, on) => applyTypeItemChange(unit, typeId, item.key, action, on),
            });
          });
        });
      return;
    }
    const options = type.members[0].availableOptions;
    options.forEach((option) => {
      (['add', 'select', 'remove'] as const).forEach((action) => {
        clicks.push({
          what: `${typeId} ${action} ${option.id}`,
          typeId,
          adds: action !== 'remove',
          asked: askedBy(options, option, action),
          shown: (types) =>
            types.some(
              (v) =>
                v.id === typeId &&
                (v.groups ?? []).some(
                  (g) =>
                    (action === 'remove' || (g.kind === 'select') === (action === 'select')) &&
                    g.options.some(
                      (o) => o.id === option.id && (action === 'remove' ? o.canRemove : o.canAdd)
                    )
                )
            ),
          run: (unit, on) => applyTypeWargearChange(unit, typeId, option.id, action, on),
        });
      });
    });
  });
  const gear = sheet.unitWargearOptions ?? [];
  gear.forEach((option) => {
    (['add', 'select', 'remove'] as const).forEach((action) => {
      clicks.push({
        what: `unit ${action} ${option.id}`,
        gear: true,
        adds: action !== 'remove',
        asked: askedBy(gear, option, action),
        shown: (_, groups) =>
          groups.some(
            (g) =>
              (action === 'remove' || (g.kind === 'select') === (action === 'select')) &&
              g.options.some(
                (o) => o.id === option.id && (action === 'remove' ? o.canRemove : o.canAdd)
              )
          ),
        run: (unit) => applyUnitGearChange(unit, option.id, action),
      });
    });
  });
  return clicks;
};

/** One copy of each option added to the squad, as far as the clicks take. */
const oneOfEach = (start: Unit, clicks: Click[]): Unit =>
  clicks.filter((c) => c.adds).reduce((unit, click) => click.run(unit, () => {}), start);

/** The squad with one copy of one option added, once for every option. */
const loneStates = (start: Unit, clicks: Click[]): Unit[] =>
  clicks
    .filter((c) => c.adds)
    .map((click) => click.run(start, () => {}))
    .filter((unit) => unit !== start);

/** The names of the start options of a type's members: a model that leaves takes one of each. */
const startKeys = (unit: Unit, typeId: string): Set<string> =>
  new Set(
    findModelType(unit, typeId)!.members.flatMap((member) =>
      (member.wargearGroups ?? []).flatMap((g) =>
        member.availableOptions.filter((o) => g.startOptionIds?.includes(o.id)).map(keyOf)
      )
    )
  );

/** The same numbers every run, from 0 to 1. */
const randomFrom = (seed: number): (() => number) => {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
};

/** Random clicks per datasheet, from the squad as added. */
const WALK = FULL ? 150 : 40;

const statesOf = (sheet: Unit, clicks: Click[]): Unit[] => {
  const added = createArmyUnit(sheet);
  const full = grow(added);
  const states = [added, fill(full, FIRST), fill(full, LAST), fill(full, MIXED)];
  states.push(oneOfEach(full, clicks));
  if (FULL) {
    states.push(full, fill(added, FIRST), fill(added, LAST), grow(fill(added, FIRST)));
  }
  const seen = new Set<string>();
  return states.filter((u) => {
    const key = JSON.stringify([u.composition, u.wargear, u.unitWargear]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** Most ways to share a squad's models over its members that are listed. */
const COMPOSITION_CAP = 20_000;

/**
 * Every way to share each type's models over its members, `typeId` with one model less, or
 * `undefined` when there are too many to list.
 */
const compositionsOf = (unit: Unit, typeId: string): Record<string, number>[] | undefined => {
  let found: Record<string, number>[] = [{}];
  for (const type of getModelTypes(unit)) {
    const total =
      type.members.reduce((sum, m) => sum + (unit.composition![m.id] ?? 0), 0) -
      (type.id === typeId ? 1 : 0);
    let shares: { counts: Record<string, number>; left: number }[] = [{ counts: {}, left: total }];
    for (let i = 0; i < type.members.length; i += 1) {
      const member = type.members[i];
      const last = i === type.members.length - 1;
      shares = shares.flatMap(({ counts, left }) =>
        Array.from({ length: left + 1 }, (_, n) => n)
          .filter((n) => !last || n === left)
          .map((n) => ({ counts: { ...counts, [member.id]: n }, left: left - n }))
      );
      if (shares.length > COMPOSITION_CAP) return undefined;
    }
    found = found.flatMap((done) => shares.map(({ counts }) => ({ ...done, ...counts })));
    if (found.length > COMPOSITION_CAP) return undefined;
  }
  return found;
};

/** Whether no pick can change what these limit rules say: they count models only. */
const readsModels = (rules: unknown): boolean =>
  (JSON.stringify(rules ?? []).match(/"kind":"\w+"/g) ?? []).every((k) => k === '"kind":"models"');

/** Whether the squad breaks a limit that no pick can change. */
const brokenByModels = (unit: Unit): boolean =>
  findingsOf(unit).some((f) => {
    if (sizeRaised(unit, f)) return false;
    if (f.kind === 'totalOver' || f.kind === 'typeUnder') return true;
    if (f.kind === 'modelsOver' || f.kind === 'modelsUnder') {
      return readsModels(unit.modelGroups![f.groupId].limitModifiers);
    }
    if (f.kind !== 'sharedOver' && f.kind !== 'sharedUnder') return false;
    const limit = unit.sharedLimits!.find((l) => l.id === f.limitId)!;
    return readsModels([limit.count, limit.limitModifiers]);
  });

/** How far a squad is from legal: every finding's distance to its limit, added up. */
const distance = (unit: Unit): number =>
  findingsOf(unit).reduce((sum, f) => {
    if (sizeRaised(unit, f)) return sum;
    if (f.kind === 'choose' || f.kind === 'unitGearChoose') return sum + f.missing;
    if (f.kind === 'groupOver' || f.kind === 'unitGearGroupOver') return sum + f.total - f.limit;
    return sum + Math.abs(f.count - f.limit);
  }, 0);

/**
 * The highest a limit gets in any state: the largest of its base and every "set", plus every
 * raising "add", one with a count times the most that count can reach. `null`: no limit.
 */
const widest = (
  base: number | null | undefined,
  modifiers: LimitModifier[] | undefined,
  field: LimitModifier['field'],
  most: (count: LimitCount) => number
): number | null => {
  if (typeof base !== 'number') return null;
  const own = (modifiers ?? []).filter((m) => m.field === field);
  return (
    Math.max(base, ...own.filter((m) => m.op === 'set').map((m) => m.value)) +
    own
      .filter((m) => m.op === 'add' && m.value > 0)
      .reduce((sum, m) => sum + m.value * (m.perCount === undefined ? 1 : most(m.perCount)), 0)
  );
};

/**
 * The most copies of `option` the models of one member can count in a squad that breaks no limit:
 * the tightest of its group's cap, its own cap and its cap across the unit, each at its widest.
 * A legal squad needs no more stored picks than this (a copy it does not count can stay off), so
 * a search that adds no further misses none. An option without any cap throws.
 */
const mostCopies = (unit: Unit, memberId: string, option: WargearOption, depth = 0): number => {
  if (depth > 8) throw new Error(`limits that count each other: ${unit.name} ${option.id}`);
  const member = unit.modelGroups![memberId];
  const models = unit.composition![memberId] ?? 0;
  const ofIds = (id: string, options: WargearOption[]): number =>
    options.reduce((sum, o) => sum + mostCopies(unit, id, o, depth + 1), 0);
  const most = (count: LimitCount): number => {
    if (count.kind === 'models') {
      const ids = count.modelGroupIds ?? Object.keys(unit.composition!);
      return ids.reduce((sum, id) => sum + (unit.composition![id] ?? 0), 0);
    }
    return count.refs.reduce((sum, ref) => {
      const options = unit.modelGroups![ref.modelGroupId]?.availableOptions ?? [];
      return (
        sum +
        ofIds(
          ref.modelGroupId,
          options.filter((o) =>
            'optionId' in ref ? o.id === ref.optionId : o.groupId === ref.groupId
          )
        )
      );
    }, 0);
  };
  const group = member.wargearGroups?.find((g) => g.id === option.groupId);
  const parent = member.availableOptions.find((o) => o.id === group?.parentOptionId);
  const carriers =
    group?.parentOptionId === undefined ? models : ofIds(memberId, parent ? [parent] : []);
  const perGroup = group && widest(group.max, group.limitModifiers, 'max', most);
  const perOption = widest(option.max, option.limitModifiers, 'max', most);
  const perUnit = widest(option.unitMax, option.limitModifiers, 'unitMax', most);
  const caps = [
    typeof perGroup !== 'number'
      ? null
      : perGroup * (group!.perModels ? Math.floor(totalOf(unit) / group!.perModels) : carriers),
    perOption === null ? null : perOption * carriers,
    perUnit,
  ].filter((cap): cap is number => cap !== null);
  if (caps.length === 0) throw new Error(`no cap to search up to: ${unit.name} ${option.id}`);
  return Math.min(...caps);
};

/** Every squad one step away: a pick off or on, or a model moved inside its type. */
const neighbours = (unit: Unit): Unit[] => {
  const found: Unit[] = [];
  const added: Unit[] = [];
  getModelTypes(unit).forEach((type) =>
    type.members.forEach((member) => {
      const models = unit.composition![member.id] ?? 0;
      const picks = unit.wargear?.[member.id] ?? {};
      member.availableOptions.forEach((option) => {
        const n = picks[option.id] ?? 0;
        const wargear = (count: number): Unit => ({
          ...unit,
          wargear: { ...unit.wargear, [member.id]: { ...picks, [option.id]: count } },
        });
        if (n > 0) found.push(wargear(n - 1));
        if (models > 0 && n < mostCopies(unit, member.id, option)) added.push(wargear(n + 1));
      });
      type.members.forEach((to) => {
        const composition = moveModel(unit, unit.composition!, member.id, to.id);
        if (composition !== unit.composition) found.push({ ...unit, composition });
      });
    })
  );
  (unit.unitWargearOptions ?? []).forEach((option) => {
    const n = unit.unitWargear?.[option.id] ?? 0;
    const gear = (count: number): Unit => ({
      ...unit,
      unitWargear: { ...unit.unitWargear, [option.id]: count },
    });
    if (n > 0) found.push(gear(n - 1));
    if (n < totalOf(unit)) added.push(gear(n + 1));
  });
  return found.concat(added);
};

type Answer = 'found' | 'none' | 'undecided';

/**
 * A smaller legal squad with one model less of a type: one model off any member, then picks off
 * or on and models moved inside their types, the squad nearest to legal looked at first. "none"
 * only at the fewest models, when every way to share the models over the members breaks a limit
 * that picks cannot change, or when every squad in reach has been looked at.
 */
const smallerSquad = (unit: Unit, typeId: string): Answer => {
  const type = findModelType(unit, typeId)!;
  const count = type.members.reduce((sum, m) => sum + (unit.composition![m.id] ?? 0), 0);
  if (totalOf(unit) <= getUnitMinModels(unit) || count <= getModelTypeTotals(unit, type).min) {
    return 'none';
  }
  let seeds: Unit[] = type.members
    .filter((m) => (unit.composition![m.id] ?? 0) > 0)
    .map((m) => ({
      ...unit,
      composition: { ...unit.composition, [m.id]: unit.composition![m.id] - 1 },
    }));
  const compositions = compositionsOf(unit, typeId);
  /** Whether the search starts from every way to share the models that picks could make legal. */
  let whole = false;
  if (compositions !== undefined) {
    const possible = compositions.filter(
      (composition) => !brokenByModels({ ...unit, composition, wargear: undefined })
    );
    if (possible.length === 0) return 'none';
    whole = possible.length <= SEARCH_CAP / 4;
    // Each with the picks as they are, and with none.
    seeds = seeds.concat(
      possible.slice(0, SEARCH_CAP / 4).flatMap((composition) => [
        { ...unit, composition },
        { ...unit, composition, wargear: undefined, unitWargear: undefined },
      ])
    );
  }
  const seen = new Set<string>();
  /** Squads still to look around, by their distance from legal. */
  const open: Unit[][] = [];
  /** Whether `next` is legal; otherwise it waits to be looked around. */
  const reached = (next: Unit): boolean => {
    const key = JSON.stringify([next.composition, next.wargear, next.unitWargear]);
    if (seen.has(key)) return false;
    seen.add(key);
    const far = distance(next);
    if (far === 0) return true;
    (open[far] = open[far] ?? []).push(next);
    return false;
  };
  if (seeds.some(reached)) return 'found';
  while (seen.size < SEARCH_CAP) {
    const nearest = open.find((squads) => squads !== undefined && squads.length > 0);
    if (nearest === undefined) return whole ? 'none' : 'undecided';
    if (neighbours(nearest.shift()!).some(reached)) return 'found';
  }
  return 'undecided';
};

describe('the removals the oracle lists (task 21.93)', () => {
  /** Two models that may each hold any of `options` single additions, all of them stored. */
  const squadWith = (options: number): Unit => {
    const ids = Array.from({ length: options }, (_, i) => `o${i}`);
    const stats = {
      movement: 6,
      toughness: 4,
      save: '3+',
      wounds: 1,
      leadership: '6+',
      objectiveControl: 1,
    };
    return {
      id: 'listed',
      name: 'Listed',
      faction: 'Test',
      role: 'ELITES',
      basePoints: 10,
      stats,
      options: [],
      weapons: [],
      abilities: [],
      composition: { m: 2 },
      wargear: { m: Object.fromEntries(ids.map((id) => [id, 1])) },
      modelGroups: {
        m: {
          id: 'm',
          name: 'Model',
          category: 'follower',
          stats,
          minQuantity: 1,
          maxQuantity: 2,
          equippedWargear: [],
          wargearGroups: ids.map((id) => ({
            id,
            name: id,
            min: 0,
            max: 1,
            defaultOptionIds: [],
          })),
          availableOptions: ids.map((id) => ({ id, name: id, description: id, groupId: id })),
        },
      },
    };
  };

  it.each([
    { options: 12, named: [] },
    { options: 13, named: ['Listed m'] },
  ])('names a member only when its list is cut: $options additions', ({ options, named }) => {
    const unit = squadWith(options);
    const cut = new Set<string>();
    betterRemoval(unit, getModelTypes(unit)[0].id, cut);
    expect(Array.from(cut)).toEqual(named);
  });
});

describe.runIf(HAS_REAL_DATA)('every click over every real unit (task 21.93)', () => {
  it('keeps squads legal, shrinkable and honest about what went', () => {
    const counts = { units: 0, states: 0, legal: 0, lone: 0, clicks: 0, shrinks: 0, named: 0 };
    const searches = { controls: 0, disabled: 0 };
    const namedBy = { '+': 0, '-': 0, pick: 0 };
    const controlled = new Set<string>();
    const undecided = new Set<string>();
    const failures: string[] = [];
    const underMinimum = new Set<string>();
    const follows = new Set<string>();
    /** The first wrong model, and the first of each wrong name, by unit. */
    const wrongModel = new Map<string, string>();
    const wrongName = new Map<string, string>();
    const disabled = new Set<string>();
    /** Members whose removals the oracle could not all list. */
    const cut = new Set<string>();

    /** The search has to find a squad where the app does, or its "none" proves nothing. */
    const control = (unit: Unit, typeId: string): void => {
      const key = JSON.stringify([unit.name, typeId, unit.composition, unit.wargear]);
      const sampled =
        Array.from(key).reduce((hash, c) => (hash * 31 + c.charCodeAt(0)) % 9973, 0) % 10;
      if ((!FULL && sampled !== 0) || controlled.has(key)) return;
      controlled.add(key);
      searches.controls += 1;
      const answer = smallerSquad(unit, typeId);
      if (answer !== 'found') {
        failures.push(`the search says ${answer} where "-" works: ${key}`);
      }
    };

    /** Every "-" that is off above the fewest models must have no smaller legal squad. */
    const searchDisabled = (unit: Unit, shown: TypeView[]): void =>
      shown.forEach((view) => {
        if (view.canDecrease || view.models === 0) return;
        const type = findModelType(unit, view.id)!;
        if (view.models <= getModelTypeTotals(unit, type).min) return;
        if (totalOf(unit) <= getUnitMinModels(unit)) return;
        searches.disabled += 1;
        const answer = smallerSquad(unit, view.id);
        const what = `${unit.name} ${view.id} ${JSON.stringify(unit.wargear)}`;
        if (answer === 'found') disabled.add(what);
        if (answer === 'undecided') undecided.add(what);
      });

    /** One click and everything it must keep; `searched` also looks for a smaller squad. */
    const check = (state: Unit, click: Click, searched: boolean): Unit => {
      const at = `${state.name}: ${click.what} at ${JSON.stringify(state.composition)} ${JSON.stringify(state.wargear)}`;
      let names: string[] = [];
      const next = click.run(state, (takenOff, withModel) => (names = [...takenOff, ...withModel]));
      if (next === state) {
        failures.push(`enabled but no change: ${at}`);
        return next;
      }
      counts.clicks += 1;
      if (names.length > 0) {
        counts.named += 1;
        namedBy[click.header === undefined ? 'pick' : click.header > 0 ? '+' : '-'] += 1;
      }
      if (next.totalPoints !== calculateUnitPoints(next, next.selectedOptions)) {
        failures.push(`price not recalculated: ${at}`);
      }
      const before = findingsOf(state);
      const after = findingsOf(next);
      if (excessAdded(before, after) > 0) {
        if (FOLLOWS.includes(state.name) && click.header === undefined) follows.add(state.name);
        else failures.push(`new over: ${at} -> ${JSON.stringify(after)}`);
      }
      const delta = totalOf(next) - totalOf(state);
      if (state.modelSwap !== undefined && click.header !== undefined) {
        // A header click on a unit with two make-ups swaps between them (task 21.97): one model
        // more or less either way, whichever button, so no single model leaves to judge.
        if (!isSwapClick(state, next, click.typeId!, click.header)) failures.push(`no swap: ${at}`);
      } else if (delta !== (click.header ?? 0)) failures.push(`models ${delta}: ${at}`);
      if (click.header === -1) {
        counts.shrinks += 1;
        if (state.modelSwap === undefined && isRaisedOnly(state, before)) {
          if (searched && before.length === 0) control(state, click.typeId!);
          const wrong = betterRemoval(state, click.typeId!, cut);
          if (wrong !== null) wrongModel.set(state.name, `${wrong} :: ${at}`);
          if (after.length > 0) {
            if (after.every((f) => sizeRaised(next, f))) underMinimum.add(state.name);
            else failures.push(`legal to illegal: ${at} -> ${JSON.stringify(after)}`);
          }
        }
      }
      if (click.gear !== true) {
        const own = click.header === -1 ? startKeys(state, click.typeId!) : new Set<string>();
        wrongNames(state, next, names, click.typeId!, click.asked, own).forEach((wrong) =>
          wrongName.set(`${state.name}: ${wrong}`, at)
        );
      }
      return next;
    };

    sheets().forEach((sheet, index) => {
      counts.units += 1;
      if (failures.length > 30) return;
      const clicks = allClicks(sheet);
      const types = getModelTypes(sheet).map((type) => type.id);
      for (const state of statesOf(sheet, clicks)) {
        counts.states += 1;
        const legal = findingsOf(state).length === 0;
        if (legal) counts.legal += 1;
        const views = getUnitTypeView(state);
        const gear = getUnitGearView(state);
        clicks
          .filter((click) => click.shown(views, gear))
          .forEach((click) => check(state, click, true));
        if (legal) searchDisabled(state, views);
        // Down to the fewest models, one "-" at a time, through every size on the way.
        let unit = state;
        for (let i = 0; i < 60; i += 1) {
          // Only a "-" that makes the squad smaller: on a swap unit one of them makes it larger.
          const typeId = types.find((id) => {
            const next = applyTypeCountChange(unit, id, -1);
            return next !== unit && (unit.modelSwap === undefined || totalOf(next) < totalOf(unit));
          });
          if (typeId === undefined) break;
          unit = check(unit, headerClick(typeId, -1), true);
          if (FULL && findingsOf(unit).length === 0) searchDisabled(unit, getUnitTypeView(unit));
        }
        if (!FULL && unit !== state && findingsOf(unit).length === 0) {
          searchDisabled(unit, getUnitTypeView(unit));
        }
      }
      for (const state of loneStates(grow(createArmyUnit(sheet)), clicks)) {
        counts.lone += 1;
        types.forEach((id) => {
          if (applyTypeCountChange(state, id, -1) !== state) {
            check(state, headerClick(id, -1), false);
          }
        });
      }
      const random = randomFrom(index * 101 + 7);
      let unit = createArmyUnit(sheet);
      for (let step = 0; step < WALK; step += 1) {
        const click = clicks[Math.floor(random() * clicks.length)];
        if (click.run(unit, () => {}) === unit) continue;
        unit = check(unit, click, false);
      }
    });

    if (process.env.SWEEP !== undefined) {
      console.info(
        JSON.stringify({
          ...counts,
          searches,
          namedBy,
          underMinimum: Array.from(underMinimum),
          follows: Array.from(follows),
          disabled: Array.from(disabled),
          undecided: Array.from(undecided),
          cut: Array.from(cut),
          wrongModel: wrongModel.size,
          wrongName: wrongName.size,
        })
      );
    }
    const some = (found: Map<string, string>): string[] =>
      Array.from(found, ([what, at]) => `${what} :: ${at}`).slice(0, 20);
    // Together, so that one failing run shows all three.
    expect({
      wrongModel: some(wrongModel),
      wrongName: some(wrongName),
      failures: failures.slice(0, 30),
    }).toEqual({ wrongModel: [], wrongName: [], failures: [] });
    expect(Array.from(disabled)).toEqual([]);
    expect(Array.from(undecided)).toEqual([]);
    expect(Array.from(cut)).toEqual([]);
    expect(counts.shrinks).toBeGreaterThan(3000);
    expect(searches.controls).toBeGreaterThan(FULL ? 3000 : 150);
  }, 900_000);
});
